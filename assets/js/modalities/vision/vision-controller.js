import { CameraController } from "./camera.js?v=control-movil-v1";
import { HandTracker } from "./hand-tracker.js?v=control-movil-v1";
import { distance3D, validateLandmarks } from "./hand-geometry.js";
import { createGestureStability } from "./gesture-stability.js?v=gestos-real-v1";
import { VisionRenderer } from "./vision-renderer.js?v=control-movil-v1";
import { classifyStaticHand, resolveHandGestures, smoothLandmarks } from "./static-hand.js?v=gestos-real-v1";
import { errorName } from "../../control-diagnostics.js";
import { LOCAL_COMMANDS } from "../../twin-bridge.js";

const NEUTRAL_MS = 300;
const FRAME_TIMEOUT_MS = 200;
const MIN_REAL_LATERAL_CONFIDENCE = 0.75;
const TIMING = { activationMs: 220, fistMs: 300, trackingLossMs: 500 };

export function createVisionController({
  video, canvas, manager, onState = () => {}, log = () => {},
  makeCamera = () => new CameraController(video),
  makeTracker = () => new HandTracker(),
  renderer = new VisionRenderer(canvas), clock = () => performance.now()
}) {
  const stability = createGestureStability({ timing: TIMING, sampleGapMs: FRAME_TIMEOUT_MS });
  let camera, tracker, startup, token, stableSince, activeCode, lastDispatch, lastFrame;
  let tracks = new Map();
  let samples = 0;
  let calibrated = false;
  let collecting = false;
  let minimumConfidence = 0.8;
  let detectionConfidence = 0.55;
  let modelChanging = false;
  let modelError = false;
  let phase = "Sin fotogramas";
  let decision = "Sin autorización de gestos";
  let status = "Cámara apagada";
  let message = "";
  let gesture;
  let detections = [];
  let transaction;

  function publish() {
    onState({
      running: camera?.running === true,
      starting: Boolean(startup) || status === "Recuperando conexión",
      status,
      armed: token != null,
      armable: calibrated && stableSince != null && clock() - stableSince >= NEUTRAL_MS,
      calibrated,
      collecting,
      calibration: collecting ? "Mantén la palma abierta" : null,
      hand: gesture?.hand ?? "Sin mano",
      gesture: gesture?.label ?? "Sin gesto",
      confidence: gesture?.confidence ?? 0,
      command: LOCAL_COMMANDS[gesture?.code] ?? "DETENER",
      movement: transaction?.label ?? (activeCode == null ? "En pausa" : LOCAL_COMMANDS[activeCode]),
      message,
      diagnostics: [
        "Modelo: " + (tracker?.delegate ?? "sin delegado") + " · " + phase,
        ...detections.map(({ handedness, handednessScore, landmarks }) =>
          `${landmarks?.length ?? 0} puntos · ${handedness} · lateralidad ${Math.round((handednessScore ?? 0) * 100)}%`),
        "Geometría: " + (gesture?.label ?? "sin clasificación"),
        "Control: " + decision
      ].join("\n")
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

  function safetyStop(reason) {
    const hadControl = token != null;
    stop(reason);
    if (hadControl) manager.disarmReal?.(reason);
  }

  function submitReal(code) {
    const request = { label: "Orden solicitada · " + LOCAL_COMMANDS[code] };
    const outcome = manager.submitVision(token, code, (phase, reason) => {
      if (phase === "blocked") {
        request.blocked = reason;
        return;
      }
      if (phase === "confirmed") request.confirmed = true;
      if (phase === "stopping") request.stopping = true;
      const name = LOCAL_COMMANDS[code];
      request.label = {
        sent: "Orden enviada · " + name,
        confirmed: name + " confirmado" + (request.stopping ? " · DETENER pendiente" : ""),
        rejected: "Movimiento rechazado · " + name,
        unconfirmed: "Movimiento sin ACK · " + name,
        stopping: "DETENER pendiente" + (request.confirmed ? " · " + name + " confirmado" : ""),
        stopped: request.confirmed ? name + " y DETENER confirmados" : "DETENER confirmado · Movimiento sin confirmar",
        unsafe: "DETENER sin confirmar"
      }[phase];
      if (transaction === request) publish();
    });

    if (outcome === "started" || outcome === "held") {
      if (outcome === "started") transaction = request;
      activeCode = code;
      decision = "Gesto estabilizado";
      message = "";
      return;
    }
    stability.requireNeutral();
    activeCode = null;
    const reason = {
      busy: (request.blocked ?? "Control ocupado.") + " Vuelve a neutro.",
      neutral: "Vuelve a neutro para intentar otra orden.",
      forbidden: "Comando sin permiso.",
      unauthorized: "Autorización de visión perdida."
    }[outcome];
    message = "Orden bloqueada · " + reason;
    log("visión: orden bloqueada", { code, reason });
    if (outcome === "unauthorized") stop(reason);
  }

  async function recoverModel(error) {
    const active = tracker;
    const gpu = active?.delegate === "GPU";
    modelChanging = true;
    resetCalibration();
    status = gpu ? "Recuperando reconocimiento" : "Error de reconocimiento";
    safetyStop("Inferencia interrumpida. Control de gestos detenido.");
    log("MediaPipe", { phase: "inferencia", delegate: active?.delegate, error: errorName(error) });
    try {
      if (!gpu || !await active.useCPU()) {
        if (tracker === active) modelError = true;
      } else if (tracker === active) {
        log("MediaPipe", { phase: "recuperado", delegate: "CPU" });
        status = "Cámara activa · Modelo listo";
        calibrate();
      }
    } catch (failure) {
      if (tracker === active) {
        modelError = true;
        log("MediaPipe", { phase: "recuperación", delegate: "CPU", error: errorName(failure) });
      }
    } finally {
      if (tracker === active) {
        if (modelError) {
          status = "Error de reconocimiento";
          message = "La cámara sigue activa. Cierra y vuelve a abrir para cargar el modelo.";
        }
        modelChanging = false;
        publish();
      }
    }
  }

  function onFrame(sourceVideo, now) {
    if (document.hidden || modelChanging || modelError) return;
    lastFrame = now;
    try {
      detections = tracker.detect(sourceVideo, now);
    } catch (error) {
      void recoverModel(error);
      return;
    }
    phase = detections.length ? "Mano detectada" : "Buscando mano";
    gesture = observe(sourceVideo, detections);
    const real = manager.isReal();
    const fresh = clock() - now < FRAME_TIMEOUT_MS;
    const neutral = fresh && gesture.neutral === true;
    const poseReady = (real ? gesture.poseConfidence : gesture.confidence) >= minimumConfidence;
    const sideReady = !real || gesture.lateralConfidence >= MIN_REAL_LATERAL_CONFIDENCE;
    decision = token == null ? "Gestos deshabilitados" :
      !fresh ? "Observación caducada" :
      gesture.pose && !sideReady ? "Confianza de lateralidad insuficiente" :
      gesture.pose && !poseReady ? "Confianza de clasificación insuficiente" :
      gesture.pose ? "Gesto válido" : gesture.label;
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
      if (real && gesture.fist) {
        safetyStop("Puño cerrado. DETENER de emergencia.");
      } else if (!manager.heartbeat("vision", token)) {
        stop("Autorización de visión perdida.");
      } else {
        processGesture();
      }
    }

    renderer.draw(sourceVideo, detections);
    publish();

    function processGesture() {
      if (real && manager.visionNeedsNeutral(token)) {
        if (!neutral) {
          stability.requireNeutral();
          activeCode = null;
          decision = "Vuelve a neutro para enviar otra orden";
        }
      }
      const code = fresh && gesture.pose && poseReady && sideReady ? gesture.code : undefined;
      const changed = activeCode != null && code !== activeCode && !neutral;
      const valid = Boolean(neutral || code) && !changed;
      const result = stability.update({
        code, valid, fist: gesture.fist, neutral, now,
        tracked: detections.some(({landmarks}) => validateLandmarks(landmarks)),
        uncertainCode: !changed && fresh ? gesture.code : undefined,
        conflict: gesture.conflict
      });
      if (result.type === "DISARM") {
        safetyStop(result.reason);
      } else if (result.type === "PAUSE") {
        activeCode = null;
        if (!manager.pause("vision", token, { neutral })) stop("Autorización perdida");
        else if (valid) {
          decision = result.reason;
          if (neutral) message = "";
        }
      } else if (real) {
        if (activeCode !== code) submitReal(code);
      } else if (activeCode !== code || (code < 9 && now - lastDispatch >= 100)) {
        if (!manager.submit("vision", token, code)) stop("El visor rechazó la orden.");
        else {
          activeCode = code;
          lastDispatch = now;
          message = "";
        }
      }
    }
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
          status = "Cámara activa · Modelo cargando";
          publish();
          const nextTracker = makeTracker();
          try {
            await nextTracker.initialize(detectionConfidence);
            if (!attempt.cancelled) tracker = nextTracker;
          } finally {
            if (tracker !== nextTracker) nextTracker.close();
          }
        },
        onRecover() {
          status = "Recuperando conexión";
          resetCalibration();
          safetyStop("Se perdió el video. Vuelve a habilitar los gestos cuando se recupere.");
        },
        onResize() {
          resetCalibration();
          safetyStop("Cambió la orientación o el tamaño del video.");
          if (!modelChanging && !modelError) calibrate();
        },
        onReady() {
          status = modelError ? "Error de reconocimiento" : "Cámara activa · Modelo listo";
          if (!modelError && !modelChanging) calibrate();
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
    if (!camera?.running || modelError) return false;
    resetCalibration();
    collecting = true;
    stop("");
    return true;
  }

  function arm() {
    const now = clock();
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

  async function setDetection(value) {
    if (![0.45, 0.55, 0.65].includes(value) || value === detectionConfidence || modelChanging) return;
    detectionConfidence = value;
    if (!tracker || modelError) return;
    const active = tracker;
    resetCalibration();
    safetyStop("Se cambió la sensibilidad de cámara.");
    modelChanging = true;
    try {
      await active.setDetection(value);
      if (active === tracker) calibrate();
    } catch (error) {
      if (active === tracker) await recoverModel(error);
    } finally {
      if (active === tracker) modelChanging = false;
    }
  }

  function close() {
    transaction = undefined;
    modelChanging = modelError = false;
    phase = "Sin fotogramas";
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
    safetyStop("Error de cámara. Control de gestos detenido.");
    log("cámara", { phase: status, error: errorName(error) });
    close();
    status = "Error de cámara";
    message = error.message;
    publish();
  }

  return { start, stop, calibrate, arm, setConfidence, setDetection, close, publish };
}
