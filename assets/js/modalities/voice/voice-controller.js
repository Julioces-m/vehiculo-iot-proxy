import { AudioManager } from "./audio-manager.js";
import { WakeWordManager } from "./wake-word-manager.js?v=control-movil-v1";
import { Conversation, CONVERSATION } from "./conversation.js?v=control-movil-v1";
import { TwinVoiceCommand } from "./twin-voice-command.js?v=control-movil-v1";
import { interpret } from "./ai-client.js";
import { resolveVoiceInstruction } from "./config.js?v=control-movil-v1";

const AI_URL =
  "https://52.202.106.94/practica-5-3-ai";

export function createVoiceController({
  manager,
  canvas,
  getContext,
  isSelected,
  onState = () => {},
  onChat = () => {},
  onLevel = () => {}
}) {
  let catalog = [];
  let conversation;
  let starting = false;
  let generation = 0;
  let provider = "gemini";
  let message = "Asistente desactivado";
  let transcript = "";
  let commandState = {};

  const settings = {
    device: "",
    silence: 900,
    sensitivity: 1,
    enabled: false,
    rate: 1,
    volume: 1
  };

  function allowed() {
    return isSelected() && !document.hidden;
  }

  const authorizedCatalog = () => catalog.filter(row => manager.permits(row.codigo));

  function publish() {
    onState({
      starting,
      enabled: Boolean(conversation?.enabled),
      continuous: Boolean(conversation?.continuous),
      state: conversation?.state ?? CONVERSATION.OFF,
      proposal: commandState.proposal,
      active: Boolean(commandState.active),
      transcript,
      provider,
      message
    });
  }

  function close(reason = "Asistente desactivado") {
    generation++;
    starting = false;

    conversation?.end();

    audio.close();

    message = reason;
    transcript = "";

    publish();
  }

  const audio = new AudioManager({
    canvas,

    levels: onLevel,

    lifecycle(status) {
      message = status;
      publish();
    },

    failed(reason) {
      close(reason);
    }
  });

  const command = new TwinVoiceCommand({
    manager,

    catalog: authorizedCatalog,

    update(state) {
      commandState = state;
      publish();
    },

    log(kind, text) {
      message = text;
      publish();
    },

    haltCapture: () => audio.cancelSegment()
  });

  const recognition = new WakeWordManager({
    final(text, quality) {
      if (allowed()) {
        transcript = text;
        publish();
        void conversation.receive(text, quality).catch(() => close("Error del asistente de voz."));
      }
    },

    interim(text) {
      if (allowed()) {
        transcript = text;
        publish();
      }
    },

    report(text) {
      message = text;
      publish();
    },

    failed(reason) {
      if (!conversation?.enabled) return;

      conversation.end();

      if (allowed()) {
        conversation.start("Excavadora", false);
        message = manager.isReal() ? reason + " · REAL requiere reconocimiento continuo."
          : reason + " · Captura manual disponible.";
        publish();
      }
    }
  });

  recognition.mayRetry = () =>
    allowed() &&
    conversation.enabled &&
    conversation.state === CONVERSATION.LISTEN &&
    !command.active &&
    !command.proposal;

  async function propose(input) {
    let failure;

    if (!allowed()) {
      return {
        message: "Modalidad no autorizada"
      };
    }

    await command.interpret(async signal => {
      try {
        if (input.remote && (!input.text || !manager.canMoveReal())) {
          throw new Error("Se requiere reconocimiento continuo y armado REAL.");
        }
        return await resolveVoiceInstruction(input, input.remote ? authorizedCatalog() : catalog, async () => {
          const context = getContext();

          if (!context) {
            throw new Error(
              "Selecciona un vehiculo autorizado"
            );
          }

          const token = await context.getToken();

          signal.throwIfAborted();

          if (
            !allowed() ||
            getContext()?.identity !== context.identity
          ) {
            throw new Error(
              "El contexto del vehiculo cambio"
            );
          }

          message = "Interpretando con " + provider;
          publish();

          const result = await interpret({
            ai: AI_URL,
            provider,
            vehicle: context.vehicle,
            company: context.company
          }, token, input, input.remote ? AbortSignal.any([signal, AbortSignal.timeout(4700)]) : signal);

          signal.throwIfAborted();

          if (
            !allowed() ||
            getContext()?.identity !== context.identity
          ) {
            throw new Error(
              "La autorizacion dejo de estar vigente"
            );
          }
          return result;
        });

      } catch (error) {
        failure = {
          message: error.message,
          critical: [401, 403].includes(error.status)
        };

        throw error;
      }
    });

    return failure || {
      proposal: command.proposal
    };
  }

  conversation = new Conversation({
    propose,
    command,
    recognition,
    audio,

    chat(role, text) {
      onChat(role, text);
    },

    show() {
      publish();
    },

    canMove: () => manager.canMoveReal(),
    fault: reason => close(reason)
  });

  async function start({
    micConsent,
    browserConsent
  }) {
    if (starting || conversation.enabled) {
      close();
      return;
    }

    if (!allowed()) return;

    if (!micConsent) {
      message = "Autoriza el uso del microfono";
      publish();
      return;
    }

    if (!getContext()) {
      message = "Selecciona un vehiculo autorizado";
      publish();
      return;
    }

    const attempt = ++generation;

    starting = true;
    message = "Iniciando microfono";
    publish();

    try {
      // Abrir audio durante la accion del usuario.
      const track = await audio.open(settings);

      if (
        attempt !== generation ||
        !allowed() ||
        !track
      ) return;

      const response = await fetch(
        new URL("./catalogo.json", import.meta.url),
        { cache: "no-store" }
      );

      if (!response.ok) {
        throw new Error("Catalogo no disponible");
      }

      const rows = await response.json();

      if (
        attempt !== generation ||
        !allowed()
      ) return;

      if (
        !Array.isArray(rows) ||
        rows.length !== 11 ||
        new Set(rows.map(row => row.codigo)).size !== 11
      ) {
        throw new Error("Catalogo de voz invalido");
      }

      catalog = rows;
      if (!command.setMode(manager.isReal() ? "remote" : "local")) {
        throw new Error("Modalidad de voz no autorizada");
      }

      const mode = await recognition.mode(
        browserConsent
      );

      if (
        attempt !== generation ||
        !allowed()
      ) return;

      conversation.start(
        "Excavadora",
        Boolean(mode)
      );

      if (mode) {
        recognition.start(mode, track);
        message = "Di: Excavadora, avanza";
      } else {
        message = manager.isReal() ? "REAL requiere reconocimiento continuo." : "Captura manual disponible";
      }

    } catch (error) {
      if (attempt === generation) {
        close(error.message);
      }
    } finally {
      if (attempt === generation) {
        starting = false;
        publish();
      }
    }
  }

  return {
    start,
    close,
    publish,

    interrupt(reason) {
      if (starting) close(reason);
      else if (conversation.enabled) {
        conversation.cancel(reason);
        recognition.restart();
      }
    },

    cancel() {
      if (allowed()) {
        return conversation.cancel();
      }
    },

    stop() {
      return conversation.stop();
    },

    capture() {
      if (
        allowed() &&
        conversation.state === CONVERSATION.WAKE
      ) {
        return conversation.manualCapture();
      }
    },

    setProvider(value) {
      if (!["gemini", "groq"].includes(value)) {
        return;
      }

      close("Proveedor actualizado");
      provider = value;
      publish();
    }
  };
}
