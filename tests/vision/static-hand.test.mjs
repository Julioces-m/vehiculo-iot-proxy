import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { classifyStaticHand, resolveHandGestures } from "../../assets/js/modalities/vision/static-hand.js";
import { normalizeHandedness } from "../../assets/js/modalities/vision/hand-observation.js";
import { createVisionController } from "../../assets/js/modalities/vision/vision-controller.js";
import { CameraController } from "../../assets/js/modalities/vision/camera.js";
import { HandTracker } from "../../assets/js/modalities/vision/hand-tracker.js";

function hand(extended, thumb) {
  const points = Array.from({length: 21}, () => ({x: 0.5, y: 0.7, z: 0}));
  for (let finger = 0; finger < 4; finger++) {
    const x = 0.40 + 0.06 * finger;
    const base = 5 + 4 * finger;
    points[base] = {x, y: 0.56};
    points[base + 1] = {x, y: 0.48};
    points[base + 2] = {x, y: extended.includes(finger) ? 0.40 : 0.53};
    points[base + 3] = {x, y: extended.includes(finger) ? 0.32 : 0.59};
  }
  if (thumb === "side") {
    points.splice(1, 4, {x:.42,y:.63}, {x:.35,y:.60}, {x:.28,y:.57}, {x:.20,y:.54});
  } else if (thumb === "up") {
    points.splice(1, 4, {x:.33,y:.62}, {x:.32,y:.52}, {x:.31,y:.43}, {x:.30,y:.32});
  } else {
    points[4] = {x: 0.44, y: 0.56};
  }
  return points;
}

const row = (side, points, aspect = 1) => ({
  side, handednessScore: 0.98, gesture: classifyStaticHand(points, aspect)
});

test("Los 11 comandos quedan disponibles por gesto y mano, con reflejo y rotación moderada", () => {
  const poses = [hand([0]), hand([0, 1]), hand([0], "side"), hand([0, 3]), hand([], "up")];
  const codes = new Set();
  for (const [index, points] of poses.entries()) {
    const right = resolveHandGestures([row("Right", points)]);
    const mirrored = points.map(p => ({...p, x: 1 - p.x}));
    const left = resolveHandGestures([row("Left", mirrored)]);
    assert.equal(right.code, [1, 2, 3, 4, 9][index]);
    assert.equal(left.code, [5, 6, 7, 8, 10][index]);
    [right.code, left.code].forEach(code => codes.add(code));
    const angle = Math.PI / 12;
    const rotated = mirrored.map(({x, y, z}) => ({
      x: 0.5 + 0.75 * ((x - 0.5) * Math.cos(angle) - (y - 0.5) * Math.sin(angle)),
      y: 0.5 + 0.75 * ((x - 0.5) * Math.sin(angle) + (y - 0.5) * Math.cos(angle)), z
    }));
    assert.equal(resolveHandGestures([row("Left", rotated)]).code, left.code);
  }
  codes.add(resolveHandGestures([row("Right", hand([]))]).code);
  assert.equal(codes.size, 11);
  assert.equal(normalizeHandedness({categoryName: "Right", score: 0.9}), "Right");
  assert.equal(normalizeHandedness({categoryName: "Right", score: 0.9}, {mirroredInput: true}), "Left");
});

test("Rechaza lateralidad dudosa, gestos parciales y conflictos; el puño tiene prioridad", () => {
  const index = row("Right", hand([0]));
  const left = row("Left", hand([0, 1]));
  const fist = row("Unknown", hand([]));
  const neutral = row("Left", hand([0, 1, 2, 3]));
  assert.equal(resolveHandGestures([index, left]).label, "Órdenes simultáneas");
  assert.equal(resolveHandGestures([index, left, fist]).code, 11);
  assert.equal(resolveHandGestures([index, neutral]).code, 1);
  assert.equal(resolveHandGestures([neutral]).neutral, true);
  assert.equal(resolveHandGestures([{...index, side: "Unknown"}]).code, undefined);
  assert.equal(resolveHandGestures([index, index]).code, undefined);
  assert.equal(classifyStaticHand(hand([0, 2]), 1).confidence, 0);
  assert.equal(classifyStaticHand(hand([0]).slice(1), 1).confidence, 0);
  const clipped = hand([0]);
  clipped[8].y = 0;
  assert.equal(classifyStaticHand(clipped, 1).confidence, 0);
});

