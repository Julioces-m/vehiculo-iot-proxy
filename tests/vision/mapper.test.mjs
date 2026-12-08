import test from "node:test";
import assert from "node:assert/strict";

import { GESTURES } from "../../assets/js/modalities/vision/gesture-engine.js";
import { CATALOG, mapGesturesToCommand } from "../../assets/js/modalities/vision/gesture-command-mapper.js";

test("mano derecha abierta produce AVANZAR", () => {
  const result = mapGesturesToCommand({
    Right: { gesture: GESTURES.OPEN_PALM }
  });

  assert.equal(result.candidateCommand, "AVANZAR");
  assert.equal(result.ambiguous, false);
});

test("mano derecha en pinza produce RETROCEDER", () => {
  const result = mapGesturesToCommand({
    Right: { gesture: GESTURES.PINCH }
  });

  assert.equal(result.candidateCommand, "RETROCEDER");
});

test("mano izquierda abierta produce IZQUIERDA", () => {
  const result = mapGesturesToCommand({
    Left: { gesture: GESTURES.OPEN_PALM }
  });

  assert.equal(result.candidateCommand, "IZQUIERDA");
});

test("mano izquierda en pinza produce DERECHA", () => {
  const result = mapGesturesToCommand({
    Left: { gesture: GESTURES.PINCH }
  });

  assert.equal(result.candidateCommand, "DERECHA");
});

test("dos órdenes simultáneas se consideran ambiguas", () => {
  const result = mapGesturesToCommand({
    Left: { gesture: GESTURES.OPEN_PALM },
    Right: { gesture: GESTURES.OPEN_PALM }
  });

  assert.equal(result.candidateCommand, null);
  assert.equal(result.ambiguous, true);
});

test("un gesto desconocido se considera ambiguo", () => {
  const result = mapGesturesToCommand({
    Right: { gesture: GESTURES.UNKNOWN }
  });

  assert.equal(result.ambiguous, true);
});

test("sin manos se invalida el seguimiento", () => {
  const result = mapGesturesToCommand({});

  assert.equal(result.trackingValid, false);
  assert.equal(result.candidateCommand, null);
});

test("el catálogo preliminar asigna los IDs 1–10 y reserva DETENER para la vía prioritaria", () => {
  assert.deepEqual(CATALOG.map(entry => entry.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (const entry of CATALOG.slice(0, -1)) {
    const result = mapGesturesToCommand({ [entry.side]: { gesture: entry.gesture, tilt: entry.tilt } });
    assert.equal(result.candidateCommand, entry.command);
    assert.equal(result.sourceSide, entry.side);
  }
  assert.equal(CATALOG.at(-1).command, "DETENER");
  assert.equal(mapGesturesToCommand({ Right: { gesture: GESTURES.INDEX, tilt: 0 } }).candidateCommand, null);
});

test("la configuración admite remapeos locales e invalida dos coincidencias", () => {
  const state = { Left: { gesture: GESTURES.V_SIGN } };
  const rule = { side: "Left", gesture: GESTURES.V_SIGN, command: "LUZ" };
  assert.equal(mapGesturesToCommand(state, [rule]).candidateCommand, "LUZ");
  assert.equal(mapGesturesToCommand(state, [rule, rule]).ambiguous, true);
});
