import { analyzeHandGeometry, distance3D, validateLandmarks } from "./hand-geometry.js";

export const HAND_COMMANDS = Object.freeze({
  drive: [1, 2, 3, 4],
  arm: [5, 6, 7, 8],
  auxiliary: [9, 10]
});

const FINGER_PATTERNS = ["1000", "1100", "1110", "1111"];
const INVALID = Object.freeze({ label: "Seguimiento incierto", confidence: 0 });

export function classifyStaticHand(points, aspect, previous = null, {
  border = 0.015, thumbOpen = 0.59, thumbClosed = 0.43
} = {}) {
  if (!validateLandmarks(points) || !Number.isFinite(aspect) || aspect <= 0 ||
      points.some(({ x, y }) => x <= border || x >= 1 - border || y <= border || y >= 1 - border)) {
    return INVALID;
  }
  // MediaPipe expresa Z en unidades del ancho. La reflexión del visor no cambia ángulos.
  const corrected = points.map(({ x, y, z = 0 }) => ({ x: x * aspect, y, z: z * aspect }));
  const geometry = analyzeHandGeometry(corrected, {
    extendedAngle: previous ? 150 : 156,
    curledAngle: previous ? 139 : 132
  });
  if (!geometry.valid || geometry.palmScale < 0.045) return INVALID;
  const fingers = Object.values(geometry.fingers);
  const pattern = fingers.map(finger => finger.state === "extended" ? "1" : finger.state === "curled" ? "0" : "?").join("");
  if (pattern === "0000") return { stop: true, label: "Puño cerrado", confidence: 1 };
  const thumb = distance3D(corrected[4], corrected[5]) / geometry.palmScale;
  if (pattern === "1111" && thumb >= thumbOpen) {
    return { stop: true, neutral: true, label: "Palma abierta", confidence: 1 };
  }
  const count = FINGER_PATTERNS.indexOf(pattern) + 1;
  if (!count || (count === 4 && thumb > thumbClosed)) return INVALID;
  if (previous && count !== previous) return classifyStaticHand(points, aspect, null, { border, thumbOpen, thumbClosed });
  const confidence = Math.min(...fingers.map(finger => finger.state === "extended"
    ? Math.min(finger.angle, finger.distalAngle) / 180
    : (180 - finger.angle) / 65));
  return { count, label: count === 1 ? "Un dedo" : count + " dedos", confidence: Math.min(1, confidence) };
}

export function smoothLandmarks(previous, points, alpha = 0.55) {
  if (!previous) return points;
  return points.map((point, index) => {
    const old = previous[index];
    return {
      x: old.x + alpha * (point.x - old.x),
      y: old.y + alpha * (point.y - old.y),
      z: (old.z ?? 0) + alpha * ((point.z ?? 0) - (old.z ?? 0))
    };
  });
}
