import {
  calibrate,
  classify,
  defaults,
  GESTURES,
  GestureFilter,
  screenPose,
  screenAxes,
  smoothOrientation
} from "./sensors.js";

const TIMING = Object.freeze({
  freshness: 200,
  calibration: 450,
  neutral: 240,
  renewal: 100,
  interval: 40,
  accessory: 320
});

export function createSensorController({
  manager,
  onState = () => {}
}) {
  const filter = new GestureFilter();

  let orientation = null;
  let motion = null;
  let gravity = null;
  let history = [];
  let calibrationStarted = null;
  let calibrationProgress = 0;
  let sensitivity = 0;
  let neutral = null;
  let neutralSince = null;

  let enabled = false;
  let starting = false;
  let held = false;
  let motionAvailable = false;
  let receivedMotion = false;
  let generation = 0;
  let token = null;
  let timer = null;

  let activeGesture = null;
  let activeSince = 0;
  let lastDispatch = 0;
  let gesture = null;
  let message = "Sensores desactivados";

  const fresh = (sample, now) =>
    Boolean(sample && now - sample.time < TIMING.freshness);
  const screenAngle = () => window.screen?.orientation?.angle ?? window.orientation ?? 0;

  function publish() {
    const now = performance.now();

    const position = fresh(orientation, now)
      ? neutral
        ? screenPose(orientation, neutral, screenAngle())
        : orientation
      : null;

    onState({
      enabled,
      starting,
      held,
      calibrated: Boolean(neutral),
      calibrationProgress,
      calibrating: calibrationStarted !== null,
      orientation: position,
      motion: fresh(motion, now) ? motion : null,
      motionAvailable,
      gesture: GESTURES[gesture] ??
        (gesture === "neutral" ? "Neutro" : "Sin gesto"),
      command: defaults[activeGesture]?.[1] ?? "DETENER",
      message
    });
  }

  function release(reason = "Control liberado") {
    held = false;
    activeGesture = null;
    filter.reset();

    const state = manager.snapshot();

    if (
      token !== null &&
      state.owner === "sensors" &&
      state.generation === token
    ) {
      manager.release(reason);
    }

    token = null;
    message = reason;
    publish();
  }

  function pause(reason) {
    activeGesture = null;

    if (!manager.pause("sensors", token)) {
      release("Autorizacion perdida");
      return false;
    }

    message = reason;
    return true;
  }

  function onOrientation(event) {
    if (!enabled) return;

    if (
      ![event.alpha, event.beta, event.gamma]
        .every(Number.isFinite)
    ) {
      orientation = null;
      history = [];
      neutralSince = null;
      release("Lectura de orientacion invalida");
      return;
    }

    const time = performance.now();

    const sample = {
      pitch: event.beta,
      roll: event.gamma,
      yaw: event.alpha,
      time
    };
    orientation = smoothOrientation(orientation, sample);
    if (!orientation) {
      release("Salto de orientación. Regresa a neutro.");
      history = [];
      neutralSince = null;
      return;
    }
    if (calibrationStarted !== null) history.push(sample);
  }

  function axis(value) {
    return value &&
      [value.x, value.y, value.z].every(Number.isFinite)
      ? { x: value.x, y: value.y, z: value.z }
      : null;
  }

  function onMotion(event) {
    if (!enabled) return;

    const direct = axis(event.acceleration);
    const total = axis(event.accelerationIncludingGravity);

    if (!direct && !total) {
      motion = null;
      return;
    }

    let acceleration = direct;

    if (!acceleration) {
      gravity ??= { ...total };
      acceleration = {};

      for (const key of ["x", "y", "z"]) {
        gravity[key] =
          gravity[key] * .88 + total[key] * .12;

        acceleration[key] =
          total[key] - gravity[key];
      }
    }

    if (Object.values(acceleration).some(value => Math.abs(value) > 80)) {
      motion = null;
      if (held) release("Lectura de aceleración anómala");
      return;
    }
    const {x, y} = screenAxes(acceleration.x, acceleration.y, screenAngle());
    receivedMotion = true;
    motion = {
      x: Math.abs(x),
      y: Math.abs(y),
      z: Math.abs(acceleration.z),
      signedX: x,
      signedY: y,
      rotation: Math.hypot(event.rotationRate?.alpha ?? 0,
        event.rotationRate?.beta ?? 0, event.rotationRate?.gamma ?? 0),
      time: performance.now()
    };
  }

  function tick() {
    if (!enabled) return;

    const now = performance.now();

    if (!fresh(orientation, now)) {
      if (held) release("Se perdio la orientacion");
      if (calibrationStarted !== null && now - calibrationStarted >= TIMING.calibration) {
        calibrationStarted = null;
        calibrationProgress = 0;
        history = [];
        message = "Calibración interrumpida. Faltan lecturas de orientación.";
      }

      neutralSince = null;
      gesture = null;
      publish();
      return;
    }

    const acceleration = fresh(motion, now)
      ? motion
      : null;

    if (calibrationStarted !== null) {
      calibrationProgress = Math.min(100, Math.round(100 * (now - calibrationStarted) / TIMING.calibration));
      if (acceleration && (Math.max(acceleration.x, acceleration.y, acceleration.z) > 3 ||
          acceleration.rotation > 20)) history = [];
      if (calibrationProgress === 100) {
        if (motionAvailable && !receivedMotion) {
          motionAvailable = false;
          window.removeEventListener("devicemotion", onMotion);
        }
        neutral = history.length >= 5 && (!motionAvailable || acceleration) ? calibrate(history) : null;
        calibrationStarted = null;
        history = [];
        message = neutral
          ? motionAvailable ? "Posición neutral calibrada" : "Orientación calibrada · sacudidas no disponibles"
          : "Lecturas inestables. Mantén el teléfono quieto y repite.";
      }
    }

    gesture = neutral
      ? classify(screenPose(orientation, neutral, screenAngle()), acceleration,
        { held: activeGesture, sensitivity })
      : null;

    neutralSince = gesture === "neutral"
      ? neutralSince ?? now
      : null;

    if (!held) {
      publish();
      return;
    }

    if (document.hidden) {
      release("Pagina oculta");
      return;
    }

    if (!manager.heartbeat("sensors", token)) {
      release("Autorizacion caducada");
      return;
    }

    if (motionAvailable && !acceleration) {
      release("Se perdio el acelerometro");
      return;
    }

    if (activeGesture) {
      const accessory = activeGesture.startsWith("shake");

      if (accessory) {
        if (now - activeSince >= TIMING.accessory) {
          pause("Accesorio ejecutado. Regresa a neutro");
        }

        publish();
        return;
      }

      if (gesture !== activeGesture) {
        pause("Regresa a la posicion neutra");
        filter.reset();

      } else if (!manager.isReal() && now - lastDispatch >= TIMING.renewal) {
        const code = defaults[activeGesture]?.[0];

        if (!manager.submit("sensors", token, code)) {
          release("Orden rechazada");
          return;
        }

        lastDispatch = now;
      }

      publish();
      return;
    }

    const detected = filter.update(
      gesture,
      now,
      acceleration?.time,
      gesture === "shakeSide" ? Math.sign(acceleration?.signedX ?? 0) : Math.sign(acceleration?.signedY ?? 0)
    );

    if (detected) {
      const code = defaults[detected]?.[0];

      if (!code || !manager.submit("sensors", token, code)) {
        release("Orden no autorizada");
        return;
      }

      activeGesture = detected;
      activeSince = now;
      lastDispatch = now;
      message = defaults[detected][1];
    }

    publish();
  }

  function request(type) {
    if (!type) return Promise.resolve("unsupported");

    if (typeof type.requestPermission !== "function") {
      return Promise.resolve("granted");
    }

    try {
      return Promise.resolve(type.requestPermission())
        .catch(() => "denied");

    } catch {
      return Promise.resolve("denied");
    }
  }

  async function start() {
    if (enabled || starting) return false;

    if (!window.isSecureContext) {
      message = "Utiliza HTTPS o localhost";
      publish();
      return false;
    }

    const attempt = ++generation;

    starting = true;
    message = "Solicitando permisos";
    publish();

    try {
      const permissions = [
        request(window.DeviceOrientationEvent),
        request(window.DeviceMotionEvent)
      ];

      const [orientationPermission, motionPermission] =
        await Promise.all(permissions);

      if (attempt !== generation) return false;

      if (orientationPermission !== "granted") {
        message = "Orientacion no disponible";
        return false;
      }

      enabled = true;

      motionAvailable = motionPermission === "granted";

      window.addEventListener(
        "deviceorientation", onOrientation
      );

      if (motionAvailable) {
        window.addEventListener("devicemotion", onMotion);
      }

      timer = setInterval(tick, TIMING.interval);

      message = "Manten el telefono quieto y calibra";

      return true;

    } finally {
      if (attempt === generation) {
        starting = false;
        publish();
      }
    }
  }

  function calibrateNeutral() {
    if (!enabled) return false;

    release("Recalibrando");

    calibrationStarted = performance.now();
    calibrationProgress = 0;
    history = [];
    neutral = null;
    neutralSince = null;
    message = "Mantén el teléfono inmóvil.";

    publish();

    return true;
  }

  function hold() {
    const now = performance.now();

    if (
      !enabled ||
      held ||
      !neutral ||
      document.hidden ||
      !fresh(orientation, now) ||
      (motionAvailable && !fresh(motion, now)) ||
      neutralSince === null ||
      now - neutralSince < TIMING.neutral
    ) {
      message = "Regresa a neutral antes de habilitar";
      publish();
      return false;
    }

    const acquired = manager.acquire("sensors");

    if (acquired === null) {
      message = "Control ocupado o modo no autorizado";
      publish();
      return false;
    }

    token = acquired;
    held = true;

    filter.reset();
    filter.update("neutral", now - TIMING.neutral);
    filter.update("neutral", now);

    manager.heartbeat("sensors", token);

    message = "Control habilitado mientras mantengas presionado";
    publish();

    return true;
  }

  function invalidate(reason = "Calibracion invalidada") {
    neutral = null;
    neutralSince = null;
    history = [];
    calibrationStarted = null;
    calibrationProgress = 0;
    orientation = null;
    motion = null;
    gravity = null;
    gesture = null;

    release(reason);
  }

  function close(reason = "Sensores desactivados") {
    generation++;
    starting = false;
    enabled = false;

    clearInterval(timer);
    timer = null;

    window.removeEventListener(
      "deviceorientation", onOrientation
    );

    window.removeEventListener(
      "devicemotion", onMotion
    );

    motionAvailable = false;
    receivedMotion = false;

    invalidate(reason);
  }

  return {
    start,
    calibrate: calibrateNeutral,
    hold,
    release,
    invalidate,
    setSensitivity(value) {
      if (![0, -3, 4].includes(value)) return;
      release("Sensibilidad actualizada. Vuelve a neutro.");
      neutralSince = null;
      sensitivity = value;
    },
    close,
    publish
  };
}
