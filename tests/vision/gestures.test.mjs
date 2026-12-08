import test from "node:test";
import assert from "node:assert/strict";

import { classifyGesture, GESTURES, isNeutralPose } from "../../assets/js/modalities/vision/gesture-engine.js";
import { NeutralCalibration } from "../../assets/js/modalities/vision/calibration.js";
import { CATALOG, mapGesturesToCommand } from "../../assets/js/modalities/vision/gesture-command-mapper.js";
import { PoseTracking } from "../../assets/js/modalities/vision/pose-tracking.js";
import { LabSession } from "../../assets/js/modalities/vision/lab-session.js";

function makeHand({ curled = [], pinch = false } = {}) {
  const points = Array.from({ length: 21 }, () => ({
    x: 0,
    y: 0,
    z: 0
  }));

  points[0] = { x: 0, y: 0, z: 0 };

  const fingers = {
    index: [5, 6, 7, 8, 0.4, 0.5],
    middle: [9, 10, 11, 12, 0, 1],
    ring: [13, 14, 15, 16, -0.4, 0.5],
    pinky: [17, 18, 19, 20, -0.7, 0.3]
  };

  for (const [name, [mcp, pip, dip, tip, x, y]] of Object.entries(fingers)) {
    points[mcp] = { x, y, z: 0 };

    if (curled.includes(name)) {
      points[pip] = { x, y: y + 1, z: 0 };
      points[dip] = { x: x + 1, y: y + 1, z: 0 };
      points[tip] = { x: x + 2, y: y + 1, z: 0 };
    } else {
      points[pip] = { x, y: y + 1, z: 0 };
      points[dip] = { x, y: y + 2, z: 0 };
      points[tip] = { x, y: y + 3, z: 0 };
    }
  }

  points[4] = pinch
    ? { x: 0.05, y: 0, z: 0 }
    : { x: 1, y: 0, z: 0 };

  points[8] = pinch
    ? { x: 0, y: 0, z: 0 }
    : { x: 0.4, y: 3.5, z: 0 };

  return points;
}

test("reconoce una mano abierta", () => {
  const result = classifyGesture(makeHand());

  assert.equal(result.gesture, GESTURES.OPEN_PALM);
  assert.equal(result.counts.extended, 4);
});

test("reconoce un puño con cuatro dedos flexionados", () => {
  const result = classifyGesture(
    makeHand({ curled: ["index", "middle", "ring", "pinky"] })
  );

  assert.equal(result.gesture, GESTURES.FIST);
  assert.equal(result.counts.curled, 4);
});

test("reconoce una pinza", () => {
  const result = classifyGesture(makeHand({ pinch: true }));

  assert.equal(result.gesture, GESTURES.PINCH);
});

test("devuelve UNKNOWN para landmarks inválidos", () => {
  const result = classifyGesture([]);

  assert.equal(result.gesture, GESTURES.UNKNOWN);
  assert.equal(result.geometry.valid, false);
});

test("devuelve UNKNOWN ante una configuración ambigua", () => {
  const result = classifyGesture(
    makeHand({ curled: ["index", "middle"] })
  );

  assert.equal(result.gesture, GESTURES.UNKNOWN);
});

test("distingue índice y V del puño y de la palma", () => {
  assert.equal(classifyGesture(makeHand({ curled: ["middle", "ring", "pinky"] })).gesture, GESTURES.INDEX);
  assert.equal(classifyGesture(makeHand({ curled: ["ring", "pinky"] })).gesture, GESTURES.V_SIGN);
});

test("la pinza se mantiene hasta el umbral de salida", () => {
  const hand = makeHand();
  hand[4] = { ...hand[8], x: hand[8].x + 0.32 };
  assert.equal(classifyGesture(hand).gesture, GESTURES.OPEN_PALM);
  assert.equal(classifyGesture(hand, { previous: GESTURES.PINCH }).gesture, GESTURES.PINCH);
  hand[4].x += 0.05;
  assert.equal(classifyGesture(hand, { previous: GESTURES.PINCH }).gesture, GESTURES.OPEN_PALM);
});

