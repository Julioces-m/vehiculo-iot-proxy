import test from "node:test";
import assert from "node:assert/strict";

import {
  analyzeHandGeometry,
  angleDegrees,
  distance3D,
  validateLandmarks
} from "../../assets/js/modalities/vision/hand-geometry.js";

function makeLandmarks() {
  return Array.from({ length: 21 }, (_, index) => ({
    x: index * 0.01,
    y: index * 0.005,
    z: 0
  }));
}

test("acepta exactamente 21 landmarks válidos", () => {
  assert.equal(validateLandmarks(makeLandmarks()), true);
  assert.equal(validateLandmarks([]), false);
  assert.equal(validateLandmarks(makeLandmarks().slice(0, 20)), false);
});

test("calcula distancia euclidiana 3D", () => {
  assert.equal(
    distance3D(
      { x: 0, y: 0, z: 0 },
      { x: 3, y: 4, z: 0 }
    ),
    5
  );
});

test("calcula 180 grados para tres puntos alineados", () => {
  assert.equal(
    angleDegrees(
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 }
    ),
    180
  );
});

test("devuelve null si una articulación no tiene longitud", () => {
  assert.equal(
    angleDegrees(
      { x: 1, y: 1 },
      { x: 1, y: 1 },
      { x: 2, y: 2 }
    ),
    null
  );
});

test("calcula escala de palma y proporción pulgar-índice", () => {
  const landmarks = makeLandmarks();

  landmarks[0] = { x: 0, y: 0, z: 0 };
  landmarks[9] = { x: 0, y: 1, z: 0 };
  landmarks[4] = { x: 0, y: 0, z: 0 };
  landmarks[8] = { x: 0.5, y: 0, z: 0 };

  const result = analyzeHandGeometry(landmarks);

  assert.equal(result.valid, true);
  assert.equal(result.palmScale, 1);
  assert.equal(result.thumbIndexRatio, 0.5);

  assert.deepEqual(
    Object.keys(result.fingers),
    ["index", "middle", "ring", "pinky"]
  );
});

test("rechaza landmarks inválidos y palma degenerada", () => {
  assert.equal(analyzeHandGeometry([]).valid, false);

  const landmarks = makeLandmarks().map(() => ({
    x: 0,
    y: 0,
    z: 0
  }));

  assert.equal(analyzeHandGeometry(landmarks).valid, false);
});
