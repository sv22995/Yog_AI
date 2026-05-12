/**
 * Progressive hold: timer fills at a rate that depends on smoothed pose accuracy.
 * No resets on brief misclassification — wrong pose pauses progress only.
 */
(function () {
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function expSmooth(prev, next, dt, tau) {
    if (next == null || isNaN(next)) return prev;
    if (prev == null || isNaN(prev)) return next;
    var a = 1 - Math.exp(-dt / tau);
    return prev + (next - prev) * a;
  }

  function speedFromAccuracy(a) {
    if (a >= 90) return 1;
    if (a >= 80) return 0.45;
    if (a >= 70) return 0.2;
    return 0;
  }

  function computeStatus(smoothed, stabilityScore, history, nowMs, hasPose, poseClassOk) {
    if (!hasPose || smoothed == null || isNaN(smoothed)) {
      return { key: 'none', label: '' };
    }
    var oldest = history.length ? history[0] : null;
    var drop = 0;
    if (oldest && history.length >= 2) {
      drop = oldest.sm - smoothed;
    }
    if (stabilityScore < 48 || drop > 6) {
      return { key: 'unstable', label: 'Unstable — find your balance' };
    }
    if (!poseClassOk) {
      return { key: 'match', label: 'Match the pose to continue' };
    }
    if (smoothed >= 90 && stabilityScore >= 50) {
      return { key: 'locked', label: 'Pose locked' };
    }
    var improving = false;
    if (oldest && nowMs - oldest.t >= 400) {
      improving = smoothed - oldest.sm > 2;
    }
    if (improving && smoothed < 90) {
      return { key: 'improving', label: 'Improving — keep going' };
    }
    if (smoothed >= 70 && smoothed < 90) {
      return { key: 'refine', label: 'Hold steady — refine the pose' };
    }
    return { key: 'paused', label: 'Paused — deepen the pose' };
  }

  function createProgressiveHold(cfg) {
    var holdSeconds = cfg.holdSeconds;
    var tauSmooth = cfg.smoothTauSec != null ? cfg.smoothTauSec : 0.42;
    var accumulated = typeof cfg.initialAccumulated === 'number' ? clamp(cfg.initialAccumulated, 0, holdSeconds) : 0;
    var lastMs = null;
    var smoothedAcc = NaN;
    var history = [];

    function pruneHistory(t, maxAge) {
      while (history.length && t - history[0].t > maxAge) history.shift();
    }

    return {
      holdSeconds: holdSeconds,
      getAccumulated: function () {
        return accumulated;
      },
      getRemainingSec: function () {
        return Math.max(0, holdSeconds - accumulated);
      },
      setAccumulated: function (v) {
        accumulated = clamp(v, 0, holdSeconds);
      },
      reset: function () {
        lastMs = null;
        accumulated = 0;
        smoothedAcc = NaN;
        history = [];
      },
      prepareNewPose: function () {
        lastMs = null;
        smoothedAcc = NaN;
        history = [];
      },
      /**
       * @param {number} nowMs
       * @param {number} rawAccuracy 0-100 (pose score total)
       * @param {boolean} poseClassOk correct label + confident classification
       * @param {number} stabilityScore 0-100
       * @param {boolean} hasPose skeleton tracked
       */
      tick: function (nowMs, rawAccuracy, poseClassOk, stabilityScore, hasPose) {
        var dt = lastMs == null ? 0 : Math.min(0.25, (nowMs - lastMs) / 1000);
        lastMs = nowMs;

        if (!hasPose) {
          pruneHistory(nowMs, 800);
          var remFrozen = Math.max(0, holdSeconds - accumulated);
          return {
            complete: false,
            remainingSec: remFrozen,
            displayCeil: Math.ceil(remFrozen),
            smoothedAccuracy: isNaN(smoothedAcc) ? 0 : smoothedAcc,
            speedMultiplier: 0,
            status: computeStatus(smoothedAcc, stabilityScore, history, nowMs, false, poseClassOk),
          };
        }

        smoothedAcc = expSmooth(smoothedAcc, rawAccuracy, dt, tauSmooth);
        history.push({ t: nowMs, sm: smoothedAcc });
        pruneHistory(nowMs, 800);

        var speed = poseClassOk ? speedFromAccuracy(smoothedAcc) : 0;
        accumulated += dt * speed;

        var complete = false;
        if (accumulated >= holdSeconds) {
          accumulated = 0;
          complete = true;
          lastMs = null;
          smoothedAcc = NaN;
          history = [];
        }

        var rem = Math.max(0, holdSeconds - accumulated);
        return {
          complete: complete,
          remainingSec: rem,
          displayCeil: Math.ceil(rem),
          smoothedAccuracy: smoothedAcc,
          speedMultiplier: speed,
          status: computeStatus(smoothedAcc, stabilityScore, history, nowMs, true, poseClassOk),
        };
      },
    };
  }

  window.createProgressiveHold = createProgressiveHold;
})();
