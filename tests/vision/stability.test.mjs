import test from "node:test";
import assert from "node:assert/strict";
import { createGestureStability } from
  "../../assets/js/modalities/vision/gesture-stability.js";

function frame(manager, now, values = {}) {
  return manager.update({
    now,
    valid: true,
    fist: false,
    neutral: false,
    code: 1,
    ...values
  });
}

test("Activa solamente despues de 180 ms", () => {
  const m = createGestureStability();

  assert.equal(frame(m, 0).type, "PAUSE");
  assert.equal(frame(m, 179).type, "PAUSE");
  assert.equal(frame(m, 180).type, "COMMAND");
  assert.equal(frame(m, 200).type, "HOLD");
});

test("Un puno momentaneo pausa sin desarmar", () => {
  const m = createGestureStability();

  frame(m, 0);
  frame(m, 180);

  assert.equal(
    frame(m, 200, { fist: true }).type,
    "PAUSE"
  );

  assert.equal(
    frame(m, 250, { fist: true }).type,
    "PAUSE"
  );
});

test("Un puno mantenido desarma", () => {
  const m = createGestureStability();

  frame(m, 0, { fist: true });

  assert.equal(
    frame(m, 300, { fist: true }).type,
    "DISARM"
  );
});

test("Perdida breve de seguimiento permite recuperacion neutral", () => {
  const m = createGestureStability();

  frame(m, 0);
  frame(m, 180);

  assert.equal(
    frame(m, 200, { valid: false }).type,
    "PAUSE"
  );

  assert.equal(
    frame(m, 300, { neutral: true, code: null }).type,
    "PAUSE"
  );

  assert.equal(frame(m, 350).type, "PAUSE");
  assert.equal(frame(m, 530).type, "COMMAND");
});

test("Perdida prolongada de seguimiento desarma", () => {
  const m = createGestureStability();

  frame(m, 0, { valid: false });

  assert.equal(
    frame(m, 700, { valid: false }).type,
    "DISARM"
  );
});

test("No reproduce movimientos sin recuperar neutral", () => {
  const m = createGestureStability();

  frame(m, 0, { fist: true });

  assert.equal(frame(m, 200).type, "PAUSE");
  assert.equal(frame(m, 500).type, "PAUSE");
});

test("Cambiar de direccion exige estabilidad nuevamente", () => {
  const m = createGestureStability();

  frame(m, 0);
  frame(m, 180);

  assert.equal(
    frame(m, 200, { code: 4 }).type,
    "PAUSE"
  );

  assert.equal(
    frame(m, 380, { code: 4 }).type,
    "COMMAND"
  );
});

test("Visión acumula muestras fiables con cadencia irregular y pausa al perder confianza", () => {
  const stability = createGestureStability({
    timing: { activationMs: 220, fistMs: 300, trackingLossMs: 500 },
    sampleGapMs: 200
  });
  const good = now => stability.update({code: 1, valid: true, tracked: true, now});
  assert.equal(good(0).type, "PAUSE");
  assert.equal(good(115).type, "PAUSE");
  assert.equal(stability.update({valid: false, tracked: true, uncertainCode: 1, now: 170}).type, "PAUSE");
  assert.equal(good(220).type, "PAUSE");
  assert.equal(good(335).type, "COMMAND");
  assert.equal(stability.update({valid: false, tracked: true, uncertainCode: 1, now: 420}).type, "PAUSE");
  assert.equal(good(530).type, "PAUSE");
  assert.equal(good(650).type, "PAUSE");
  assert.equal(stability.update({valid: true, tracked: true, neutral: true, now: 755}).type, "PAUSE");
  assert.equal(good(840).type, "PAUSE");
  assert.equal(good(970).type, "PAUSE");
  assert.equal(good(1070).type, "COMMAND");
});
