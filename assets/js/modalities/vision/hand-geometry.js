const REQUIRED_LANDMARKS = 21;

const FINGER_JOINTS = Object.freeze({
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20]
});

function point3D(point) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new TypeError("Landmark inválido: se requieren coordenadas x e y finitas");
  }

  return {
    x: point.x,
    y: point.y,
    z: Number.isFinite(point.z) ? point.z : 0
  };
}

export function validateLandmarks(landmarks) {
  return Array.isArray(landmarks) &&
    landmarks.length === REQUIRED_LANDMARKS &&
    landmarks.every(point =>
      point && Number.isFinite(point.x) &&
      Number.isFinite(point.y) &&
      (point.z === undefined || Number.isFinite(point.z))
    );
}

export function distance3D(a, b) {
  const p1 = point3D(a);
  const p2 = point3D(b);

  return Math.hypot(
    p1.x - p2.x,
    p1.y - p2.y,
    p1.z - p2.z
  );
}

// Calcula el ángulo A-B-C. Una articulación extendida se aproxima a 180°.
export function angleDegrees(a, b, c) {
  const p1 = point3D(a);
  const p2 = point3D(b);
  const p3 = point3D(c);

  const v1 = {
    x: p1.x - p2.x,
    y: p1.y - p2.y,
    z: p1.z - p2.z
  };

  const v2 = {
    x: p3.x - p2.x,
    y: p3.y - p2.y,
    z: p3.z - p2.z
  };

  const denominator =
    Math.hypot(v1.x, v1.y, v1.z) *
    Math.hypot(v2.x, v2.y, v2.z);

  if (denominator === 0) return null;

  const dot =
    v1.x * v2.x +
    v1.y * v2.y +
    v1.z * v2.z;

  const cosine = Math.max(-1, Math.min(1, dot / denominator));

  return Math.acos(cosine) * (180 / Math.PI);
}

export function analyzeHandGeometry(landmarks, options = {}) {
  if (!validateLandmarks(landmarks)) {
    return {
      valid: false,
      reason: "Se requieren exactamente 21 landmarks válidos"
    };
  }

  const extendedAngle = options.extendedAngle ?? 155;
  const curledAngle = options.curledAngle ?? 135;

  // Distancia muñeca (0) a MCP del dedo medio (9).
  const palmScale = distance3D(landmarks[0], landmarks[9]);

  if (!Number.isFinite(palmScale) || palmScale < 1e-6) {
    return {
      valid: false,
      reason: "Escala de palma insuficiente"
    };
  }

  const fingers = {};

  for (const [name, [, pip, dip, tip]] of Object.entries(FINGER_JOINTS)) {
    const angle = angleDegrees(
      landmarks[pip - 1],
      landmarks[pip],
      landmarks[dip]
    );

    const distalAngle = angleDegrees(
      landmarks[pip],
      landmarks[dip],
      landmarks[tip]
    );

    let state = "uncertain";

    if (
      angle !== null &&
      angle >= extendedAngle &&
      distalAngle !== null &&
      distalAngle >= 145
    ) {
      state = "extended";
    } else if (angle !== null && angle <= curledAngle) {
      state = "curled";
    }

    fingers[name] = { angle, distalAngle, state };
  }

  const thumbIndexDistance = distance3D(landmarks[4], landmarks[8]);
  const thumbIndexRatio = thumbIndexDistance / palmScale;
  const thumb = {
    angle: angleDegrees(landmarks[1], landmarks[2], landmarks[3]),
    distalAngle: angleDegrees(landmarks[2], landmarks[3], landmarks[4])
  };

  return {
    valid: true,
    palmScale,
    thumbIndexDistance,
    thumbIndexRatio,
    fingers,
    thumb
  };
}
