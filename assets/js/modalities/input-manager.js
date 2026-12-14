/**
 * Practica 5.4 - Gestor de entradas multimodales.
 *
 * Una sola modalidad auxiliar puede tener el control.
 * El transporte REAL se inyecta desde el controlador de la unidad.
 */

export const MODALITIES = Object.freeze([
  "manual",
  "vision",
  "sensors",
  "voice"
]);

const VALID_CODES = new Set([
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11
]);

const STOP = 11;

export function createInputManager({
  getMode,
  dispatch,
  real,
  canAcquire = () => true,
  onChange = () => {},
  now = () => performance.now(),
  timeoutMs = 200
}) {
  let owner = "manual";
  let generation = 0;
  let activeCode = null;
  let lastInput = null;
  let timer = null;
  let mode;
  let completion;
  let requiresNeutral = false;
  let visionPulse = null;

  function snapshot() {
    return {
      owner,
      activeCode,
      generation,
      lastInput
    };
  }

  function notify() {
    onChange(snapshot());
  }

  function clearTimer() {
    clearTimeout(timer);
    timer = null;
  }

  function release(reason = "Liberacion de modalidad") {
    const previous = owner;
    const wasActive = activeCode !== null;
    const previousMode = mode;

    generation++;
    clearTimer();

    owner = "manual";
    activeCode = null;
    lastInput = null;
    mode = undefined;
    completion = undefined;
    requiresNeutral = false;
    visionPulse = null;

    try {
      if (previousMode === "REAL" && wasActive) {
        real.stop();
      } else if (getMode() === "DEMO" &&
          (previous !== "manual" || wasActive)) {
        dispatch(STOP);
      }
    } finally {
      notify();
    }

    return reason;
  }

  function acquire(source) {
    if (!MODALITIES.includes(source)) return null;
    if (source === "manual") return null;
    if (owner !== "manual") return null;
    const nextMode = getMode();
    if (nextMode !== "DEMO" && !(nextMode === "REAL" && real?.ready())) return null;
    if (!canAcquire(source)) return null;

    if (nextMode === "DEMO" && dispatch(STOP) !== true) return null;

    owner = source;
    mode = nextMode;
    generation++;
    activeCode = null;
    lastInput = null;
    if (mode === "REAL") heartbeat(source, generation);

    notify();

    return generation;
  }

  function expire() {
    timer = null;

    if (lastInput === null) return;

    const remaining = timeoutMs - (now() - lastInput);

    if (remaining > 0) {
      timer = setTimeout(expire, remaining);
      return;
    }

    if (owner === "vision" && mode === "REAL") {
      expireVisionPulse();
      return;
    }
    release("Entrada caducada");
  }

  function expireVisionPulse() {
    if (!visionPulse || requiresNeutral) return;
    requiresNeutral = true;
    real.stop();
    activeCode = null;
    notify();
  }

  // TWIN_INPUT_HEARTBEAT_V1

  function heartbeat(source, token) {
    if (
      owner === "manual" ||
      source !== owner ||
      token !== generation
    ) return false;
    if (getMode() !== mode || (mode === "REAL" && !real.ready())) {
      release("Autorizacion perdida");
      return false;
    }

    const received = now();
    if (source === "vision" && mode === "REAL" && lastInput !== null &&
        received - lastInput >= timeoutMs) expireVisionPulse();
    lastInput = received;

    clearTimer();
    timer = setTimeout(expire, timeoutMs);

    return true;
  }

  // TWIN_INPUT_PAUSE_V2

  function pause(source, token, { neutral = true } = {}) {
    if (!heartbeat(source, token)) return false;

    if (mode === "REAL") {
      requiresNeutral = !neutral && (requiresNeutral || activeCode !== null);
    }
    if (activeCode !== null) {
      if (mode === "REAL") {
        real.stop();
      } else if (dispatch(STOP) !== true) {
        release("Parada virtual rechazada");
        return false;
      }

      activeCode = null;
      completion = undefined;
      notify();
    }

    return true;
  }

  function submit(source, token, code, duration) {
    if (source === "vision" && mode === "REAL" && code !== STOP) {
      return ["started", "held"].includes(submitVision(token, code, undefined, duration));
    }
    if (!VALID_CODES.has(code)) return false;
    if (!heartbeat(source, token)) return false;

    if (code === STOP) {
      release("DETENER solicitado");
      return true;
    }

    if (mode === "REAL") {
      if (!real.permits(code)) {
        release("Orden no autorizada");
        return false;
      }
      if (requiresNeutral) return true;
      if (activeCode === code) return true;
      // Una entrada sostenida consume un pulso. Los cambios directos solo
      // detienen. Se necesita volver a neutro para solicitar otro pulso.
      if (activeCode !== null) {
        requiresNeutral = true;
        real.stop();
      } else {
        completion = real.start(code, duration);
      }
      activeCode = code;
      notify();
      return source !== "voice" || Boolean(completion);
    }

    if (activeCode !== null && activeCode !== code) {
      if (dispatch(STOP) !== true) {
        release("No fue posible detener");
        return false;
      }
    }

    if (dispatch(code) !== true) {
      release("Visor no disponible");
      return false;
    }

    activeCode = code;
    lastInput = now();

    clearTimer();
    timer = setTimeout(expire, timeoutMs);

    notify();

    return true;
  }

  function submitVision(token, code, onProgress, duration) {
    if (mode !== "REAL" || !VALID_CODES.has(code) || code === STOP ||
        !heartbeat("vision", token)) return "unauthorized";
    if (!real.permits(code)) return "forbidden";
    if (requiresNeutral) return "neutral";
    if (activeCode === code) return "held";
    if (activeCode !== null) {
      requiresNeutral = true;
      real.stop();
      return "neutral";
    }
    const pulse = real.start(code, duration, onProgress);
    if (!pulse) {
      // Descartar la activación. La siguiente debe comenzar en neutro.
      requiresNeutral = true;
      return "busy";
    }
    completion = visionPulse = pulse;
    activeCode = code;
    void pulse.then(() => {
      if (visionPulse === pulse) visionPulse = null;
    });
    notify();
    return "started";
  }

  return {
    acquire,
    heartbeat,
    pause,
    submit,
    submitVision,
    visionNeedsNeutral: token => owner === "vision" && generation === token && requiresNeutral,
    release,
    isReal: () => getMode() === "REAL",
    canMoveReal: () => getMode() === "REAL" && Boolean(real?.ready()),
    disarmReal: reason => { if (getMode() === "REAL") real?.disarm?.(reason); },
    permits: code => getMode() === "DEMO" || Boolean(real?.permits(code)),
    completion: (source, token) => source === owner && token === generation ? completion : undefined,
    stopReal: () => real?.emergencyStop() ?? false,
    snapshot,
    isBusy: () => owner !== "manual"
  };
}
