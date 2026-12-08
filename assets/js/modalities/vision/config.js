export const CONFIG = Object.freeze({
  mediapipe: {
    wasmPath: new URL("../../../vendor/mediapipe/wasm", import.meta.url).href,
    modelPath: new URL("../../../models/hand_landmarker.task", import.meta.url).href,
    numHands: 2,
    handednessConfidence: 0.65
  },
  camera: { width: 1280, height: 720, targetFps: 20, mirroredPreview: true },
  safety: { activationMs: 250, safetyTimeoutMs: 200, preventiveSingleFist: true },
  calibration: { durationMs: 500, minimumSamples: 5, maxDriftDegrees: 8, maxNeutralDegrees: 35 },
  gesture: { deadZoneDegrees: 12, enterDegrees: 22, maxTiltDegrees: 75, pinchEnter: 0.28, pinchExit: 0.36 }
});