test("los landmarks de dos índices permiten calibrar y mapear la inclinación en vista espejo", () => {
  const tracking = new PoseTracking();
  const calibration = new NeutralCalibration();
  const base = makeHand({ curled: ["middle", "ring", "pinky"] });
  const input = (handedness, degrees) => {
    const radians = degrees * Math.PI / 180;
    return {
      handedness,
      landmarks: base.map(({ x, y }) => ({
        x: 0.5 + (x * Math.cos(radians) - y * Math.sin(radians)) / 10,
        y: 0.8 - (x * Math.sin(radians) + y * Math.cos(radians)) / 10,
        z: 0
      }))
    };
  };
  calibration.begin();
  for (const now of [0, 125, 250, 375, 500]) {
    const { states, ambiguous } = tracking.observe([input("Left", 0), input("Right", 0)], 1, null);
    calibration.observe(states, now, ambiguous);
  }
  assert.deepEqual(calibration.reference, { Left: 0, Right: 0 });
  for (const [angle, command] of [[23, "SUBIR_BRAZO"], [17, "SUBIR_BRAZO"], [10, null], [-25, "BAJAR_BRAZO"]]) {
    const { states } = tracking.observe([input("Right", angle)], 1, calibration.reference);
    assert.equal(mapGesturesToCommand(states).candidateCommand, command);
  }
});

function detection(handedness, pose = {}, degrees = 0) {
  const radians = degrees * Math.PI / 180;
  return {
    handedness, rawHandedness: handedness, handednessScore: 0.99,
    landmarks: makeHand(pose).map(({ x, y, z }) => ({
      x: (handedness === "Left" ? 0.3 : 0.7) + (x * Math.cos(radians) - y * Math.sin(radians)) / 12,
      y: 0.8 - (x * Math.sin(radians) + y * Math.cos(radians)) / 12,
      z
    }))
  };
}

const indexPose = { curled: ["middle", "ring", "pinky"] };
const vPose = { curled: ["ring", "pinky"] };
const fistPose = { curled: ["index", "middle", "ring", "pinky"] };
const reference = { Left: 0, Right: 0 };

test("clasifica los diez mandos con la otra mano neutral y reserva DETENER para ambos puños", () => {
  const inputs = [
    ["Right", {}, 0], ["Right", { pinch: true }, 0],
    ["Left", {}, 0], ["Left", { pinch: true }, 0],
    ["Right", indexPose, 25], ["Right", indexPose, -25],
    ["Left", indexPose, -25], ["Left", indexPose, 25],
    ["Right", vPose, 0], ["Left", vPose, 0]
  ];
  const actual = inputs.map(([side, pose, tilt]) => {
    const opposite = side === "Left" ? "Right" : "Left";
    const { states, ambiguous } = new PoseTracking().observe([
      detection(side, pose, tilt), detection(opposite, indexPose)
    ], 1, reference);
    const mapped = mapGesturesToCommand(states);
    assert.equal(ambiguous || mapped.ambiguous, false);
    assert.equal(states[opposite].tilt, 0);
    assert.deepEqual(mapped.candidates, [{ side, command: mapped.candidateCommand }]);
    assert.equal(mapGesturesToCommand({ [side]: states[side] }).candidateCommand, mapped.candidateCommand);
    return mapped.candidateCommand;
  });

  const session = new LabSession();
  session.open();
  const stopped = new PoseTracking().observe([
    detection("Left", fistPose), detection("Right", fistPose)
  ], 1, reference);
  session.frame(stopped.states, stopped.ambiguous, 1);
  actual.push(session.lastDecision.command);
  assert.equal(session.lastStop.reason, "Ambos puños");
  assert.deepEqual(actual, CATALOG.map(entry => entry.command));
});

test("la geometría indica explícitamente cuando la proyección de la palma impide aceptar un índice", () => {
  const { states } = new PoseTracking().observe([detection("Left", indexPose, 90)], 1, reference, { diagnose: true });
  assert.equal(states.Left.gesture, GESTURES.UNKNOWN);
  assert.match(states.Left.reason, /Eje 0–9 fuera del rango/);
  assert.ok(Math.abs(states.Left.indexAngle) > 75);
});

test("ver un índice antes de calibrar no equivale a verificar la referencia neutral", () => {
  const pose = new PoseTracking();
  const hands = [detection("Left", indexPose)];
  const uncalibrated = pose.observe(hands, 1, null).states.Left;
  assert.equal(uncalibrated.gesture, GESTURES.INDEX);
  assert.equal(uncalibrated.tilt, null);
  assert.equal(isNeutralPose(uncalibrated), false);
  assert.equal(isNeutralPose(pose.observe(hands, 1, reference).states.Left), true);
});
