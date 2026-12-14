import { CameraController } from "./camera.js";
import { HandTracker } from "./hand-tracker.js";
import { distance3D, validateLandmarks } from "./hand-geometry.js";
import { createGestureStability } from "./gesture-stability.js";
import { VisionRenderer } from "./vision-renderer.js";
import { classifyStaticHand, HAND_COMMANDS, smoothLandmarks } from "./static-hand.js";
import { LOCAL_COMMANDS } from "../../twin-bridge.js";

const NEUTRAL_MS = 350;
const FRAME_TIMEOUT_MS = 200;
const TIMING = { activationMs: 220, fistMs: 300, trackingLossMs: 500 };

export function createVisionController({
  video, canvas, manager, onState = () => {},
  makeCamera = () => new CameraController(video),
  makeTracker = () => new HandTracker(),
  renderer = new VisionRenderer(canvas)
}) {
  const stability = createGestureStability({ timing: TIMING });
  let camera, tracker, startup, token, guard, stableSince, activeCode, lastDispatch;
  let lastFrame, awaitingFirstFrame = false;
  let points, wrist, count, samples = 0;
  let calibrated = false;
  let collecting = false;
  let group = "drive";
  let minimumConfidence = 0.8;
  let message = "Cámara desactivada";
  let gesture;
  let hands = 0;

  function publish() {
    onState({
      running: camera?.running === true,
      starting: Boolean(startup),
      armed: token != null,
      armable: calibrated && stableSince != null && performance.now() - stableSince >= NEUTRAL_MS,
      calibrated,
      collecting,
      calibration: collecting ? "Mantén la palma abierta · " + samples + "/5 muestras" : null,
      hands,
      gesture: gesture?.label ?? "Sin gesto",
      confidence: gesture?.confidence ?? 0,
      command: LOCAL_COMMANDS[HAND_COMMANDS[group][(gesture?.count ?? 0) - 1]] ?? "DETENER",
      message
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

  function setGroup(value) {
    if (!Object.hasOwn(HAND_COMMANDS, value) || group === value) return;
    stop("Grupo cambiado. Habilita los gestos de nuevo.");
    group = value;
    stableSince = null;
    samples = 0;
    publish();
  }

  function onFrame(sourceVideo, now) {
    if (document.hidden) return close("Pestaña oculta");
    if (awaitingFirstFrame) {
      clearTimeout(guard);
      guard = undefined;
      awaitingFirstFrame = false;
    }
    guard ??= setTimeout(checkFrames, FRAME_TIMEOUT_MS);
    lastFrame = now;
    const detections = tracker.detect(sourceVideo, now);
    hands = detections.length;
    const raw = hands === 1 ? detections[0].landmarks : null;
    const aspect = sourceVideo.videoWidth / sourceVideo.videoHeight;
    const complete = validateLandmarks(raw);
    const jumped = complete && wrist && distance3D(wrist, raw[0]) > 0.14;
    const observed = complete && !jumped ? classifyStaticHand(raw, aspect) : null;
    wrist = complete ? raw[0] : null;
    points = observed?.count ? smoothLandmarks(points, raw) : null;
    gesture = points ? classifyStaticHand(points, aspect, count) : observed;
    count = gesture?.count;
    const neutral = gesture?.neutral === true;
    if (neutral) {
      stableSince ??= now;
      samples = Math.min(5, samples + 1);
      if (collecting && samples >= 5 && now - stableSince >= NEUTRAL_MS) {
        calibrated = true;
        collecting = false;
        message = "Palma neutra verificada. Ya puedes habilitar los gestos.";
      }
    } else {
      stableSince = null;
      samples = 0;
    }

    if (token != null) {
      const code = gesture?.confidence >= minimumConfidence ? HAND_COMMANDS[group][(count ?? 0) - 1] : undefined;
      const changed = activeCode != null && code !== activeCode && !neutral;
      const valid = Boolean(neutral || code) && !changed;
      const decision = stability.update({ code, valid, fist: gesture?.stop && !neutral, neutral, now });
      if (decision.type === "DISARM") {
        stop(decision.reason);
      } else if (decision.type === "PAUSE") {
        activeCode = null;
        if (!manager.pause("vision", token, { neutral })) stop("Autorización perdida");
        else message = decision.reason;
      } else if (!manager.heartbeat("vision", token)) {
        stop("Autorización caducada");
      } else if (activeCode !== code || (!manager.isReal() && code < 9 && now - lastDispatch >= 100)) {
        if (!manager.submit("vision", token, code)) stop("Orden rechazada");
        else {
          activeCode = code;
          lastDispatch = now;
          message = "Entrada: " + LOCAL_COMMANDS[code];
        }
      }
    }

    renderer.draw(sourceVideo, detections);
    publish();
  }

  function checkFrames() {
    guard = undefined;
    const elapsed = performance.now() - lastFrame;
    if (!Number.isFinite(elapsed) || elapsed >= FRAME_TIMEOUT_MS) {
      close("Sin fotogramas de cámara. Vuelve a abrirla para continuar.");
    } else {
      guard = setTimeout(checkFrames, FRAME_TIMEOUT_MS - elapsed);
    }
  }

  async function start() {
    if (startup || camera) return false;
    const attempt = { cancelled: false, attached: false };
    startup = attempt;
    const nextCamera = makeCamera();
    const nextTracker = makeTracker();
    message = "Cargando MediaPipe";
    publish();
    try {
      await nextTracker.initialize();
      if (attempt.cancelled) return false;
      attempt.attached = true;
      tracker = nextTracker;
      camera = nextCamera;
      if (!await camera.start(onFrame, error => close(error.message)) || attempt.cancelled) return false;
      lastFrame = performance.now();
      awaitingFirstFrame = true;
      guard ??= setTimeout(checkFrames, 1200);
      calibrate();
      return true;
    } catch (error) {
      if (!attempt.cancelled) close(error.message);
      return false;
    } finally {
      if (startup === attempt) startup = null;
      if (!attempt.attached) nextTracker.close();
      publish();
    }
  }

  function calibrate() {
    if (!camera?.running) return false;
    stop("Mantén una palma abierta dentro del cuadro.");
    calibrated = false;
    stableSince = null;
    samples = 0;
    collecting = true;
    publish();
    return true;
  }

  function arm() {
    const now = performance.now();
    if (!camera?.running || token != null || !calibrated || stableSince == null ||
        now - stableSince < NEUTRAL_MS || now - lastFrame >= FRAME_TIMEOUT_MS) return false;
    token = manager.acquire("vision");
    message = token == null ? "Control ocupado o armado REAL pendiente" : "Visión armada";
    publish();
    return token != null;
  }

  function setConfidence(value) {
    if (![0.76, 0.8, 0.86].includes(value) || value === minimumConfidence) return;
    minimumConfidence = value;
    stop("Umbral actualizado. Muestra la palma y habilita los gestos.");
  }

  function close(reason = "Cámara cerrada") {
    if (startup) startup.cancelled = true;
    stop(reason);
    clearTimeout(guard);
    guard = undefined;
    awaitingFirstFrame = false;
    camera?.stop();
    tracker?.close();
    camera = tracker = null;
    points = wrist = count = gesture = stableSince = lastFrame = null;
    samples = hands = 0;
    calibrated = collecting = false;
    renderer.clear();
    publish();
  }

  return { start, stop, calibrate, arm, setGroup, setConfidence, close, publish };
}
