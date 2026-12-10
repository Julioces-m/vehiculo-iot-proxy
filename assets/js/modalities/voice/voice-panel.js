import {
  createVoiceController
} from "./voice-controller.js";

export function bindVoicePanel({
  manager,
  getContext,
  isSelected
}) {
  const get = id => document.getElementById(id);

  let controller = null;

  const labels = {
    DESACTIVADO: "Desactivado",
    ESCUCHANDO: "Escuchando: Excavadora",
    ACTIVADO: "Te escucho",
    CAPTURANDO: "Capturando instruccion",
    INTERPRETANDO: "Interpretando con IA",
    ESPERANDO_CONFIRMACION: "Esperando confirmacion",
    CONFIRMADO: "Movimiento confirmado",
    RESPONDIENDO: "Procesando respuesta",
    CANCELADO: "Cancelado",
    ERROR: "Error",
    DETENER: "Deteniendo"
  };

  function render(state) {
    const enabled = state.enabled || state.starting;

    get("voice-toggle").textContent = enabled
      ? "Desactivar asistente"
      : "Iniciar asistente";

    get("voice-toggle").setAttribute(
      "aria-pressed",
      String(enabled)
    );

    get("voice-state").textContent =
      state.starting
        ? "Iniciando microfono"
        : labels[state.state] ?? state.state;

    get("voice-transcript").textContent =
      state.transcript || "Sin instrucciones";

    get("voice-message").textContent =
      state.message;

    get("voice-proposal").textContent =
      state.proposal
        ? state.proposal.codigo +
          " - " +
          state.proposal.duracion_ms + " ms"
        : state.active
          ? "Movimiento virtual activo"
          : "DETENER";

    get("voice-confirm").disabled =
      state.state !== "ESPERANDO_CONFIRMACION" ||
      !state.proposal;

    get("voice-cancel").disabled =
      !state.enabled;

    get("voice-capture").hidden =
      !state.enabled || state.continuous;

    get("voice-capture").disabled =
      state.state !== "ACTIVADO";

    get("voice-provider").disabled = enabled;
  }

  function chat(role, message) {
    const entry = document.createElement("div");

    entry.className = "voice-chat-entry";
    entry.textContent = role + ": " + message;

    const container = get("voice-chat");

    container.append(entry);

    while (container.children.length > 20) {
      container.firstElementChild.remove();
    }

    container.scrollTop = container.scrollHeight;
  }

  function ensureController() {
    if (controller) return controller;

    controller = createVoiceController({
      manager,
      getContext,
      isSelected,
      canvas: get("voice-wave"),

      onState: render,
      onChat: chat,

      onLevel(report) {
        get("voice-level").value =
          Number.isFinite(report.rms)
            ? report.rms
            : 0;
      }
    });

    controller.setProvider(
      get("voice-provider").value
    );

    return controller;
  }

  function close(reason = "Asistente desactivado") {
    controller?.close(reason);

    get("voice-chat").replaceChildren();
    get("voice-transcript").textContent =
      "Sin instrucciones";
    get("voice-level").value = 0;
  }

  get("voice-toggle").addEventListener("click", () => {
    if (!isSelected()) return;

    try {
      void ensureController().start({
        micConsent: get("voice-mic-consent").checked,
        browserConsent: get("voice-browser-consent").checked
      });
    } catch (error) {
      close(error.message);
      get("voice-message").textContent = error.message;
    }
  });

  get("voice-confirm").addEventListener("click", () => {
    if (isSelected()) void controller?.confirm();
  });

  get("voice-cancel").addEventListener("click", () => {
    if (isSelected()) void controller?.cancel();
  });

  get("voice-stop").addEventListener("click", () => {
    if (isSelected()) void controller?.stop();
  });

  get("voice-capture").addEventListener("click", () => {
    if (isSelected()) void controller?.capture();
  });

  get("voice-provider").addEventListener("change", event => {
    controller?.setProvider(event.target.value);
  });

  for (const id of [
    "voice-mic-consent",
    "voice-browser-consent"
  ]) {
    get(id).addEventListener("change", event => {
      if (!event.target.checked) {
        close("Consentimiento retirado");
      }
    });
  }

  window.addEventListener("offline", () => {
    if (isSelected()) close("Conexion perdida");
  });

  return { close };
}
