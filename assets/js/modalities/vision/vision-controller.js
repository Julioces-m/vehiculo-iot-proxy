import { createGestureStability, DEMO_TIMING } from "./gesture-stability.js";
import { mapGesturesToCommand } from "./gesture-command-mapper.js";
import { GESTURES, isNeutralPose } from "./gesture-engine.js";

// TWIN_VISION_STABILITY_V2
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
  let sourceSide = null;
  let decisionTime = null;

  const stability = createGestureStability();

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
    stability.reset();
    sourceSide = null;
    decisionTime = null;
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
      DEMO_TIMING.trackingLossMs - (now - lastFrame);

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
      DEMO_TIMING.trackingLossMs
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

    if (!session.armed) {
      session.frame(
        observation.states,
        observation.ambiguous,
        now,
        observation.observations
          .filter(hand => hand.issue)
          .map(hand => hand.issue)
      );
    } else {
      const states = observation.states;
      const mapped = mapGesturesToCommand(states);

      const fist = Object.values(states)
        .some(state => state.gesture === GESTURES.FIST);

      const neutral =
        !observation.ambiguous &&
        !mapped.ambiguous &&
        Object.keys(states).length > 0 &&
        Object.values(states).every(isNeutralPose);

      const sourceLost =
        sourceSide !== null && !states[sourceSide];

      const valid =
        !observation.ambiguous &&
        !mapped.ambiguous &&
        mapped.trackingValid &&
        (!sourceLost || neutral);

      const code = CODES.get(mapped.candidateCommand);

      const decision = stability.update({
        code,
        valid,
        fist,
        neutral,
        now
      });

      session.lastFrame = now;
      session.lastNeutral = neutral;

      session.lastDecision = {
        candidates: mapped.candidates,
        command: mapped.candidateCommand,
        ambiguity: mapped.ambiguityReasons,
        tracking: sourceLost
          ? "Mano activa perdida"
          : valid
          ? "Seguimiento valido"
          : "Seguimiento incierto",
        frameGapMs: decisionTime === null
          ? null
          : now - decisionTime,
        stabilityMs: decision.type === "COMMAND" ||
          decision.type === "HOLD"
          ? DEMO_TIMING.activationMs
          : 0,
        invalidMs: 0,
        result: decision.reason || decision.type
      };

      decisionTime = now;

      if (decision.type === "DISARM") {
        stop(decision.reason);
      } else if (decision.type === "PAUSE") {
        if (!manager.pause("vision", token)) {
          stop("Autorizacion perdida");
        } else {
          previousCode = null;
          if (neutral) sourceSide = null;
          message = decision.reason;
        }
      } else {
        const nextCode = decision.code;

        const accessory =
          nextCode === 9 || nextCode === 10;

        if (!manager.heartbeat("vision", token)) {
          stop("Autorizacion caducada");
        } else if (
          nextCode !== previousCode ||
          (!accessory &&
           now - lastDispatch >= DEMO_TIMING.renewalMs)
        ) {
          if (!manager.submit("vision", token, nextCode)) {
            stop("Orden virtual rechazada");
          } else {
            previousCode = nextCode;
            sourceSide = mapped.sourceSide;
            lastDispatch = now;
            message = mapped.candidateCommand;
          }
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
