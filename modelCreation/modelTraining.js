let video;
let pose;
let skeleton;

let yogi;
let poseLabel = "";
let targetPose;
let state = "waiting";

function keyPressed() {
 if (key == 's') {
    yogi.saveData();
  } else {
    targetPose = key;
    console.log(targetPose);
    setTimeout(function() {
      console.log('collecting');
      state = 'collecting';
      setTimeout(function() {
        console.log('not collecting');
        state = 'waiting';
      }, 5000);
    }, 2000);
  }
}

function setup() {
  createCanvas(640, 480);
  video = createCapture(VIDEO);
  video.hide();
  var v = video.elt;
  var startPose = function () {
    initMediaPipePose(v, modelLoaded);
  };
  if (v.readyState >= 2) startPose();
  else v.addEventListener('loadeddata', startPose, { once: true });

  let options = {
    inputs: 34,
    outputs: 6,
    task: "classification",
    debug: true
  }
  yogi = ml5.neuralNetwork(options);
  yogi.loadData("basic4.json", dataReady);
}

function dataReady(){
  yogi.normalizeData();
  yogi.train({epochs: 50}, finished); 
}

function finished() {
  console.log('model trained');
  yogi.save();
}

function modelLoaded() {
  console.log('MediaPipe Pose ready');
}

function draw() {
  translate(video.width, 0);
  scale(-1,1);
  image(video, 0, 0, video.width, video.height);

  var updated = updatePoseFromMediaPipe(video.elt, millis());
  if (updated) {
    pose = updated.pose;
    skeleton = updated.skeleton;
    if (state == 'collecting' && pose) {
      let inputs = [];
      for (let i = 0; i < pose.keypoints.length; i++) {
        let x = pose.keypoints[i].position.x;
        let y = pose.keypoints[i].position.y;
        inputs.push(x);
        inputs.push(y);
      }
      let target = [targetPose];
      yogi.addData(inputs, target);
    }
  }

  if (pose && skeleton) {
    for (let i = 0; i < skeleton.length; i++) {
      let a = skeleton[i][0];
      let b = skeleton[i][1];
      strokeWeight(8);
      stroke(244, 194, 194);
      line(a.position.x, a.position.y, b.position.x, b.position.y);
    }
  }
  
}