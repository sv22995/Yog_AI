/**
 * Throttled Web Speech API hints from pose_scoring feedback.
 */
(function () {
  var lastSpeakMs = -1e9;
  var lastLine = '';
  var lastPose = '';

  function speak(line) {
    if (!line || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(line);
      u.rate = 1.05;
      u.pitch = 1;
      u.lang = (navigator.language || 'en-US').replace('_', '-');
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  window.YogaiVoiceCoach = {
    tick: function (poseName, scores, nowMs) {
      if (!scores || !scores.feedback || scores.feedback.length === 0) return;
      if (poseName !== lastPose) {
        lastPose = poseName;
        lastSpeakMs = -1e9;
        lastLine = '';
      }
      if (scores.total >= 92 && scores.alignment >= 88) return;
      var line = scores.feedback[0];
      var minGap = line !== lastLine ? 3200 : 5200;
      if (nowMs - lastSpeakMs < minGap) return;
      lastSpeakMs = nowMs;
      lastLine = line;
      speak(line);
    },

    stop: function () {
      try {
        speechSynthesis.cancel();
      } catch (e) {}
    },

    reset: function () {
      lastPose = '';
      lastLine = '';
      lastSpeakMs = -1e9;
      this.stop();
    },
  };
})();
