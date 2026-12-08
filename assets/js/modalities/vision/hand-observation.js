import { validateLandmarks } from "./hand-geometry.js";

export const SIDES = Object.freeze(["Left", "Right"]);
export const HAND_NAMES = Object.freeze({ Left: "izquierda", Right: "derecha", Unknown: "incierta" });

export function normalizeHandedness(category, { mirroredInput = false, minimumScore = 0.65 } = {}) {
  const side = category?.categoryName;
  if (!SIDES.includes(side) || !Number.isFinite(category.score) || category.score < minimumScore) {
    return "Unknown";
  }
  return mirroredInput ? SIDES[1 - SIDES.indexOf(side)] : side;
}

export function indexHands(hands, rejected = []) {
  const states = {};
  for (const [index, hand] of hands.entries()) {
    const side = hand.handedness;
    if (!validateLandmarks(hand.landmarks)) {
      rejected[index] = "Landmarks inválidos: se requieren 21 puntos finitos";
      continue;
    }
    if (!SIDES.includes(side)) {
      rejected[index] = Number.isFinite(hand.handednessScore) && SIDES.includes(hand.rawHandedness)
        ? "Confianza de lateralidad por debajo del mínimo"
        : "MediaPipe no devolvió una lateralidad válida";
      continue;
    }
    if (states[side]) {
      rejected[index] = "Dos detecciones con lateralidad " + HAND_NAMES[side];
      continue;
    }
    states[side] = hand;
  }
  return { states, ambiguous: rejected.length > 0 };
}

export function previewX(x, mirrored) {
  return mirrored ? 1 - x : x;
}

