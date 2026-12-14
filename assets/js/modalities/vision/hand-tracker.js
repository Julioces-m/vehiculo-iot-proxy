import { CONFIG } from "./config.js";
import { normalizeHandedness } from "./hand-observation.js";

let fileset;
async function loadMediaPipe() {
  const { FilesetResolver, HandLandmarker } = await import("../../../vendor/mediapipe/vision_bundle.mjs");
  fileset ??= FilesetResolver.forVisionTasks(CONFIG.mediapipe.wasmPath).catch(error => {
    fileset = undefined;
    throw error;
  });
  const vision = await fileset;
  return options => HandLandmarker.createFromOptions(vision, options);
}

export class HandTracker {
  landmarker = null;
  generation = 0;
  lastTimestamp = -Infinity;
  delegate = null;

  constructor({ load = loadMediaPipe, makeCanvas = () => globalThis.document?.createElement?.("canvas") } = {}) {
    this.load = load;
    this.makeCanvas = makeCanvas;
  }

  async initialize(confidence = CONFIG.mediapipe.detectionConfidence) {
    this.confidence = confidence;
    const generation = this.generation;
    this.create = await this.load();
    await this.initializeDelegate("GPU", generation);
  }

  async initializeDelegate(delegate, generation) {
    if (generation !== this.generation) return false;
    const canvas = this.makeCanvas();
    const listeners = new AbortController();
    this.contextLost = false;
    this.listeners = listeners;
    canvas?.addEventListener("webglcontextlost", () => { this.contextLost = true; }, { signal: listeners.signal });
    let model;
    try {
      model = await this.create({
        ...(canvas ? { canvas } : {}),
        baseOptions: { modelAssetPath: CONFIG.mediapipe.modelPath, delegate },
        runningMode: "VIDEO",
        numHands: CONFIG.mediapipe.numHands,
        minHandDetectionConfidence: this.confidence,
        minHandPresenceConfidence: this.confidence,
        minTrackingConfidence: CONFIG.mediapipe.trackingConfidence
      });
    } catch (error) {
      listeners.abort();
      if (generation !== this.generation) return false;
      if (delegate === "GPU") return this.initializeDelegate("CPU", generation);
      throw error;
    }
    if (generation !== this.generation) {
      listeners.abort();
      model.close();
      return false;
    }
    this.landmarker = model;
    this.delegate = delegate;
    return true;
  }

  async useCPU() {
    if (this.delegate !== "GPU") return false;
    this.close();
    return this.initializeDelegate("CPU", this.generation);
  }

  async setDetection(confidence) {
    this.confidence = confidence;
    await this.landmarker?.setOptions({ minHandDetectionConfidence: confidence, minHandPresenceConfidence: confidence });
  }

  detect(video, timestamp) {
    if (this.delegate === "GPU" && this.contextLost) throw new Error("Contexto WebGL perdido.");
    this.lastTimestamp = Math.max(Number.isFinite(timestamp) ? timestamp : performance.now(), this.lastTimestamp + 0.01);
    // La vista previa se refleja con CSS, el modelo recibe la imagen original.
    const result = this.landmarker.detectForVideo(video, this.lastTimestamp);
    return result.landmarks.map((landmarks, index) => {
      const category = result.handedness?.[index]?.[0];
      return {
        landmarks,
        handednessScore: category?.score ?? null,
        handedness: normalizeHandedness(category, { minimumScore: CONFIG.mediapipe.handednessConfidence })
      };
    });
  }

  close() {
    this.generation++;
    this.listeners?.abort();
    const model = this.landmarker;
    this.landmarker = null;
    this.delegate = null;
    try { model?.close(); } catch { /* El contexto del delegado puede haberse perdido. */ }
  }
}
