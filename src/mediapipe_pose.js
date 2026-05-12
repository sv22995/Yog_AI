/**
 * MediaPipe Pose Landmarker → ml5 PoseNet-compatible { pose, skeleton }
 * Keeps 17 COCO keypoints × (x, y) in video pixel space for the existing classifier.
 */
(function () {
  var TASKS_VERSION = '0.10.14';
  var WASM_BASE =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' +
    TASKS_VERSION +
    '/wasm';
  var MODEL_URL =
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
  var MODULE_URL =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' +
    TASKS_VERSION +
    '/+esm';

  // BlazePose indices → same order as ml5 PoseNet COCO keypoints
  var MEDIAPIPE_IDX = [
    0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28,
  ];
  var PART_NAMES = [
    'nose',
    'leftEye',
    'rightEye',
    'leftEar',
    'rightEar',
    'leftShoulder',
    'rightShoulder',
    'leftElbow',
    'rightElbow',
    'leftWrist',
    'rightWrist',
    'leftHip',
    'rightHip',
    'leftKnee',
    'rightKnee',
    'leftAnkle',
    'rightAnkle',
  ];
  var SKELETON_PAIRS = [
    [0, 1],
    [0, 2],
    [1, 3],
    [2, 4],
    [5, 6],
    [5, 7],
    [7, 9],
    [6, 8],
    [8, 10],
    [5, 11],
    [6, 12],
    [11, 12],
    [11, 13],
    [13, 15],
    [12, 14],
    [14, 16],
  ];

  var landmarker = null;
  var initPromise = null;
  var lastDetectTimestampMs = -1;

  function landmarkToPixels(lm, w, h) {
    return { x: lm.x * w, y: lm.y * h };
  }

  function buildPoseAndSkeleton(landmarks, w, h) {
    var keypoints = [];
    for (var i = 0; i < MEDIAPIPE_IDX.length; i++) {
      var idx = MEDIAPIPE_IDX[i];
      var lm = landmarks[idx];
      var p = landmarkToPixels(lm, w, h);
      var score = lm.visibility != null ? lm.visibility : 1;
      keypoints.push({
        part: PART_NAMES[i],
        position: { x: p.x, y: p.y },
        score: score,
      });
    }
    var skeleton = [];
    for (var s = 0; s < SKELETON_PAIRS.length; s++) {
      var a = SKELETON_PAIRS[s][0];
      var b = SKELETON_PAIRS[s][1];
      skeleton.push([keypoints[a], keypoints[b]]);
    }
    return { pose: { keypoints: keypoints }, skeleton: skeleton };
  }

  window.initMediaPipePose = function (videoElt, onReady) {
    if (initPromise) {
      initPromise.then(function () {
        if (onReady) onReady();
      });
      return initPromise;
    }
    initPromise = import(MODULE_URL)
      .then(function (vision) {
        return vision.FilesetResolver.forVisionTasks(WASM_BASE).then(function (
          resolver
        ) {
          return vision.PoseLandmarker.createFromOptions(resolver, {
            baseOptions: {
              modelAssetPath: MODEL_URL,
              delegate: 'CPU',
            },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        });
      })
      .then(function (pl) {
        landmarker = pl;
        if (onReady) onReady();
        return pl;
      })
      .catch(function (err) {
        console.error('MediaPipe Pose init failed', err);
        throw err;
      });
    return initPromise;
  };

  /**
   * @param {HTMLVideoElement} videoElt
   * @param {number} timestampMs - use p5 millis() or performance.now()
   * @returns {{ pose: object, skeleton: array } | null}
   */
  window.updatePoseFromMediaPipe = function (videoElt, timestampMs) {
    if (!landmarker || !videoElt) return null;
    var w = videoElt.videoWidth || videoElt.width;
    var h = videoElt.videoHeight || videoElt.height;
    if (!w || !h) return null;
    // VIDEO mode: use media time when available; always enforce strictly increasing timestamps.
    var ts =
      videoElt.currentTime > 0 && isFinite(videoElt.currentTime)
        ? Math.round(videoElt.currentTime * 1000)
        : timestampMs;
    if (ts <= lastDetectTimestampMs) ts = lastDetectTimestampMs + 1;
    lastDetectTimestampMs = ts;
    var result = landmarker.detectForVideo(videoElt, ts);
    if (
      !result ||
      !result.landmarks ||
      result.landmarks.length === 0
    ) {
      return null;
    }
    return buildPoseAndSkeleton(result.landmarks[0], w, h);
  };
})();
