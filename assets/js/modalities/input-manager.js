/**
 * Practica 5.4 - Gestor de entradas multimodales.
 *
 * Una sola modalidad auxiliar puede tener el control.
 * Las modalidades auxiliares funcionan inicialmente en DEMO.
 * No contiene clientes REST, WebSocket ni credenciales.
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

    generation++;
    clearTimer();

    owner = "manual";
    activeCode = null;
    lastInput = null;

    try {
      if (getMode() === "DEMO" &&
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
    if (getMode() !== "DEMO") return null;
    if (!canAcquire(source)) return null;

    if (dispatch(STOP) !== true) return null;

    owner = source;
    generation++;
    activeCode = null;
    lastInput = null;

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

    release("Entrada caducada");
  }

  // TWIN_INPUT_HEARTBEAT_V1

  function heartbeat(source, token) {
    if (
      getMode() !== "DEMO" ||
      owner === "manual" ||
      source !== owner ||
      token !== generation
    ) return false;

    lastInput = now();

    clearTimer();
    timer = setTimeout(expire, timeoutMs);

    return true;
  }

  // TWIN_INPUT_PAUSE_V2

  function pause(source, token) {
    if (
      getMode() !== "DEMO" ||
      owner === "manual" ||
      source !== owner ||
      token !== generation
    ) return false;

    if (activeCode !== null) {
      if (dispatch(STOP) !== true) {
        release("Parada virtual rechazada");
        return false;
      }

      activeCode = null;
      notify();
    }

    return heartbeat(source, token);
  }

  function submit(source, token, code) {
    if (getMode() !== "DEMO") {
      release("Modo no autorizado");
      return false;
    }

    if (owner === "manual") return false;
    if (source !== owner || token !== generation) return false;
    if (!VALID_CODES.has(code)) return false;

    if (code === STOP) {
      release("DETENER solicitado");
      return true;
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

  return {
    acquire,
    heartbeat,
    pause,
    submit,
    release,
    snapshot,
    isBusy: () => owner !== "manual"
  };
}
