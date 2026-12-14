import { createSensorController } from "./sensor-controller.js";

export function bindSensorPanel({ manager, isSelected }) {
  const get = id => document.getElementById(id);

  const hold = get("sensor-hold");
  let pointerId = null;

  const degrees = value =>
    Number.isFinite(value)
      ? Math.round(value) + "°"
      : "—";

  const clamp = (value, limit) =>
    Math.max(-limit, Math.min(limit, value));

  function render(state) {
    const pose = state.orientation;
    const acceleration = state.motion;

    get("sensor-alpha").textContent =
      degrees(pose?.yaw);

    get("sensor-beta").textContent =
      degrees(pose?.pitch);

    get("sensor-gamma").textContent =
      degrees(pose?.roll);

    get("sensor-acceleration").textContent =
      acceleration
        ? Math.max(
            acceleration.x,
            acceleration.y,
            acceleration.z
          ).toFixed(1) + " m/s²"
        : "—";
    get("sensor-rotation").textContent = Number.isFinite(acceleration?.rotation)
      ? Math.round(acceleration.rotation) + " °/s" : "—";

    get("sensor-command").textContent =
      state.command;

    get("sensor-gesture").textContent =
      state.gesture;

    get("sensor-calibration").textContent =
      state.calibrated
        ? "Referencia neutral lista"
        : state.calibrating ? state.calibrationProgress + "%" : "Pendiente";

    get("sensor-state").textContent =
      state.message;

    const pitch = clamp(pose?.pitch ?? 0, 45);
    const roll = clamp(pose?.roll ?? 0, 45);
    const yaw = clamp(pose?.yaw ?? 0, 45);

    get("sensor-phone").style.transform =
      `perspective(500px) rotateX(${pitch}deg) ` +
      `rotateY(${yaw}deg) rotateZ(${roll}deg)`;

    get("sensor-dot").style.transform =
      `translate(${clamp(roll,28)}px,` +
      `${clamp(pitch,28)}px)`;

    get("sensor-start").disabled =
      state.enabled || state.starting;

    get("sensor-calibrate").disabled =
      !state.enabled || !pose || state.calibrating;

    get("sensor-close").disabled =
      !state.enabled && !state.starting;

    hold.disabled =
      !state.enabled ||
      !state.calibrated ||
      !pose ||
      (state.motionAvailable && !acceleration);

    hold.setAttribute(
      "aria-pressed",
      String(state.held)
    );

    hold.textContent = state.held
      ? "CONTROL HABILITADO - SUELTA PARA DETENER"
      : "MANTENER PRESIONADO";
  }

  const controller = createSensorController({
    manager,
    onState: render
  });

  function release(reason = "Control liberado") {
    const id = pointerId;
    pointerId = null;

    controller.release(reason);

    if (id !== null && hold.hasPointerCapture(id)) {
      hold.releasePointerCapture(id);
    }
  }

  get("sensor-start").addEventListener(
    "click", () => {
      if (isSelected()) {
        void controller.start();
      }
    }
  );

  get("sensor-calibrate").addEventListener(
    "click", () => {
      if (isSelected()) controller.calibrate();
    }
  );
  get("sensor-sensitivity").addEventListener("change", event =>
    controller.setSensitivity(Number(event.target.value)));

  hold.addEventListener("pointerdown", event => {
    if (
      !isSelected() ||
      !event.isPrimary ||
      event.button !== 0 ||
      pointerId !== null
    ) return;

    if (!controller.hold()) return;

    event.preventDefault();

    try {
      hold.setPointerCapture(event.pointerId);
      pointerId = event.pointerId;
    } catch {
      release("No se obtuvo captura del puntero");
    }
  });

  for (const type of [
    "pointerup",
    "pointercancel",
    "lostpointercapture"
  ]) {
    hold.addEventListener(type, event => {
      if (pointerId === event.pointerId) {
        release();
      }
    });
  }

  hold.addEventListener("keydown", event => {
    if (
      !isSelected() ||
      ![" ", "Enter"].includes(event.key)
    ) return;

    event.preventDefault();

    if (!event.repeat) controller.hold();
  });

  hold.addEventListener("keyup", event => {
    if ([" ", "Enter"].includes(event.key)) {
      event.preventDefault();
      release();
    }
  });

  hold.addEventListener("blur", () => release());

  get("sensor-stop").addEventListener(
    "click", () => release("DETENER manual")
  );

  get("sensor-close").addEventListener(
    "click", () => close("Sensores desactivados")
  );

  window.addEventListener("offline", () => {
    if (isSelected()) release("Red desconectada");
  });

  function rotated() {
    if (!isSelected()) return;
    release("Cambio de orientación");
    controller.invalidate("Calibra nuevamente el teléfono");
  }
  if (screen.orientation?.addEventListener) screen.orientation.addEventListener("change", rotated);
  else window.addEventListener("orientationchange", rotated);

  function close(reason = "Modalidad cerrada") {
    release(reason);
    controller.close(reason);
  }

  controller.publish();

  return { close };
}
