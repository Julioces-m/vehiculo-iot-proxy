import { CONFIG } from "./config.js";
import { analyzeHandGeometry } from "./hand-geometry.js";

export const GESTURES = Object.freeze({
  OPEN_PALM: "OPEN_PALM",
  FIST: "FIST",
  PINCH: "PINCH",
  INDEX: "INDEX",
  V_SIGN: "V_SIGN",
  UNKNOWN: "UNKNOWN"
});

export function isNeutralPose(state) {
  return state?.gesture === GESTURES.INDEX && state.tilt === 0;
}

export function classifyGesture(landmarks, options = {}) {
  const geometry = analyzeHandGeometry(landmarks, options);
  if (!geometry.valid) return { gesture: GESTURES.UNKNOWN, reason: geometry.reason, geometry, counts: null };

  const { index, middle, ring, pinky } = geometry.fingers;
  const states = [index.state, middle.state, ring.state, pinky.state];
  const extended = states.filter(state => state === "extended").length;
  const curled = states.filter(state => state === "curled").length;
  const counts = { extended, curled, uncertain: states.length - extended - curled };
  const result = (gesture, reason) => ({ gesture, reason, geometry, counts });

  if (curled >= (options.minimumCurledForFist ?? 3) && extended === 0) {
    return result(GESTURES.FIST, "Dedos flexionados");
  }
  const settings = options.previous === GESTURES.PINCH ? "pinchExit" : "pinchEnter";
  if (geometry.thumbIndexRatio <= (options.pinchRatio ?? CONFIG.gesture[settings])) {
    return result(GESTURES.PINCH, "Pulgar e índice próximos");
  }
  if (index.state === "extended" && curled === 3) {
    return result(GESTURES.INDEX, "Solo índice extendido");
  }
  if (index.state === "extended" && middle.state === "extended" &&
      ring.state === "curled" && pinky.state === "curled") {
    return result(GESTURES.V_SIGN, "Índice y medio extendidos");
  }
  if (extended >= (options.minimumExtended ?? 3) && curled <= 1) {
    return result(GESTURES.OPEN_PALM, "Palma abierta");
  }
  return result(GESTURES.UNKNOWN,
    `Configuración fuera del catálogo (${extended} extendidos, ${curled} flexionados, ${counts.uncertain} inciertos)`);
}

