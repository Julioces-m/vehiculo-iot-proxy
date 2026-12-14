import { analyzeHandGeometry, angleDegrees, distance3D, validateLandmarks } from "./hand-geometry.js";
import { SIDES, HAND_NAMES } from "./hand-observation.js";

const POSES = Object.freeze({
  index: { label: "Índice", Right: 1, Left: 5 },
  victory: { label: "V", Right: 2, Left: 6 },
  ell: { label: "L", Right: 3, Left: 7 },
  horns: { label: "Índice y meñique", Right: 4, Left: 8 },
  thumb: { label: "Pulgar arriba", Right: 9, Left: 10 }
});

const INVALID = Object.freeze({ label: "Gesto incierto", confidence: 0 });
const NEUTRAL = Object.freeze({ label: "Palma abierta", confidence: 1, neutral: true });
const FIST = Object.freeze({ label: "Puño cerrado", confidence: 1, fist: true });

export function classifyStaticHand(points, aspect, previous = null) {
  if (!validateLandmarks(points) || !Number.isFinite(aspect) || aspect <= 0 ||
      points.some(({ x, y }) => x <= 0.015 || x >= 0.985 || y <= 0.015 || y >= 0.985)) return INVALID;

  // MediaPipe expresa Z en unidades del ancho. Los puntos de entrada no están reflejados.
  const corrected = points.map(({ x, y, z = 0 }) => ({ x: x * aspect, y, z: z * aspect }));
  const geometry = analyzeHandGeometry(corrected, {
    extendedAngle: previous ? 150 : 156,
    curledAngle: previous ? 139 : 132
  });
  const scale = geometry.palmScale;
  if (!geometry.valid || scale < 0.045) return INVALID;
  const fingers = Object.values(geometry.fingers);
  const pattern = fingers.map(({state}) => state === "extended" ? "1" : state === "curled" ? "0" : "?").join("");
  if (pattern === "1111") return NEUTRAL;

  const thumbReach = distance3D(corrected[4], corrected[5]) / scale;
  const thumbTucked = thumbReach <= (previous === "index" ? 0.52 : 0.47);
  const thumbExtended = thumbReach >= (previous === "ell" || previous === "thumb" ? 0.55 : 0.62) &&
    geometry.thumb.angle >= 145 && geometry.thumb.distalAngle >= 150;
  const thumbAxis = {
    x: corrected[4].x - corrected[2].x,
    y: corrected[4].y - corrected[2].y,
    z: corrected[4].z - corrected[2].z
  };
  const raisedThumb = -thumbAxis.y >= 0.20 * scale &&
    -thumbAxis.y >= 0.55 * Math.hypot(thumbAxis.x, thumbAxis.y, thumbAxis.z);
  const indexAxis = {
    x: corrected[8].x - corrected[5].x,
    y: corrected[8].y - corrected[5].y,
    z: corrected[8].z - corrected[5].z
  };
  const spread = angleDegrees(thumbAxis, { x: 0, y: 0, z: 0 }, indexAxis);
  const indexGap = other => distance3D(corrected[8], corrected[other]) / scale;

  let pose;
  if (pattern === "0000" && thumbExtended && raisedThumb) pose = "thumb";
  else if (pattern === "0000" && !thumbExtended) return FIST;
  if (pattern === "1000" && thumbTucked) pose = "index";
  if (pattern === "1000" && thumbExtended && spread !== null && spread >= 42 && spread <= 135) pose = "ell";
  if (pattern === "1100" && indexGap(12) >= (previous === "victory" ? 0.15 : 0.19)) pose = "victory";
  if (pattern === "1001" && indexGap(20) >= 0.29) pose = "horns";
  if (previous && pose !== previous) return classifyStaticHand(points, aspect);
  if (!pose) return INVALID;

  const jointConfidence = Math.min(...fingers.map(finger => finger.state === "extended"
    ? Math.min(finger.angle, finger.distalAngle) / 180 : (180 - finger.angle) / 58));
  const thumbConfidence = ["ell", "thumb"].includes(pose)
    ? Math.min(geometry.thumb.angle, geometry.thumb.distalAngle) / 180 : 1;
  return { pose, label: POSES[pose].label, confidence: Math.min(1, jointConfidence, thumbConfidence) };
}

export function resolveHandGestures(detections) {
  if (!detections.length) return { ...INVALID, hand: "Sin mano", label: "Buscando mano" };
  const fist = detections.find(({ gesture }) => gesture.fist);
  const hand = HAND_NAMES[fist?.side] ?? detections.map(row => HAND_NAMES[row.side] ?? "incierta").join(" y ");
  if (fist) return { ...fist.gesture, hand, code: 11 };

  const sides = new Set(detections.map(row => row.side));
  if ([...sides].some(side => !SIDES.includes(side)) || sides.size !== detections.length) {
    return { ...INVALID, hand, label: "Lateralidad incierta" };
  }
  const requests = detections.filter(row => row.gesture.pose);
  if (requests.length > 1) return { ...INVALID, hand, conflict: true, label: "Órdenes simultáneas" };
  if (detections.some(row => !row.gesture.pose && !row.gesture.neutral)) return { ...INVALID, hand };
  if (!requests.length) return { ...NEUTRAL, hand, code: 11 };
  const [{gesture, side, handednessScore}] = requests;
  return { ...gesture, hand: HAND_NAMES[side], code: POSES[gesture.pose][side],
    poseConfidence: gesture.confidence, lateralConfidence: handednessScore ?? 0,
    confidence: Math.min(gesture.confidence, handednessScore ?? 0) };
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
