let video;
let pose;
let skeleton;
let thirtysecs;
let posesArray = ['Mountain', 'Tree', 'Downward Dog', 'Warrior I', 'Warrior II', 'Chair'];
var imgArray = new Array();

var poseImage;

let yogi;
let poseLabel;

var targetLabel;
var poseCounter;
var target;

var learnFlowComplete = false;
var poseScorer;

var progressiveHold;
var classifyLabelOk = false;
var holdPaused = false;
var lastHoldPersistMs = 0;
var LEARN_HOLD_SEC = 10;

function formatHoldClock(secondsCeil) {
  var s = Math.max(0, secondsCeil);
  var m = Math.floor(s / 60);
  var sec = s % 60;
  return (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
}

function updateHoldStatus(hr) {
  var el = document.getElementById('holdStatus');
  if (!el || !hr) return;
  var base = 'min-h-[1.5rem] text-sm font-semibold leading-snug sm:text-base ';
  var tailwind = {
    locked: 'text-emerald-300',
    improving: 'text-sky-300',
    unstable: 'text-amber-300',
    refine: 'text-white/90',
    paused: 'text-white/70',
    match: 'text-orange-300',
    none: 'text-white/50',
  };
  var k = hr.status.key;
  el.className = base + (tailwind[k] || 'text-white/85');
  el.textContent = hr.status.label || '';
}

function updateScoreUI(scores) {
  var s = scores || { total: 0, alignment: 0, stability: 0, symmetry: 0, feedback: [] };
  document.getElementById('scoreTotal').textContent = s.total;
  document.getElementById('scoreAlign').textContent = s.alignment;
  document.getElementById('scoreStable').textContent = s.stability;
  document.getElementById('scoreSym').textContent = s.symmetry;
  var hintEl = document.getElementById('voiceHint');
  if (hintEl) {
    if (s.feedback && s.feedback.length && s.total < 88) {
      hintEl.textContent = 'Voice tip: ' + s.feedback[0];
    } else {
      hintEl.textContent = '';
    }
  }
}

function yogaiReadLearnProfile() {
  try {
    var raw = sessionStorage.getItem('yogai_profile');
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function yogaiPersistLearn(force) {
  if (typeof YogaiAuth === 'undefined' || !progressiveHold) return;
  var now = Date.now();
  if (!force && now - lastHoldPersistMs < 1200) return;
  lastHoldPersistMs = now;
  var rem = Math.ceil(progressiveHold.getRemainingSec());
  YogaiAuth.saveProfilePatch({
    learn: {
      poseCounter: poseCounter,
      targetLabel: targetLabel,
      timeLeft: rem,
      holdAccumulated: progressiveHold.getAccumulated(),
      learnComplete: learnFlowComplete,
    },
  })
    .then(function (p) {
      sessionStorage.setItem('yogai_profile', JSON.stringify(p));
    })
    .catch(function () {});
}

var CANVAS_W = 800;
var CANVAS_H = 600;

function setup() {
  var canvas = createCanvas(CANVAS_W, CANVAS_H);
  canvas.parent('sketch-holder');
  video = createCapture(VIDEO);
  video.hide();
  var v = video.elt;
  var startPose = function () {
    initMediaPipePose(v, modelLoaded);
  };
  if (v.readyState >= 2) startPose();
  else v.addEventListener('loadeddata', startPose, { once: true });

  imgArray[0] = new Image();
  imgArray[0].src = 'imgs/mountain.svg';
  imgArray[1] = new Image();
  imgArray[1].src = 'imgs/tree.svg';
  imgArray[2] = new Image();
  imgArray[2].src = 'imgs/dog.svg';
  imgArray[3] = new Image();
  imgArray[3].src = 'imgs/warrior1.svg';
  imgArray[4] = new Image();
  imgArray[4].src = 'imgs/warrior2.svg';
  imgArray[5] = new Image();
  imgArray[5].src = 'imgs/chair.svg';

  poseCounter = 0;
  targetLabel = 1;
  target = posesArray[poseCounter];
  learnFlowComplete = false;
  classifyLabelOk = false;
  holdPaused = false;
  poseScorer = typeof createPoseScorer === 'function' ? createPoseScorer() : null;

  var initAcc = 0;
  var prof = yogaiReadLearnProfile();
  if (prof && prof.learn) {
    var L = prof.learn;
    if (L.learnComplete) {
      learnFlowComplete = true;
      poseCounter = 5;
      targetLabel = 6;
      target = posesArray[poseCounter];
      initAcc = 0;
    } else {
      if (typeof L.poseCounter === 'number') poseCounter = L.poseCounter;
      if (poseCounter < 0) poseCounter = 0;
      if (poseCounter > 5) poseCounter = 5;
      targetLabel = poseCounter + 1;
      target = posesArray[poseCounter];
      if (typeof L.holdAccumulated === 'number') {
        initAcc = L.holdAccumulated;
      } else if (typeof L.timeLeft === 'number') {
        initAcc = Math.max(0, LEARN_HOLD_SEC - L.timeLeft);
      }
    }
  }

  progressiveHold =
    typeof createProgressiveHold === 'function'
      ? createProgressiveHold({ holdSeconds: LEARN_HOLD_SEC, initialAccumulated: initAcc })
      : null;

  updateScoreUI();
  if (learnFlowComplete) {
    document.getElementById('time').textContent = '00:00';
    updateHoldStatus({ status: { key: 'none', label: '' } });
  } else if (progressiveHold) {
    document.getElementById('time').textContent = formatHoldClock(progressiveHold.getRemainingSec());
  }

  document.getElementById('poseName').textContent = target;

  document.getElementById('poseImg').src = imgArray[poseCounter].src;

  let options = {
    inputs: 34,
    outputs: 6,
    task: 'classification',
    debug: true,
  };

  yogi = ml5.neuralNetwork(options);
  const modelInfo = {
    model: 'modelv2/model2.json',
    metadata: 'modelv2/model_meta2.json',
    weights: 'modelv2/model.weights2.bin',
  };
  yogi.load(modelInfo, yogiLoaded);
}

function yogiLoaded() {
  console.log('Model ready!');
  if (learnFlowComplete) {
    document.getElementById('time').textContent = '00:00';
    if (typeof YogaiVoiceCoach !== 'undefined') YogaiVoiceCoach.stop();
    document.getElementById('finish').textContent = 'Amazing!';
    document.getElementById('welldone').textContent = 'All poses done.';
    document.getElementById('sparkles').classList.remove('hidden');
    var loadEl = document.getElementById('rectangle');
    loadEl.classList.remove('flex');
    loadEl.classList.add('hidden');
    return;
  }
  classifyPose();
}

function classifyPose() {
  if (pose) {
    let inputs = [];
    for (let i = 0; i < pose.keypoints.length; i++) {
      let x = pose.keypoints[i].position.x;
      let y = pose.keypoints[i].position.y;
      inputs.push(x);
      inputs.push(y);
    }
    yogi.classify(inputs, gotResult);
  } else {
    console.log('Pose not found');
    setTimeout(classifyPose, 200);
  }
}

function gotResult(error, results) {
  document.getElementById('welldone').textContent = '';
  document.getElementById('sparkles').classList.add('hidden');
  if (results && results[0]) {
    var r = results[0];
    classifyLabelOk =
      Number(r.confidence) > 0.52 && String(r.label) === String(targetLabel);
  } else {
    classifyLabelOk = false;
  }
  setTimeout(classifyPose, 280);
}

function modelLoaded() {
  var loadEl = document.getElementById('rectangle');
  loadEl.classList.remove('flex');
  loadEl.classList.add('hidden');
  console.log('MediaPipe Pose ready');
}

function draw() {
  var vw = video.elt.videoWidth || video.width || 640;
  var vh = video.elt.videoHeight || video.height || 480;
  var sx = width / vw;
  var sy = height / vh;
  push();
  translate(width, 0);
  scale(-1, 1);
  image(video, 0, 0, width, height);

  var updated = updatePoseFromMediaPipe(video.elt, millis());
  if (updated) {
    pose = updated.pose;
    skeleton = updated.skeleton;
  }

  if (pose && skeleton) {
    if (poseScorer) {
      var sc = poseScorer.update(target, pose);
      updateScoreUI(sc);
      if (typeof YogaiVoiceCoach !== 'undefined' && !learnFlowComplete) {
        YogaiVoiceCoach.tick(target, sc, millis());
      }
      if (!learnFlowComplete && !holdPaused && progressiveHold) {
        var timerDrive = Math.max(sc.total, Math.min(100, sc.alignment + 6));
        var holdGateOk = classifyLabelOk || sc.alignment >= 64;
        var hr = progressiveHold.tick(millis(), timerDrive, holdGateOk, sc.stability, true);
        document.getElementById('time').textContent = formatHoldClock(hr.displayCeil);
        updateHoldStatus(hr);
        yogaiPersistLearn();
        if (hr.complete) {
          nextPose();
        }
      }
    }
    var sw = 8 * (width / 640);
    for (let i = 0; i < skeleton.length; i++) {
      let a = skeleton[i][0];
      let b = skeleton[i][1];
      strokeWeight(sw);
      stroke(244, 194, 194);
      line(a.position.x * sx, a.position.y * sy, b.position.x * sx, b.position.y * sy);
    }
  } else {
    updateScoreUI();
    if (!learnFlowComplete && progressiveHold && !holdPaused) {
      var hrN = progressiveHold.tick(millis(), 0, classifyLabelOk, 0, false);
      document.getElementById('time').textContent = formatHoldClock(hrN.displayCeil);
      updateHoldStatus(hrN);
    }
  }
  pop();
}

function nextPose() {
  holdPaused = true;
  if (progressiveHold) {
    progressiveHold.prepareNewPose();
    progressiveHold.setAccumulated(0);
  }

  if (poseCounter >= 5) {
    console.log('Well done, you have learnt all poses!');
    document.getElementById('finish').textContent = 'Amazing!';
    document.getElementById('welldone').textContent = 'All poses done.';
    document.getElementById('sparkles').classList.remove('hidden');
    learnFlowComplete = true;
    if (typeof YogaiVoiceCoach !== 'undefined') YogaiVoiceCoach.stop();
    yogaiPersistLearn(true);
  } else {
    console.log('Well done, you all poses!');
    poseCounter = poseCounter + 1;
    targetLabel = poseCounter + 1;
    console.log('next pose target label' + targetLabel);
    target = posesArray[poseCounter];
    document.getElementById('poseName').textContent = target;
    document.getElementById('welldone').textContent = 'Well done, next pose!';
    document.getElementById('sparkles').classList.remove('hidden');
    document.getElementById('poseImg').src = imgArray[poseCounter].src;
    console.log('classifying again');
    document.getElementById('time').textContent = formatHoldClock(LEARN_HOLD_SEC);
    yogaiPersistLearn(true);
    setTimeout(function () {
      holdPaused = false;
      classifyPose();
    }, 4000);
  }
}
