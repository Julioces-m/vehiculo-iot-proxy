import { CameraController } from "./camera.js";
import { HandTracker } from "./hand-tracker.js";
import { NeutralCalibration } from "./calibration.js";
import { PoseTracking } from "./pose-tracking.js";
import { LabSession } from "./lab-session.js";
import { CATALOG } from "./gesture-command-mapper.js";
import { describeGestureDiagnostics } from "./gesture-diagnostics.js";
import { VisionRenderer } from "./vision-renderer.js";
import { CONFIG } from "./config.js";

const CODES = new Map(
  CATALOG.map(row => [row.command, row.id])
);

export function createVisionController({
  video,
  canvas,
  manager,
  onState = () => {}
}) {
  const calibration = new NeutralCalibration();
  const poses = new PoseTracking();
  const renderer = new VisionRenderer(canvas);

  let camera = null;
  let tracker = null;
  let observation = null;
  let generation = 0;
  let starting = false;
  let token = null;
  let frameTimer = null;
  let lastFrame = null;
  let message = "Camara desactivada";
  let lastDispatch = -Infinity;
  let previousCode = null;

  const session = new LabSession(event => {
    if (event.type === "STOP") {
      releaseControl();
      message = event.reason;
    }

    if (event.type === "ERROR") {
      message = event.message;
    }
  });

  function publish() {
    onState({
      running: camera?.running === true,
      starting,
      armed: session.armed,
      calibrated: Boolean(calibration.reference),
      collecting: calibration.collecting,
      calibration: calibration.feedback,
      hands: observation?.observations?.length ?? 0,
      command: session.lastDecision?.command ?? "DETENER",
      message,
      diagnostics: describeGestureDiagnostics({
        observation,
        session,
        calibration,
        running: camera?.running === true
      })
    });
  }

  function releaseControl() {
    if (token !== null &&
        manager.snapshot().owner === "vision" &&
        manager.snapshot().generation === token) {
      manager.release("Vision detenida");
    }

    token = null;
    previousCode = null;
    lastDispatch = -Infinity;
  }

  function stop(reason = "DETENER manual") {
    session.stop(reason);
    releaseControl();
    message = reason;
    publish();
  }

  function clearFrameTimer() {
    clearTimeout(frameTimer);
    frameTimer = null;
  }

  function checkMissingFrame() {
    const now = performance.now();

    if (lastFrame === null) return;

    const remaining =
      CONFIG.safety.safetyTimeoutMs - (now - lastFrame);

    if (remaining > 0) {
      frameTimer = setTimeout(checkMissingFrame, remaining);
      return;
    }

    frameTimer = null;
    observation = null;
    poses.reset();
    calibration.clearSamples();
    renderer.clear();

    stop("Sin fotogramas de camara");
  }

  function onFrame(sourceVideo, now) {
    if (document.hidden) {
      close("Pestana oculta");
      return;
    }

    clearFrameTimer();

    lastFrame = now;

    frameTimer = setTimeout(
      checkMissingFrame,
      CONFIG.safety.safetyTimeoutMs
    );

    const hands = tracker.detect(sourceVideo, now);

    observation = poses.observe(
      hands,
      sourceVideo.videoWidth / sourceVideo.videoHeight,
      calibration.reference,
      { diagnose: true }
    );

    calibration.observe(
      observation.states,
      now,
      observation.ambiguous
    );

    session.frame(
      observation.states,
      observation.ambiguous,
      now,
      observation.observations
        .filter(hand => hand.issue)
        .map(hand => hand.issue)
    );

    // TWIN_VISION_HEARTBEAT_V1

    if (session.armed && token !== null) {
      if (!manager.heartbeat("vision", token)) {
        stop("Autorizacion de vision caducada");
      }
    }

    if (session.armed) {
      const state = session.controller.getState();
      const command = state.activeCommand;
      const code = CODES.get(command);

      const valid =
        !observation.ambiguous &&
        state.invalidSince === null &&
        state.noCommandSince === null;

      if (!valid || !code || code === 11) {
        if (previousCode !== null) {
          stop("Gesto interrumpido");
        }
      } else if (
        code !== previousCode ||
        now - lastDispatch >= 75
      ) {
        if (!manager.submit("vision", token, code)) {
          stop("Autorizacion de vision perdida");
        } else {
          previousCode = code;
          lastDispatch = now;
          message = command;
        }
      }
    }

    renderer.draw(sourceVideo, hands);
    publish();
  }

  async function start() {
    if (starting || camera?.running) return false;

    const currentGeneration = ++generation;
    const nextTracker = new HandTracker();
    const nextCamera = new CameraController(video);

    starting = true;
    message = "Cargando MediaPipe";
    publish();

    try {
      await nextTracker.initialize();

      if (generation !== currentGeneration) return false;

      tracker = nextTracker;
      camera = nextCamera;

      session.open();

      await nextCamera.start(
        (sourceVideo, now) => {
          if (generation === currentGeneration) {
            onFrame(sourceVideo, now);
          }
        },
        error => {
          if (generation === currentGeneration) {
            close(error.message);
          }
        }
      );

      if (generation !== currentGeneration) return false;

      message = "Camara activa. Calibra ambas manos.";
      return true;

    } catch (error) {
      if (generation === currentGeneration) {
        close(error.message);
      }

      return false;

    } finally {
      if (generation !== currentGeneration) {
        nextCamera.stop();
        nextTracker.close();
      }

      starting = false;
      publish();
    }
  }

  function calibrate() {
    if (!camera?.running) return false;

    stop("Recalibracion");
    poses.reset();
    calibration.begin();
    message = "Muestra ambos indices verticales";
    publish();

    return true;
  }

  function arm() {
    if (!camera?.running || token !== null) return false;

    const acquired = manager.acquire("vision");

    if (acquired === null) {
      message = "Control ocupado o modo no permitido";
      publish();
      return false;
    }

    token = acquired;

    if (!session.arm(performance.now(), calibration.reference)) {
      releaseControl();
      message = "Completa la calibracion y muestra pose neutral";
      publish();
      return false;
    }

    previousCode = null;
    lastDispatch = -Infinity;

    message = "Vision habilitada en DEMO";
    publish();

    return true;
  }

  function close(reason = "Camara cerrada") {
    generation++;
    clearFrameTimer();
    releaseControl();
    session.close();

    camera?.stop();
    tracker?.close();

    camera = null;
    tracker = null;

    lastFrame = null;
    observation = null;

    calibration.reset();
    poses.reset();
    renderer.clear();

    message = reason;
    publish();
  }

  return {
    start,
    calibrate,
    arm,
    stop,
    close,
    publish
  };
}
