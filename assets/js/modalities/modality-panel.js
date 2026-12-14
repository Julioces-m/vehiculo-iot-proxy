import { bindVoicePanel } from "./voice/voice-panel.js?v=control-movil-v1";
// TWIN_VOICE_PANEL_V1

import { bindSensorPanel } from "./sensors/sensor-panel.js";
// TWIN_SENSOR_PANEL_V1

import { getTwinMode } from "../twin-sync.js";

export function bindModalityPanel(manager, {
  getVoiceContext = () => null,
  auxiliaryAvailable = () => getTwinMode() === "DEMO",
  changeModality = () => {},
  log = () => {}
} = {}) {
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
  let visionState;
  let resumeCamera = false;

  const sensorController = bindSensorPanel({
    manager,
    isSelected: () =>
      selected === "sensors" &&
      auxiliaryAvailable()
  });

  const voiceController = bindVoicePanel({
    manager,
    getContext: getVoiceContext,
    isSelected: () =>
      selected === "voice"
  });

  function renderSelection() {
    const demo = getTwinMode() === "DEMO";
    const available = auxiliaryAvailable();

    // TWIN_EXCLUSIVE_PANEL_V2

    panel.hidden = selected !== "vision";

    sensorPanel.hidden =
      selected !== "sensors";

    sensors.disabled = !available && selected !== "sensors";

    voicePanel.hidden =
      selected !== "voice";

    voice.disabled = !available && selected !== "voice";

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

    const auxiliary = selected !== "manual";
    get("auxiliary-stop").hidden = !auxiliary;
    get("auxiliary-feedback").hidden = !auxiliary || demo;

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

    vision.disabled = !available && selected !== "vision";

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
    visionState = state;
    get("vision-hands").textContent = state.hand;
    get("vision-gesture").textContent = state.gesture + " · " + Math.round(state.confidence * 100) + "%";

    get("vision-command").textContent =
      state.command || "DETENER";

    get("vision-calibration").textContent =
      state.calibrated
        ? "Referencia neutral lista"
        : state.calibration || "Pendiente";

    const status = get("vision-state");
    if (status.textContent !== state.status) status.textContent = state.status;
    get("vision-armed").textContent = state.armed ? "Habilitado" : "Deshabilitado";
    get("vision-movement").textContent = state.movement;
    const details = get("vision-diagnostics");
    if (details.textContent !== state.diagnostics) details.textContent = state.diagnostics;
    const feedback = get("vision-feedback");
    if (feedback.textContent !== state.message) feedback.textContent = state.message;

    get("vision-start").disabled =
      state.running || state.starting;

    get("vision-calibrate").disabled =
      !state.running || state.collecting;

    get("vision-arm").disabled =
      !state.running ||
      !state.armable ||
      state.armed;

    get("vision-close").disabled =
      !state.running && !state.starting;
  }

  function selectManual(reason = "Joystick seleccionado") {
    generation++;
    resumeCamera = false;

    selected = "manual";

    controller?.close();
    sensorController.close(reason);
    voiceController.close(reason);

    if (manager.isBusy()) {
      manager.release(reason);
    }

    renderSelection();
  }

  function select(source) {
    if (selected === source) return;
    if (source !== "manual" && (!auxiliaryAvailable() ||
        (getTwinMode() === "DEMO" && get("stop-button").disabled))) return;
    changeModality();
    selectManual("Cambio de modalidad");
    selected = source;
    renderSelection();
  }

  async function startVision() {
    if (
      selected !== "vision" ||
      loading ||
      document.hidden
    ) return;

    loading = true;

    const attempt = generation;

    get("vision-start").disabled = true;
    get("vision-state").textContent =
      "Iniciando cámara";

    try {
      const { createVisionController } = await import(
        "./vision/vision-controller.js?v=control-movil-v1"
      );

      if (
        generation !== attempt ||
        selected !== "vision" ||
        document.hidden
      ) return;

      if (!controller) {
        controller = createVisionController({
          video: get("vision-video"),
          canvas: get("vision-canvas"),
          manager,
          onState: renderVision,
          log
        });
      }

      controller.setConfidence(Number(get("vision-confidence").value));
      controller.setDetection(Number(get("vision-detection").value));
      await controller.start();

    } catch (error) {
      get("vision-state").textContent = "Error de cámara";
      get("vision-feedback").textContent = error.message;

    } finally {
      loading = false;

      if (controller) controller.publish();
      else get("vision-start").disabled = false;
      resumeVisibleCamera();
    }
  }

  manual.addEventListener("click", () => select("manual"));

  vision.addEventListener("click", () => select("vision"));
  sensors.addEventListener("click", () => select("sensors"));
  voice.addEventListener("click", () => select("voice"));

  get("vision-start").addEventListener(
    "click",
    () => void startVision()
  );

  get("vision-calibrate").addEventListener(
    "click",
    () => controller?.calibrate()
  );
  get("vision-confidence").addEventListener("change", event => controller?.setConfidence(Number(event.target.value)));
  get("vision-detection").addEventListener("change", event => {
    void controller?.setDetection(Number(event.target.value));
  });

  get("vision-arm").addEventListener("click", () => {
    if (
      selected === "vision" &&
      auxiliaryAvailable()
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
    () => { resumeCamera = false; controller?.close(); }
  );

  function suspend(reason, resume = false) {
    if (resume && selected === "vision" && (visionState?.running || visionState?.starting || loading)) {
      resumeCamera = true;
    }
    generation++;
    controller?.close();
    sensorController.close(reason);
    voiceController.close(reason);
  }

  function resumeVisibleCamera() {
    if (!resumeCamera || document.hidden || loading || selected !== "vision") return;
    resumeCamera = false;
    void startVision();
  }

  document.addEventListener("modality:interrupt", event => {
    const reason = event.detail?.reason || "Control interrumpido";
    if (selected === "vision" && visionState?.armed) controller?.stop(reason);
    if (selected === "voice") voiceController.interrupt(reason);
  });
  document.addEventListener("twin:mode", () => {
    suspend("Cambio de modo");
    renderSelection();
  });
  document.addEventListener("modality:availability", renderSelection);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend("Pestaña en segundo plano", true);
    else resumeVisibleCamera();
  });
  window.addEventListener("pagehide", () => suspend("Página suspendida", true));
  window.addEventListener("pageshow", resumeVisibleCamera);

  renderSelection();
  return { suspend };
}
