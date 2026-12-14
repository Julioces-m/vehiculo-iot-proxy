import test from "node:test";
import assert from "node:assert/strict";
import { classifyStaticHand, HAND_COMMANDS } from "../../assets/js/modalities/vision/static-hand.js";
import { createVisionController } from "../../assets/js/modalities/vision/vision-controller.js";
import { CameraController } from "../../assets/js/modalities/vision/camera.js";

function hand(extended, openThumb = false) {
  const points = Array.from({length: 21}, () => ({x: 0.5, y: 0.7, z: 0}));
  for (let finger = 0; finger < 4; finger++) {
    const x = 0.40 + 0.06 * finger;
    const base = 5 + 4 * finger;
    points[base] = {x, y: 0.56};
    points[base + 1] = {x, y: 0.48};
    points[base + 2] = {x, y: extended.includes(finger) ? 0.40 : 0.53};
    points[base + 3] = {x, y: extended.includes(finger) ? 0.32 : 0.59};
  }
  points[4] = openThumb ? {x: 0.25, y: 0.50} : {x: 0.44, y: 0.56};
  return points;
}

test("Un gesto estático identifica los diez comandos con cualquiera de las manos", () => {
  const groups = Object.values(HAND_COMMANDS);
  const codes = new Set();
  for (let count = 1; count <= 4; count++) {
    const points = hand(Array.from({length: count}, (_, i) => i));
    const rotated = points.map(p => ({...p, x: 0.5 + (p.y - 0.5) * 0.7, y: 0.5 - (p.x - 0.5) * 0.7}));
    for (const shape of [points, points.map(p => ({...p, x: 1 - p.x})), rotated]) {
      assert.equal(classifyStaticHand(shape, 4 / 3).count, count);
    }
    groups.flatMap(group => group[count - 1] ?? []).forEach(code => codes.add(code));
  }
  assert.equal(codes.size, 10);
  assert.equal(classifyStaticHand(hand([]), 1).stop, true);
  assert.equal(classifyStaticHand(hand([0, 1, 2, 3], true), 1).neutral, true);
  assert.equal(classifyStaticHand(hand([0, 2]), 1).count, undefined);
  assert.equal(classifyStaticHand(hand([0]).slice(1), 1).count, undefined);
  const clipped = hand([0]);
  clipped[8].y = 0;
  assert.equal(classifyStaticHand(clipped, 1).confidence, 0);
});

test("Cerrar una cámara pendiente libera su stream sin tocar una apertura nueva", async t => {
  const pending = [];
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true, value: { getUserMedia: () => new Promise(resolve => pending.push(resolve)) }
  });
  t.after(() => { delete navigator.mediaDevices; });
  function stream() {
    const track = Object.assign(new EventTarget(), {
      readyState: "live", stops: 0, stop() { this.stops++; }
    });
    return { track, getTracks: () => [track], getVideoTracks: () => [track] };
  }
  let frames = 0;
  const callbacks = new Map();
  const video = {
    srcObject: null, readyState: 4, play: async () => {}, pause() {},
    requestVideoFrameCallback(cb) { callbacks.set(++frames, cb); return frames; },
    cancelVideoFrameCallback(id) { callbacks.delete(id); }
  };
  const first = new CameraController(video);
  const opening = first.start(() => {}, assert.fail);
  assert.equal(await first.start(() => {}, assert.fail), false);
  first.stop();
  const second = new CameraController(video);
  let errors = 0;
  const reopening = second.start(() => { throw new Error("inferencia"); }, () => { errors++; });
  const recent = stream();
  pending[1](recent);
  assert.equal(await reopening, true);
  const obsolete = stream();
  pending[0](obsolete);
  assert.equal(await opening, false);
  assert.equal(obsolete.track.stops, 1);
  assert.equal(video.srcObject, recent);
  assert.equal(callbacks.size, 1);
  callbacks.get(frames)(100, {mediaTime: 1});
  recent.track.dispatchEvent(new Event("ended"));
  assert.equal(errors, 1);
  assert.equal(callbacks.size, 0);
  assert.equal(video.srcObject, null);
  assert.equal(recent.track.stops, 1);
});

test("La visión libera el control al perder seguimiento y no conserva el ciclo al cerrar", async () => {
  const documentBefore = globalThis.document;
  globalThis.document = { hidden: false };
  let frame, owner = "manual", releases = 0, closes = 0, pauses = 0;
  let detection = hand([0, 1, 2, 3], true);
  let state;
  const controller = createVisionController({
    manager: {
      acquire() { owner = "vision"; return 1; },
      snapshot: () => ({owner, generation: 1}),
      release() { owner = "manual"; releases++; },
      pause() { pauses++; return true; },
      heartbeat: () => true, submit: () => true, isReal: () => false
    },
    renderer: { draw() {}, clear() {} },
    makeCamera: () => ({
      running: false,
      async start(callback) { frame = callback; this.running = true; return true; },
      stop() { this.running = false; }
    }),
    makeTracker: () => ({
      async initialize() {},
      detect: () => detection ? [{landmarks: detection}] : [],
      close() { closes++; }
    }),
    onState: value => { state = value; }
  });
  try {
    await controller.start();
    const source = { videoWidth: 1, videoHeight: 1 };
    const now = performance.now();
    for (const delta of [-400, -350, -300, -150, 0]) frame(source, now + delta);
    assert.equal(state.calibrated, true);
    assert.equal(controller.arm(), true);
    detection = null;
    frame(source, now + 20);
    assert.equal(pauses, 1);
    frame(source, now + 600);
    assert.equal(releases, 1);
    controller.close();
    assert.equal(closes, 1);
    assert.equal(state.running, false);
  } finally {
    controller.close();
    globalThis.document = documentBefore;
  }
});