function fakeStream() {
  const track = Object.assign(new EventTarget(), {
    readyState: "live", stops: 0, stop() { this.stops++; }
  });
  return { track, getTracks: () => [track], getVideoTracks: () => [track] };
}

class FakeVideo extends EventTarget {
  srcObject = null;
  callbacks = new Map();
  frame = 0;
  readyState = 0;
  videoWidth = 0;
  videoHeight = 0;
  plays = 0;
  async play() { this.plays++; }
  pause() {}
  requestVideoFrameCallback(cb) { this.callbacks.set(++this.frame, cb); return this.frame; }
  cancelVideoFrameCallback(id) { this.callbacks.delete(id); }
  emitFrame(mediaTime = 1) {
    for (const [id, cb] of [...this.callbacks]) {
      this.callbacks.delete(id);
      cb(performance.now(), {mediaTime});
    }
  }
  ready() {
    this.readyState = 2;
    this.videoWidth = 640;
    this.videoHeight = 480;
    this.dispatchEvent(new Event("loadedmetadata"));
    this.dispatchEvent(new Event("loadeddata"));
    this.dispatchEvent(new Event("canplay"));
  }
}

function installCamera(t, getUserMedia) {
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  t.after(() => { delete navigator.mediaDevices; });
}

test("30 aperturas al primer intento esperan video válido y liberan stream, callbacks y listeners", async t => {
  const video = new FakeVideo();
  const camera = new CameraController(video);
  let stream, opened = 0, initialized = 0, inferred = 0;
  installCamera(t, async () => { opened++; return stream = fakeStream(); });
  for (let i = 0; i < 30; i++) {
    video.videoWidth = 0;
    const opening = camera.start(() => inferred++, assert.fail, { prepare() { initialized++; } });
    assert.equal(await camera.start(assert.fail, assert.fail), false);
    await delay(0);
    video.emitFrame(0);
    assert.equal(initialized, i);
    assert.equal(inferred, i);
    video.ready();
    video.emitFrame(1);
    assert.equal(await opening, true);
    assert.equal(initialized, i + 1);
    video.emitFrame(2);
    assert.equal(inferred, i + 1);
    camera.stop();
    stream.track.dispatchEvent(new Event("ended"));
    assert.equal(stream.track.stops, 1);
    assert.equal(video.callbacks.size, 0);
    assert.equal(video.srcObject, null);
  }
  assert.equal(opened, 30);
});

test("MediaPipe abandona GPU tras un fallo de inferencia y procesa tiempos crecientes con CPU", async () => {
  const steps = [];
  const timestamps = [];
  const tracker = new HandTracker({
    load: async () => async ({baseOptions: {delegate}}) => {
      steps.push("open:" + delegate);
      return {
        close() { steps.push("close:" + delegate); },
        detectForVideo(_, time) {
          if (delegate === "GPU") throw new Error("GPU fixture failed");
          timestamps.push(time);
          return {landmarks: []};
        }
      };
    }
  });
  await tracker.initialize();
  assert.throws(() => tracker.detect({}, 10), /GPU fixture failed/);
  assert.equal(await tracker.useCPU(), true);
  tracker.detect({}, 10);
  tracker.detect({}, 9);
  assert.ok(timestamps[0] > 10 && timestamps[1] > timestamps[0]);
  assert.equal(await tracker.useCPU(), false);
  tracker.close();
  assert.deepEqual(steps, ["open:GPU", "close:GPU", "open:CPU", "close:CPU"]);
});

test("Recupera un arranque sin fotogramas con un solo permiso y un solo reintento", async t => {
  const video = new FakeVideo();
  const camera = new CameraController(video, { firstFrameMs: 25 });
  let opened = 0, recovery = 0;
  installCamera(t, async () => { opened++; return fakeStream(); });
  const opening = camera.start(assert.fail, assert.fail, {
    onRecover() {
      recovery++;
      setTimeout(() => { video.ready(); video.emitFrame(); }, 1);
    }
  });
  assert.equal(await opening, true);
  assert.equal(opened, 1);
  assert.equal(recovery, 1);
  assert.equal(video.plays, 2);
  camera.stop();
});

