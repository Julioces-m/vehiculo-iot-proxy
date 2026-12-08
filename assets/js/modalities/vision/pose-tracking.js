import { CONFIG } from "./config.js";
import { palmVector, screenVector, tiltFromNeutral, tiltWithHysteresis } from "./calibration.js";
import { classifyGesture, GESTURES } from "./gesture-engine.js";
import { indexHands } from "./hand-observation.js";
import { validateLandmarks } from "./hand-geometry.js";

export class PoseTracking {
  previous = {};

  reset() {
    this.previous = {};
  }

  observe(hands, aspect, reference, { diagnose = false } = {}) {
    const rejected = [];
    const { ambiguous } = indexHands(hands, rejected);
    if (ambiguous) this.reset();
    const states = {};
    const observations = [];
    for (const [index, hand] of hands.entries()) {
      const issue = rejected[index] ?? null;
      const side = hand.handedness;
      if (issue && !diagnose) continue;

      const previous = issue ? null : this.previous[side];
      const state = classifyHand(hand, aspect, previous, reference?.[side], diagnose);
      if (!issue) states[side] = state;
      if (diagnose) {
        observations.push({
          side, rawSide: hand.rawHandedness ?? null, score: hand.handednessScore ?? null,
          points: hand.landmarks?.length ?? 0,
          outsideFrame: state.vector ? hand.landmarks.filter(({ x, y }) => x < 0 || x > 1 || y < 0 || y > 1).length : null,
          issue, state
        });
      }
    }
    this.previous = ambiguous ? {} : states;
    return { states, ambiguous, observations };
  }
}

function classifyHand(hand, aspect, previous, neutralAngle, diagnose) {
  const normalizedValid = validateLandmarks(hand.landmarks);
  const useWorld = normalizedValid && validateLandmarks(hand.worldLandmarks);
  let points = null;
  if (normalizedValid) {
    points = useWorld ? hand.worldLandmarks : hand.landmarks.map(
      ({ x, y, z }) => ({ x: x * aspect, y, z: (z ?? 0) * aspect })
    );
  }
  const state = classifyGesture(points, { previous: previous?.gesture });
  const mirrored = CONFIG.camera.mirroredPreview;
  state.geometrySource = points === null ? null : useWorld ? "Mundiales 3D" : "Imagen corregida por aspecto";
  state.vector = normalizedValid ? palmVector(hand.landmarks, aspect, mirrored) : null;
  state.indexAngle = diagnose && normalizedValid
    ? screenVector(hand.landmarks[5], hand.landmarks[8], aspect, mirrored).angle
    : null;
  state.tilt = 0;
  if (state.gesture === GESTURES.INDEX) {
    const { angle } = state.vector;
    if (angle === null || Math.abs(angle) > CONFIG.gesture.maxTiltDegrees) {
      state.gesture = GESTURES.UNKNOWN;
      state.reason = angle === null ? "No se puede proyectar el eje 0–9 de la palma"
        : "Eje 0–9 fuera del rango de ±" + CONFIG.gesture.maxTiltDegrees + "°";
    } else if (Number.isFinite(neutralAngle)) {
      state.tilt = tiltWithHysteresis(tiltFromNeutral(angle, neutralAngle), previous?.tilt);
    } else {
      state.tilt = null;
    }
  }
  return state;
}

