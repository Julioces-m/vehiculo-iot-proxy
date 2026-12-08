import test from "node:test";
import assert from "node:assert/strict";
import { NeutralCalibration, palmVector, tiltFromNeutral, tiltWithHysteresis } from "../../assets/js/modalities/vision/calibration.js";
import { GESTURES } from "../../assets/js/modalities/vision/gesture-engine.js";
import { indexHands, normalizeHandedness, previewX } from "../../assets/js/modalities/vision/hand-observation.js";

const landmarks = Array.from({ length: 21 }, (_, index) => ({ x: index / 30, y: 1 - index / 30, z: 0 }));
const index = angle => ({ gesture: GESTURES.INDEX, vector: { angle } });
const neutral = (left = 3, right = -2) => ({ Left: index(left), Right: index(right) });

test("clasifica la lateralidad anatómica y solo invierte etiquetas si la entrada está espejada", () => {
  assert.equal(normalizeHandedness({ categoryName: "Left", score: 0.99 }), "Left");
  assert.equal(normalizeHandedness({ categoryName: "Right", score: 0.99 }), "Right");
  assert.equal(normalizeHandedness({ categoryName: "Left", score: 0.99 }, { mirroredInput: true }), "Right");
  assert.equal(normalizeHandedness({ categoryName: "Left", score: 0.52 }), "Unknown");
  assert.equal(normalizeHandedness({ categoryName: "Right" }), "Unknown");
});

test("marca como ambiguas las etiquetas repetidas, inciertas y los landmarks incompletos", () => {
  const left = { handedness: "Left", landmarks };
  const right = { handedness: "Right", landmarks };
  assert.deepEqual(indexHands([right, left]), { states: { Right: right, Left: left }, ambiguous: false });
  assert.equal(indexHands([left, left]).ambiguous, true);
  assert.equal(indexHands([left, { ...right, handedness: "Unknown" }]).ambiguous, true);
  assert.equal(indexHands([{ ...right, landmarks: landmarks.slice(1) }]).ambiguous, true);
});

test("el vector 0–9 corrige la relación de aspecto y el espejo solo cambia X", () => {
  const direct = palmVector(landmarks, 2, false);
  const mirror = palmVector(landmarks, 2, true);
  assert.ok(Math.abs(direct.x - 0.6) < 1e-12);
  assert.equal(mirror.x, -direct.x);
  assert.equal(mirror.y, direct.y);
  assert.equal(mirror.angle, -direct.angle);
  assert.equal(previewX(0.25, true), 0.75);
  assert.equal(previewX(0.25, false), 0.25);
});

test("captura una referencia neutral independiente por mano tras 500 ms", () => {
  const calibration = new NeutralCalibration();
  calibration.begin();
  for (const now of [0, 100, 200, 300, 499]) assert.equal(calibration.observe(neutral(), now), null);
  assert.deepEqual(calibration.observe(neutral(), 500), { Left: 3, Right: -2 });
  assert.equal(calibration.collecting, false);
  calibration.begin();
  assert.equal(calibration.reference, null);
});

test("calibración reinicia la ventana ante pérdida, lateralidad ambigua o deriva", () => {
  const calibration = new NeutralCalibration();
  calibration.begin();
  calibration.observe(neutral(), 0);
  calibration.observe({ Left: index(3) }, 100);
  assert.equal(calibration.since, null);
  calibration.observe(neutral(), 200);
  calibration.observe(neutral(), 250, true);
  assert.equal(calibration.since, null);
  assert.equal(calibration.observe(neutral(80, 80), 260), null);
  calibration.observe(neutral(), 300);
  assert.equal(calibration.observe(neutral(15, -2), 400), null);
  assert.equal(calibration.since, 400);
  calibration.clearSamples();
  assert.equal(calibration.since, null);
});

test("la histéresis conserva la inclinación entre 12° y 22° en ambas direcciones", () => {
  for (const sign of [-1, 1]) {
    assert.equal(tiltWithHysteresis(sign * 21, 0), 0);
    assert.equal(tiltWithHysteresis(sign * 22, 0), sign);
    assert.equal(tiltWithHysteresis(sign * 16, sign), sign);
    assert.equal(tiltWithHysteresis(sign * 12, sign), 0);
  }
  assert.equal(tiltFromNeutral(26, 10), 16);
  assert.equal(tiltFromNeutral(-179, 179), 2);
});

