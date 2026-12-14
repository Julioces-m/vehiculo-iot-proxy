import { CameraController } from "./camera.js?v=vision-manos-v1";
import { HandTracker } from "./hand-tracker.js";
import { distance3D, validateLandmarks } from "./hand-geometry.js";
import { createGestureStability } from "./gesture-stability.js";
import { VisionRenderer } from "./vision-renderer.js";
import { classifyStaticHand, resolveHandGestures, smoothLandmarks } from "./static-hand.js?v=vision-manos-v1";
import { LOCAL_COMMANDS } from "../../twin-bridge.js";

const NEUTRAL_MS = 300;
const FRAME_TIMEOUT_MS = 200;
const TIMING = { activationMs: 220, fistMs: 300, trackingLossMs: 500 };

export function createVisionController({
  video, canvas, manager, onState = () => {},
  makeCamera = () => new CameraController(video),
  makeTracker = () => new HandTracker(),
  renderer = new VisionRenderer(canvas)
}) {
  const stability = createGestureStability({ timing: TIMING });
  let camera, tracker, startup, token, stableSince, activeCode, lastDispatch, lastFrame;
  let tracks = new Map();
  let samples = 0;
  let calibrated = false;
  let collecting = false;
  let minimumConfidence = 0.8;
  let status = "Cámara apagada";
  let message = "";
  let gesture;
  let detections = [];

  function publish() {
    onState({
      running: camera?.running === true,
      starting: Boolean(startup) || status === "Recuperando conexión",
      status,
      armed: token != null,
      armable: calibrated && stableSince != null && performance.now() - stableSince >= NEUTRAL_MS,
      calibrated,
      collecting,
      calibration: collecting ? "Mantén la palma abierta" : null,
      hand: gesture?.hand ?? "Sin mano",
      gesture: gesture?.label ?? "Sin gesto",
      confidence: gesture?.confidence ?? 0,
      command: LOCAL_COMMANDS[gesture?.code] ?? "DETENER",
      movement: activeCode == null ? "En pausa" : LOCAL_COMMANDS[activeCode],
      message,
      diagnostics: detections.map(({ handedness, handednessScore, landmarks }) =>
        `${handedness} · lateralidad ${Math.round((handednessScore ?? 0) * 100)}% · ${landmarks?.length ?? 0} puntos`).join("\n")
    });
  }

  function stop(reason = "DETENER manual") {
    if (token != null && manager.snapshot().owner === "vision" && manager.snapshot().generation === token) {
      manager.release(reason);
    }
    token = null;
    activeCode = null;
    lastDispatch = -Infinity;
    stability.reset();
    message = reason;
    publish();
  }

  function observe(sourceVideo, found) {
    const aspect = sourceVideo.videoWidth / sourceVideo.videoHeight;
    const nextTracks = new Map();
    const poses = found.map(({handedness: side, handednessScore, landmarks}) => {
      const previous = tracks.get(side);
      const jumped = previous && validateLandmarks(landmarks) && distance3D(previous.points[0], landmarks[0]) > 0.14;
      const raw = classifyStaticHand(landmarks, aspect, jumped ? null : previous?.pose);
      if (!raw.pose || raw.fist || !validateLandmarks(landmarks)) return { side, handednessScore, gesture: raw };
      const points = smoothLandmarks(jumped ? null : previous?.points, landmarks);
      const filtered = classifyStaticHand(points, aspect, previous?.pose);
      nextTracks.set(side, { points, pose: filtered.pose });
      return {side, handednessScore, gesture: jumped || filtered.pose !== raw.pose
        ? {label: "Gesto en transición", confidence: 0} : filtered};
    });
    tracks = nextTracks;
    return resolveHandGestures(poses);
  }

  function onFrame(sourceVideo, now) {
    if (document.hidden) return close();
    lastFrame = now;
    detections = tracker.detect(sourceVideo, now);
    gesture = observe(sourceVideo, detections);
    const neutral = gesture.neutral === true;
    if (neutral) {
      stableSince ??= now;
      samples++;
      if (collecting && samples >= 4 && now - stableSince >= NEUTRAL_MS) {
        calibrated = true;
        collecting = false;
        message = "";
      }
    } else {
      stableSince = null;
      samples = 0;
    }

    if (token != null) {
      const code = gesture.pose && gesture.confidence >= minimumConfidence ? gesture.code : undefined;
      const changed = activeCode != null && code !== activeCode && !neutral;
      const valid = Boolean(neutral || code) && !changed;
      const decision = stability.update({ code, valid, fist: gesture.fist, neutral, now });
      if (decision.type === "DISARM") {
        stop(decision.reason);
      } else if (decision.type === "PAUSE") {
        activeCode = null;
        if (!manager.pause("vision", token, { neutral })) stop("Autorización perdida");
        else message = !valid && !gesture.fist ? gesture.label : "";
      } else if (!manager.heartbeat("vision", token)) {
        stop("Autorización caducada");
      } else if (activeCode !== code || (!manager.isReal() && code < 9 && now - lastDispatch >= 100)) {
        if (!manager.submit("vision", token, code)) stop("Orden rechazada");
        else {
          activeCode = code;
          lastDispatch = now;
          message = "";
        }
      }
    }

    renderer.draw(sourceVideo, detections);
    publish();
  }

  async function start() {
    if (startup || camera) return false;
    const attempt = { cancelled: false };
    startup = attempt;
    const nextCamera = camera = makeCamera();
    status = "Iniciando cámara";
    message = "";
    publish();
    try {
      return await nextCamera.start(onFrame, fail, {
        async prepare() {
          status = "Preparando reconocimiento";
          publish();
          const nextTracker = makeTracker();
          try {
            await nextTracker.initialize();
            if (!attempt.cancelled) tracker = nextTracker;
          } finally {
            if (tracker !== nextTracker) nextTracker.close();
          }
        },
        onRecover() {
          status = "Recuperando conexión";
          resetCalibration();
          stop("Se perdió el video. Vuelve a habilitar los gestos cuando se recupere.");
        },
        onReady() {
          status = "Cámara lista";
          calibrate();
        }
      });
    } catch (error) {
      if (!attempt.cancelled) fail(error);
      return false;
    } finally {
      if (startup === attempt) startup = null;
      publish();
    }
  }

  function resetCalibration() {
    stableSince = lastFrame = gesture = null;
    tracks.clear();
    detections = [];
    samples = 0;
    calibrated = collecting = false;
  }

  function calibrate() {
    if (!camera?.running) return false;
    resetCalibration();
    collecting = true;
    stop("");
    return true;
  }

  function arm() {
    const now = performance.now();
    if (!camera?.running || token != null || !calibrated || stableSince == null ||
        now - stableSince < NEUTRAL_MS || now - lastFrame >= FRAME_TIMEOUT_MS) return false;
    token = manager.acquire("vision");
    message = token == null ? "Control ocupado o armado REAL pendiente" : "";
    publish();
    return token != null;
  }

  function setConfidence(value) {
    if (![0.76, 0.8, 0.86].includes(value) || value === minimumConfidence) return;
    minimumConfidence = value;
    stop("Habilita los gestos con la palma abierta.");
  }

  function close() {
    if (startup) startup.cancelled = true;
    camera?.stop();
    tracker?.close();
    camera = tracker = null;
    resetCalibration();
    status = "Cámara apagada";
    stop("");
    renderer.clear();
  }

  function fail(error) {
    close();
    status = "Error de cámara";
    message = error.message;
    publish();
  }

  return { start, stop, calibrate, arm, setConfidence, close, publish };
}
