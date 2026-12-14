import { CONFIG } from "./config.js";
import { normalizeHandedness } from "./hand-observation.js";

export class HandTracker {
  landmarker = null;

  async initialize() {
    const { FilesetResolver, HandLandmarker } = await import("../../../vendor/mediapipe/vision_bundle.mjs");
    const vision = await FilesetResolver.forVisionTasks(CONFIG.mediapipe.wasmPath);
    const options = {
      baseOptions: { modelAssetPath: CONFIG.mediapipe.modelPath, delegate: "GPU" },
      runningMode: "VIDEO",
      numHands: CONFIG.mediapipe.numHands,
      minHandDetectionConfidence: CONFIG.mediapipe.detectionConfidence,
      minHandPresenceConfidence: CONFIG.mediapipe.detectionConfidence,
      minTrackingConfidence: CONFIG.mediapipe.trackingConfidence
    };
    try {
      this.landmarker = await HandLandmarker.createFromOptions(vision, options);
    } catch {
      options.baseOptions.delegate = "CPU";
      this.landmarker = await HandLandmarker.createFromOptions(vision, options);
    }
  }

  detect(video, timestamp) {
    // La vista previa se refleja con CSS; el video de inferencia conserva sus píxeles originales.
    const result = this.landmarker.detectForVideo(video, timestamp);
    return result.landmarks.map((landmarks, index) => {
      const category = result.handedness?.[index]?.[0];
      return {
        landmarks,
        worldLandmarks: result.worldLandmarks?.[index],
        rawHandedness: category?.categoryName ?? null,
        handednessScore: category?.score ?? null,
        handedness: normalizeHandedness(category, { minimumScore: CONFIG.mediapipe.handednessConfidence })
      };
    });
  }

  close() {
    this.landmarker?.close();
    this.landmarker = null;
  }
}