test("Agota el reintento de cámara sin pedir más permisos ni dejar listeners", async t => {
  const video = new FakeVideo();
  const stream = fakeStream();
  const camera = new CameraController(video, { firstFrameMs: 20 });
  let opened = 0;
  installCamera(t, async () => { opened++; return stream; });
  await assert.rejects(camera.start(assert.fail, assert.fail), {name: "TimeoutError"});
  assert.equal(opened, 1);
  assert.equal(video.plays, 2);
  assert.equal(video.callbacks.size, 0);
  assert.equal(stream.track.stops, 1);
  stream.track.dispatchEvent(new Event("ended"));
});

test("Cerrar mientras llega el permiso libera el stream obsoleto", async t => {
  let grant;
  installCamera(t, () => new Promise(resolve => { grant = resolve; }));
  const video = new FakeVideo();
  const camera = new CameraController(video);
  const opening = camera.start(assert.fail, assert.fail);
  camera.stop();
  const stream = fakeStream();
  grant(stream);
  assert.equal(await opening, false);
  assert.equal(stream.track.stops, 1);
  assert.equal(video.srcObject, null);
  assert.equal(video.callbacks.size, 0);
});

test("La visión pausa de inmediato ante conflicto o puño y exige palma antes de reactivar", async () => {
  const documentBefore = globalThis.document;
  globalThis.document = { hidden: false };
  let frame, owner = "manual", closes = 0;
  let clock = 0;
  let emergencies = 0;
  let detections = [{landmarks: hand([0, 1, 2, 3]), handedness: "Right", handednessScore: .98}];
  let state;
  const commands = [];
  const controller = createVisionController({
    manager: {
      acquire() { owner = "vision"; return 1; },
      snapshot: () => ({owner, generation: 1}),
      release() { owner = "manual"; },
      pause() { commands.push(11); return true; },
      heartbeat: () => true, submitVision: (_, code) => { commands.push(code); return "started"; },
      visionNeedsNeutral: () => false, isReal: () => true, disarmReal() { emergencies++; }
    },
    renderer: { draw() {}, clear() {} },
    makeCamera: () => ({
      running: false,
      async start(callback, error, {prepare, onReady}) {
        await prepare();
        frame = callback;
        this.running = true;
        onReady();
        return true;
      },
      stop() { this.running = false; }
    }),
    makeTracker: () => ({
      async initialize() {},
      detect: () => detections,
      close() { closes++; }
    }),
    onState: value => { state = value; },
    clock: () => clock
  });
  try {
    await controller.start();
    const source = { videoWidth: 1, videoHeight: 1 };
    const sample = time => frame(source, clock = time);
    for (const time of [0, 100, 200, 300]) sample(time);
    assert.equal(state.calibrated, true);
    assert.equal(controller.arm(), true);
    const right = {...detections[0], landmarks: hand([0])};
    detections = [right];
    for (const time of [350, 470, 615]) sample(time);
    assert.equal(commands.at(-1), 1);
    detections.push({...right, handedness: "Left"});
    sample(695);
    assert.equal(commands.at(-1), 11);
    detections = [right];
    for (const time of [790, 935, 1070, 1200, 1340]) sample(time);
    assert.equal(commands.filter(code => code === 1).length, 1);
    assert.equal(emergencies, 0);
    detections = [right, {...right, handedness: "Unknown", landmarks: hand([])}];
    sample(1430);
    assert.equal(state.command, "DETENER");
    assert.equal(emergencies, 1);
    detections = [{...right, landmarks: hand([0, 1, 2, 3])}];
    for (const time of [1500, 1600, 1700, 1800]) sample(time);
    assert.equal(controller.arm(), true);
    detections = [];
    sample(1900);
    sample(2420);
    assert.equal(owner, "manual");
    assert.equal(emergencies, 2);
    controller.close();
    assert.equal(closes, 1);
    assert.equal(state.running, false);
  } finally {
    controller.close();
    globalThis.document = documentBefore;
  }
});
