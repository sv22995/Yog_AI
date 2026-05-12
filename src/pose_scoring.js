/**
 * Real-time pose scoring using 17-keypoint pose format.
 * Score = 60% alignment + 20% stability + 20% symmetry.
 */
(function () {
  var JOINT_TRIPLETS = {
    leftElbow: ['leftShoulder', 'leftElbow', 'leftWrist'],
    rightElbow: ['rightShoulder', 'rightElbow', 'rightWrist'],
    leftShoulder: ['leftElbow', 'leftShoulder', 'leftHip'],
    rightShoulder: ['rightElbow', 'rightShoulder', 'rightHip'],
    leftHip: ['leftShoulder', 'leftHip', 'leftKnee'],
    rightHip: ['rightShoulder', 'rightHip', 'rightKnee'],
    leftKnee: ['leftHip', 'leftKnee', 'leftAnkle'],
    rightKnee: ['rightHip', 'rightKnee', 'rightAnkle'],
  };

  var POSE_RULES = {
    Mountain: {
      alignment: [
        { joint: 'leftKnee', target: 175, weight: 1.2 },
        { joint: 'rightKnee', target: 175, weight: 1.2 },
        { joint: 'leftHip', target: 170, weight: 1.0 },
        { joint: 'rightHip', target: 170, weight: 1.0 },
        { joint: 'leftElbow', target: 170, weight: 0.8 },
        { joint: 'rightElbow', target: 170, weight: 0.8 },
      ],
      symmetryExpected: { knee: 0, hip: 0, elbow: 0 },
    },
    Tree: {
      alignment: [
        { either: ['leftKnee', 'rightKnee'], target: 55, weight: 1.4 },
        { either: ['leftKnee', 'rightKnee'], target: 175, weight: 1.2 },
        { joint: 'leftHip', target: 165, weight: 0.8 },
        { joint: 'rightHip', target: 165, weight: 0.8 },
      ],
      symmetryExpected: { knee: 120, hip: 10, elbow: 0 },
    },
    'Downward Dog': {
      alignment: [
        { joint: 'leftShoulder', target: 95, weight: 1.0 },
        { joint: 'rightShoulder', target: 95, weight: 1.0 },
        { joint: 'leftHip', target: 90, weight: 1.2 },
        { joint: 'rightHip', target: 90, weight: 1.2 },
        { joint: 'leftKnee', target: 170, weight: 0.8 },
        { joint: 'rightKnee', target: 170, weight: 0.8 },
      ],
      symmetryExpected: { knee: 0, hip: 0, elbow: 0 },
    },
    'Warrior I': {
      alignment: [
        { either: ['leftKnee', 'rightKnee'], target: 95, weight: 1.3 },
        { either: ['leftKnee', 'rightKnee'], target: 170, weight: 1.0 },
        { either: ['leftShoulder', 'rightShoulder'], target: 160, weight: 1.0 },
        { joint: 'leftElbow', target: 170, weight: 0.8 },
        { joint: 'rightElbow', target: 170, weight: 0.8 },
      ],
      symmetryExpected: { knee: 80, hip: 20, elbow: 0 },
    },
    'Warrior II': {
      alignment: [
        { either: ['leftKnee', 'rightKnee'], target: 95, weight: 1.3 },
        { either: ['leftKnee', 'rightKnee'], target: 170, weight: 1.0 },
        { joint: 'leftElbow', target: 175, weight: 1.0 },
        { joint: 'rightElbow', target: 175, weight: 1.0 },
        { joint: 'leftShoulder', target: 90, weight: 0.8 },
        { joint: 'rightShoulder', target: 90, weight: 0.8 },
      ],
      symmetryExpected: { knee: 80, hip: 20, elbow: 0 },
    },
    Chair: {
      alignment: [
        { joint: 'leftKnee', target: 110, weight: 1.2 },
        { joint: 'rightKnee', target: 110, weight: 1.2 },
        { joint: 'leftHip', target: 110, weight: 1.2 },
        { joint: 'rightHip', target: 110, weight: 1.2 },
        { joint: 'leftShoulder', target: 150, weight: 0.8 },
        { joint: 'rightShoulder', target: 150, weight: 0.8 },
      ],
      symmetryExpected: { knee: 0, hip: 0, elbow: 0 },
    },
  };

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function keypointMap(pose) {
    var map = {};
    if (!pose || !pose.keypoints) return map;
    for (var i = 0; i < pose.keypoints.length; i++) {
      map[pose.keypoints[i].part] = pose.keypoints[i].position;
    }
    return map;
  }

  function angle3(a, b, c) {
    if (!a || !b || !c) return null;
    var abx = a.x - b.x;
    var aby = a.y - b.y;
    var cbx = c.x - b.x;
    var cby = c.y - b.y;
    var magAB = Math.sqrt(abx * abx + aby * aby);
    var magCB = Math.sqrt(cbx * cbx + cby * cby);
    if (!magAB || !magCB) return null;
    var cosV = clamp((abx * cbx + aby * cby) / (magAB * magCB), -1, 1);
    return (Math.acos(cosV) * 180) / Math.PI;
  }

  function angleForJoint(pointByPart, jointName) {
    var t = JOINT_TRIPLETS[jointName];
    if (!t) return null;
    return angle3(pointByPart[t[0]], pointByPart[t[1]], pointByPart[t[2]]);
  }

  function angleMatchScore(current, target) {
    if (current == null) return 0;
    var diff = Math.abs(current - target);
    return clamp(100 - (diff / 70) * 100, 0, 100);
  }

  function formatJointLabel(joint) {
    return joint
      .replace(/([A-Z])/g, ' $1')
      .toLowerCase()
      .trim();
  }

  /** Short corrective line for one joint vs ideal angle (degrees). */
  function jointHint(joint, current, target, degTol) {
    if (current == null) return null;
    var err = current - target;
    if (Math.abs(err) < degTol) return null;
    var j = formatJointLabel(joint);
    var knee = joint.indexOf('Knee') >= 0;
    var lowTarget = target < 125;
    if (err < 0) {
      if (!lowTarget && target >= 135) return 'Straighten your ' + j;
      if (knee && lowTarget) return 'Deepen the bend in your ' + j;
      return 'Open up your ' + j;
    }
    if (lowTarget || target < 115) return 'Bend your ' + j + ' more';
    if (knee) return 'Soften your ' + j + ' slightly';
    return 'Relax your ' + j;
  }

  function computeAngleFeedback(pointByPart, poseName) {
    var cfg = POSE_RULES[poseName] || POSE_RULES.Mountain;
    var hints = [];
    var seen = {};
    var tol = 22;
    for (var i = 0; i < cfg.alignment.length; i++) {
      var rule = cfg.alignment[i];
      if (rule.either) {
        var worst = null;
        var worstMag = 0;
        for (var j = 0; j < rule.either.length; j++) {
          var jn = rule.either[j];
          var ang = angleForJoint(pointByPart, jn);
          if (ang == null) continue;
          var mag = Math.abs(ang - rule.target);
          if (mag > worstMag) {
            worstMag = mag;
            worst = { joint: jn, current: ang };
          }
        }
        if (worst && worstMag >= tol) {
          var h = jointHint(worst.joint, worst.current, rule.target, tol);
          if (h && !seen[h]) {
            seen[h] = 1;
            hints.push(h);
          }
        }
      } else {
        var cur = angleForJoint(pointByPart, rule.joint);
        var hint = jointHint(rule.joint, cur, rule.target, tol);
        if (hint && !seen[hint]) {
          seen[hint] = 1;
          hints.push(hint);
        }
      }
    }
    return hints.slice(0, 3);
  }

  function computeSymmetryFeedback(pointByPart, poseName, symmetryScore) {
    if (symmetryScore >= 62) return [];
    var cfg = POSE_RULES[poseName] || POSE_RULES.Mountain;
    var exp = cfg.symmetryExpected || { knee: 0, hip: 0, elbow: 0 };
    var lk = angleForJoint(pointByPart, 'leftKnee');
    var rk = angleForJoint(pointByPart, 'rightKnee');
    var lh = angleForJoint(pointByPart, 'leftHip');
    var rh = angleForJoint(pointByPart, 'rightHip');
    var out = [];
    if (lk != null && rk != null && Math.abs(lk - rk) > 28 + exp.knee * 0.15) {
      out.push('Level out both legs evenly');
    }
    if (lh != null && rh != null && Math.abs(lh - rh) > 25 + exp.hip * 0.2) {
      out.push('Square your hips');
    }
    if (!out.length) out.push('Balance left and right sides');
    return out.slice(0, 1);
  }

  function computeStabilityFeedback(stabilityScore) {
    if (stabilityScore >= 58) return [];
    return ['Hold still and breathe steady'];
  }

  function makePoseScorer() {
    var centerHistory = [];
    var angleHistory = [];
    var currentPoseName = '';

    function resetIfPoseChanged(poseName) {
      if (poseName !== currentPoseName) {
        currentPoseName = poseName;
        centerHistory = [];
        angleHistory = [];
      }
    }

    function computeAlignment(pointByPart, poseName) {
      var cfg = POSE_RULES[poseName] || POSE_RULES.Mountain;
      var weighted = 0;
      var weightSum = 0;
      for (var i = 0; i < cfg.alignment.length; i++) {
        var rule = cfg.alignment[i];
        var s = 0;
        if (rule.either) {
          var best = 0;
          for (var j = 0; j < rule.either.length; j++) {
            var a = angleForJoint(pointByPart, rule.either[j]);
            var one = angleMatchScore(a, rule.target);
            if (one > best) best = one;
          }
          s = best;
        } else {
          var current = angleForJoint(pointByPart, rule.joint);
          s = angleMatchScore(current, rule.target);
        }
        weighted += s * rule.weight;
        weightSum += rule.weight;
      }
      return weightSum ? weighted / weightSum : 0;
    }

    function computeSymmetry(pointByPart, poseName) {
      var cfg = POSE_RULES[poseName] || POSE_RULES.Mountain;
      var lk = angleForJoint(pointByPart, 'leftKnee');
      var rk = angleForJoint(pointByPart, 'rightKnee');
      var lh = angleForJoint(pointByPart, 'leftHip');
      var rh = angleForJoint(pointByPart, 'rightHip');
      var le = angleForJoint(pointByPart, 'leftElbow');
      var re = angleForJoint(pointByPart, 'rightElbow');
      var expected = cfg.symmetryExpected || { knee: 0, hip: 0, elbow: 0 };

      function diffScore(a, b, exp, tol) {
        if (a == null || b == null) return 0;
        var diff = Math.abs(a - b);
        return clamp(100 - (Math.abs(diff - exp) / tol) * 100, 0, 100);
      }

      var kneeScore = diffScore(lk, rk, expected.knee, 90);
      var hipScore = diffScore(lh, rh, expected.hip, 70);
      var elbowScore = diffScore(le, re, expected.elbow, 80);
      return kneeScore * 0.45 + hipScore * 0.35 + elbowScore * 0.2;
    }

    function computeStability(pointByPart) {
      var ls = pointByPart.leftShoulder;
      var rs = pointByPart.rightShoulder;
      var lh = pointByPart.leftHip;
      var rh = pointByPart.rightHip;
      if (!ls || !rs || !lh || !rh) return 0;
      var cx = (ls.x + rs.x + lh.x + rh.x) / 4;
      var cy = (ls.y + rs.y + lh.y + rh.y) / 4;
      var shoulderWidth = Math.sqrt(Math.pow(ls.x - rs.x, 2) + Math.pow(ls.y - rs.y, 2));
      if (!shoulderWidth) return 0;

      centerHistory.push({ x: cx, y: cy, w: shoulderWidth });
      if (centerHistory.length > 20) centerHistory.shift();

      var lk = angleForJoint(pointByPart, 'leftKnee');
      var rk = angleForJoint(pointByPart, 'rightKnee');
      var lhA = angleForJoint(pointByPart, 'leftHip');
      var rhA = angleForJoint(pointByPart, 'rightHip');
      angleHistory.push({ lk: lk, rk: rk, lh: lhA, rh: rhA });
      if (angleHistory.length > 20) angleHistory.shift();

      if (centerHistory.length < 4) return 100;

      var move = 0;
      for (var i = 1; i < centerHistory.length; i++) {
        var p = centerHistory[i - 1];
        var c = centerHistory[i];
        var d = Math.sqrt(Math.pow(c.x - p.x, 2) + Math.pow(c.y - p.y, 2));
        move += d / c.w;
      }
      var avgNormMove = move / (centerHistory.length - 1);
      var movementScore = clamp(100 - avgNormMove * 220, 0, 100);

      var jitter = 0;
      var count = 0;
      for (var j = 1; j < angleHistory.length; j++) {
        var a1 = angleHistory[j - 1];
        var a2 = angleHistory[j];
        var keys = ['lk', 'rk', 'lh', 'rh'];
        for (var k = 0; k < keys.length; k++) {
          var key = keys[k];
          if (a1[key] != null && a2[key] != null) {
            jitter += Math.abs(a2[key] - a1[key]);
            count++;
          }
        }
      }
      var avgJitter = count ? jitter / count : 0;
      var jitterScore = clamp(100 - avgJitter * 4.5, 0, 100);
      return movementScore * 0.6 + jitterScore * 0.4;
    }

    return {
      update: function (poseName, pose) {
        resetIfPoseChanged(poseName);
        if (!pose || !pose.keypoints) {
          return {
            total: 0,
            alignment: 0,
            stability: 0,
            symmetry: 0,
            feedback: [],
          };
        }
        var points = keypointMap(pose);
        var alignment = computeAlignment(points, poseName);
        var stability = computeStability(points);
        var symmetry = computeSymmetry(points, poseName);
        var total = alignment * 0.6 + stability * 0.2 + symmetry * 0.2;
        var alignR = Math.round(clamp(alignment, 0, 100));
        var stabR = Math.round(clamp(stability, 0, 100));
        var symR = Math.round(clamp(symmetry, 0, 100));
        var feedback = computeAngleFeedback(points, poseName);
        if (alignR < 68 && symR < 65) {
          feedback = feedback.concat(computeSymmetryFeedback(points, poseName, symR));
        } else if (symR < 52) {
          feedback = feedback.concat(computeSymmetryFeedback(points, poseName, symR));
        }
        if (stabR < 50 && alignR < 75) {
          feedback = feedback.concat(computeStabilityFeedback(stabR));
        }
        return {
          total: Math.round(clamp(total, 0, 100)),
          alignment: alignR,
          stability: stabR,
          symmetry: symR,
          feedback: feedback.slice(0, 4),
        };
      },
    };
  }

  window.createPoseScorer = makePoseScorer;
})();
