import test from "node:test";
import assert from "node:assert/strict";

import {
  calibrate,
  classify,
  GestureFilter,
  relative,
  screenPose,
  smoothOrientation,
  defaults
} from "../../assets/js/modalities/sensors/sensors.js";

test("Suaviza ruido circular y descarta saltos de orientación", () => {
  const start = { yaw: 179, pitch: 0, roll: 0 };
  const next = smoothOrientation(start, { yaw: -179, pitch: 4, roll: -2 });
  assert.ok(next.yaw > 179 && next.pitch > 1 && next.pitch < 2);
  assert.equal(smoothOrientation(start, {yaw: 0, pitch: 0, roll: 0}), null);
});

test("La misma inclinación se compensa al girar la pantalla y aplica histéresis", () => {
  const neutral = {pitch: 0, roll: 0, yaw: 0};
  assert.equal(classify(screenPose({pitch: 27, roll: 0, yaw: 0}, neutral, 90)), "right");
  const tilt = {pitch: 19, roll: 0, yaw: 0};
  assert.equal(classify(tilt), null);
  assert.equal(classify(tilt, null, {held: "forward"}), "forward");
  assert.equal(classify(tilt, null, {sensitivity: -3}), "forward");
});

test("Una sacudida requiere invertir la aceleración en lugar de sostener un pico", () => {
  const filter = new GestureFilter();
  filter.update("neutral", 0);
  filter.update("neutral", 250);
  assert.equal(filter.update("shakeSide", 300, 300, 1), null);
  assert.equal(filter.update("shakeSide", 325, 325, 1), null);
  assert.equal(filter.update(null, 360), null);
  assert.equal(filter.update("shakeSide", 390, 390, -1), "shakeSide");
});

test("Calibracion circular atravesando 360 grados", () => {
  const samples = [358, 359, 0, 1].map(
    (yaw, i) => ({
      yaw,
      pitch: 42,
      roll: 5,
      time: i * 110
    })
  );

  const pose = calibrate(samples);

  assert.ok(Math.abs(pose.yaw) < 2);

  assert.deepEqual(
    relative({ yaw: 2, pitch: 44, roll: 2 }, pose),
    { pitch: 2, roll: -3, yaw: 2.5 }
  );
});

test("Rechaza calibracion durante movimiento", () => {
  const samples = [0, 1, 2, 3].map(
    (yaw, i) => ({
      yaw,
      pitch: 42,
      roll: 5,
      time: i * 110
    })
  );

  samples[3].pitch = 60;

  assert.equal(calibrate(samples), null);
});

test("Clasifica las ocho inclinaciones y giros", () => {
  const cases = [
    [[30,0,0], "forward"],
    [[-30,0,0], "back"],
    [[0,-30,0], "left"],
    [[0,30,0], "right"],
    [[0,0,30], "rotateLeft"],
    [[0,0,-30], "rotateRight"],
    [[30,-30,0], "diagonalLeft"],
    [[30,30,0], "diagonalRight"]
  ];

  for (const [[pitch,roll,yaw], expected] of cases) {
    assert.equal(
      classify({ pitch, roll, yaw }),
      expected
    );
  }
});

test("Clasifica las sacudidas de luz y sonido", () => {
  const pose = { pitch: 0, roll: 0, yaw: 0 };

  assert.equal(
    classify(pose, { x: 15, y: 4, z: 2 }),
    "shakeSide"
  );

  assert.equal(
    classify(pose, { x: 4, y: 15, z: 2 }),
    "shakeUp"
  );
});

test("Descarta gestos ambiguos", () => {
  assert.equal(
    classify({ pitch: 25, roll: 13, yaw: 0 }),
    null
  );

  assert.equal(
    classify({ pitch: 25, roll: 0, yaw: 23 }),
    null
  );
});

test("Detecta la posicion neutral", () => {
  assert.equal(
    classify({ pitch: 0, roll: 0, yaw: 0 }),
    "neutral"
  );
});

test("Requiere neutro antes de aceptar movimientos", () => {
  const filter = new GestureFilter();

  assert.equal(filter.update("forward", 0), null);
  assert.equal(filter.update("forward", 300), null);

  filter.update("neutral", 360);
  filter.update("neutral", 600);

  assert.equal(filter.update("forward", 700), null);
  assert.equal(filter.update("forward", 880), "forward");
  assert.equal(filter.update("forward", 1100), null);
});

test("Sacudida requiere muestras independientes", () => {
  const filter = new GestureFilter();

  filter.update("neutral", 0);
  filter.update("neutral", 250);

  assert.equal(
    filter.update("shakeSide", 300, 300),
    null
  );

  assert.equal(
    filter.update("shakeSide", 350, 300),
    null
  );

  assert.equal(
    filter.update("shakeSide", 400, 400),
    "shakeSide"
  );
});

test("Reset impide repetir una orden antigua", () => {
  const filter = new GestureFilter();

  filter.update("neutral", 0);
  filter.update("neutral", 250);

  filter.reset();

  assert.equal(filter.update("forward", 500), null);
  assert.equal(filter.update("forward", 800), null);
});

test("Catalogo sensorial conserva los diez comandos", () => {
  const codes = Object.values(defaults)
    .map(item => item[0])
    .sort((a,b) => a-b);

  assert.deepEqual(
    codes,
    [1,2,3,4,5,6,7,8,9,10]
  );
});

test("Rechaza valores de orientacion invalidos", () => {
  assert.equal(
    classify({ pitch: NaN, roll: 0, yaw: 0 }),
    null
  );
});
