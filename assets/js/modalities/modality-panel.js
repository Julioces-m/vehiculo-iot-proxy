import { bindVoicePanel } from "./voice/voice-panel.js";
// TWIN_VOICE_PANEL_V1

import { bindSensorPanel } from "./sensors/sensor-panel.js";
// TWIN_SENSOR_PANEL_V1

import { getTwinMode } from "../twin-sync.js";

export function bindModalityPanel(manager, { getVoiceContext = () => null } = {}) {
  const get = id => document.getElementById(id);

  const manual = get("modality-manual");
  const vision = get("modality-vision");
  const panel = get("vision-panel");
  const sensors = get("modality-sensors");
  const sensorPanel = get("sensors-panel");
  const voice = get("modality-voice");
  const voicePanel = get("voice-panel");

  let controller = null;
  let loading = false;
  let selected = "manual";
  let generation = 0;

  const sensorController = bindSensorPanel({
    manager,
    isSelected: () =>
      selected === "sensors" &&
      getTwinMode() === "DEMO"
  });

  const voiceController = bindVoicePanel({
    manager,
    getContext: getVoiceContext,
    isSelected: () =>
      selected === "voice" &&
      getTwinMode() === "DEMO"
  });

  function renderSelection() {
    const demo = getTwinMode() === "DEMO";

    // TWIN_EXCLUSIVE_PANEL_V2

    panel.hidden = selected !== "vision" || !demo;

    sensorPanel.hidden =
      selected !== "sensors" || !demo;

    sensors.disabled = !demo;

    voicePanel.hidden =
      selected !== "voice" || !demo;

    voice.disabled = !demo;

    voice.className = selected === "voice"
      ? "btn btn-warning"
      : "btn btn-outline-secondary";

    voice.setAttribute(
      "aria-pressed",
      String(selected === "voice")
    );

    sensors.className = selected === "sensors"
      ? "btn btn-warning"
      : "btn btn-outline-secondary";

    sensors.setAttribute(
      "aria-pressed",
      String(selected === "sensors")
    );

    const auxiliary = selected !== "manual" && demo;

    const controlView =
      document.querySelector('[data-view="control"]');

    controlView?.querySelectorAll(
      ".control-panel, .tool-panel, .demo-panel"
    ).forEach(element => {
      element.hidden = auxiliary;
    });

    for (const id of ["twin-buttons", "twin-reset"]) {
      const element = get(id);
      if (element) element.hidden = auxiliary || !demo;
    }

    document.dispatchEvent(
      new CustomEvent("modality:selection", {
        detail: {
          source: auxiliary ? selected : "manual"
        }
      })
    );

    vision.disabled = !demo;

    manual.className = selected === "manual"
      ? "btn btn-warning"
      : "btn btn-outline-secondary";

    vision.className = selected === "vision"
      ? "btn btn-warning"
      : "btn btn-outline-secondary";

    manual.setAttribute(
      "aria-pressed",
      String(selected === "manual")
    );

    vision.setAttribute(
      "aria-pressed",
      String(selected === "vision")
    );
  }

  function renderVision(state) {
    get("vision-hands").textContent = state.hands;

    get("vision-command").textContent =
      state.command || "DETENER";

    get("vision-calibration").textContent =
      state.calibrated
        ? "Referencia neutral lista"
        : state.calibration || "Pendiente";

    get("vision-state").textContent =
      (state.armed ? "ARMADO - " : "DESARMADO - ") +
      state.message;

    get("vision-diagnostics").textContent =
      Array.isArray(state.diagnostics)
        ? state.diagnostics.join("\n")
        : String(state.diagnostics?.text ?? "");

    get("vision-start").disabled =
      state.running || state.starting;

    get("vision-calibrate").disabled =
      !state.running || state.collecting;

    get("vision-arm").disabled =
      !state.running ||
      !state.calibrated ||
      state.armed;

    get("vision-close").disabled =
      !state.running && !state.starting;
  }

  function selectManual(reason = "Joystick seleccionado") {
    generation++;

    selected = "manual";

    controller?.close(reason);
    sensorController.close(reason);
    voiceController.close(reason);

    if (manager.isBusy()) {
      manager.release(reason);
    }

    renderSelection();
  }

  function selectVoice() {
    if (getTwinMode() !== "DEMO") return;
    if (selected === "voice") return;

    const stop = get("stop-button");

    if (!stop || stop.disabled) return;

    selectManual("Cambio a voz");

    stop.click();

    selected = "voice";

    renderSelection();
  }

  function selectSensors() {
    if (getTwinMode() !== "DEMO") return;
    if (selected === "sensors") return;

    const stop = get("stop-button");

    if (!stop || stop.disabled) return;

    selectManual("Cambio a sensores");

    stop.click();

    selected = "sensors";

    renderSelection();
  }

  function selectVision() {
    if (selected === "vision") return;

    if (selected === "sensors" || selected === "voice") {
      selectManual("Cambio a vision");
    }
    if (getTwinMode() !== "DEMO") return;

    const stop = get("stop-button");

    if (!stop || stop.disabled || manager.isBusy()) return;

    stop.click();

    selected = "vision";

    renderSelection();
  }

  async function startVision() {
    if (
      selected !== "vision" ||
      getTwinMode() !== "DEMO" ||
      loading ||
      document.hidden
    ) return;

    loading = true;

    const attempt = generation;

    get("vision-start").disabled = true;
    get("vision-state").textContent =
      "Cargando modulo de vision";

    try {
      const { createVisionController } = await import(
        "./vision/vision-controller.js"
      );

      if (
        generation !== attempt ||
        selected !== "vision" ||
        getTwinMode() !== "DEMO"
      ) return;

      if (!controller) {
        controller = createVisionController({
          video: get("vision-video"),
          canvas: get("vision-canvas"),
          manager,
          onState: renderVision
        });
      }

      await controller.start();

    } catch (error) {
      get("vision-state").textContent =
        "Error: " + error.message;

    } finally {
      loading = false;

      if (controller) controller.publish();
      else get("vision-start").disabled = false;
    }
  }

  manual.addEventListener("click", () => selectManual());

  vision.addEventListener("click", selectVision);
  sensors.addEventListener("click", selectSensors);
  voice.addEventListener("click", selectVoice);

  get("vision-start").addEventListener(
    "click",
    () => void startVision()
  );

  get("vision-calibrate").addEventListener(
    "click",
    () => controller?.calibrate()
  );

  get("vision-arm").addEventListener("click", () => {
    if (
      selected === "vision" &&
      getTwinMode() === "DEMO"
    ) {
      controller?.arm();
    }
  });

  get("vision-stop").addEventListener(
    "click",
    () => controller?.stop()
  );

  get("vision-close").addEventListener(
    "click",
    () => controller?.close()
  );

  document.addEventListener(
    "modality:interrupt",
    event => {
      selectManual(
        event.detail?.reason || "Control interrumpido"
      );
    }
  );

  document.addEventListener("twin:mode", () => {
    selectManual("Cambio de modo");
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      selectManual("Pestana oculta");
    }
  });

  window.addEventListener("pagehide", () => {
    selectManual("Pagina cerrada");
  });

  renderSelection();

  return {
    close: selectManual
  };
}
