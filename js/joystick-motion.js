const STOP = 11;

function ackTime(result) {
  let value = result?.timestamp;
  if (typeof value !== "string") return NaN;
  if (!/(Z|[+-]\d{2}:\d{2})$/i.test(value)) value += "Z";
  return Date.parse(value);
}

function precedesStop(previous, stop) {
  return previous.rejected || previous.interrupted
    || (previous.confirmed && ackTime(previous) < ackTime(stop));
}

export function createJoystickMotion({ send, permits, changed, remember, initiallyLatched = false }) {
  let active = false;
  let desired;
  let movement;
  let pendingMove;
  let stopping;
  let latched = initiallyLatched;
  let status = latched ? "Detención incierta. Confirma DETENER para rearmar." : "En neutral.";

  const snapshot = () => ({ active, latched, stopping: Boolean(stopping), moving: Boolean(movement) });
  function update(message) {
    status = message;
    changed(snapshot(), status);
  }

  function finishInput() {
    active = false;
    desired = undefined;
  }

  function askStop(previous = pendingMove ?? movement) {
    if (stopping) return stopping.promise;
    const needsOrdering = previous && !previous.result;
    const operation = { result: null };
    stopping = operation;
    remember(true);
    update("DETENER solicitado. Esperando confirmación.");
    operation.promise = execute(STOP).then(async result => {
      const ordered = result.confirmed && (!needsOrdering || precedesStop(await previous.promise, result));
      stopping = null;
      movement = null;
      latched = !ordered;
      remember(latched);
      if (latched) {
        finishInput();
        update("Detención incierta. Confirma DETENER para rearmar.");
        return;
      }
      update("Detención confirmada.");
      advance();
    });
    return operation.promise;
  }

  async function execute(code) {
    try {
      return await send(code) ?? {};
    } catch {
      return {};
    }
  }

  function advance() {
    if (!active || latched || stopping || pendingMove || !desired || !permits(desired) || !permits(STOP)) return;
    if (movement?.code === desired) return;
    const command = { code: desired, result: null };
    movement = pendingMove = command;
    remember(true);
    update("Movimiento solicitado. Esperando confirmación.");
    command.promise = execute(command.code).then(result => {
      command.result = result;
      pendingMove = null;
      if (stopping || movement !== command) return result;

      if (!result.confirmed) {
        finishInput();
        if (result.rejected) {
          movement = null;
          remember(false);
          update("Movimiento rechazado. Inicia una interacción nueva.");
        } else {
          askStop(command);
        }
      } else {
        update("Movimiento confirmado. Suelta para detener.");
      }
      return result;
    });
  }

  return {
    snapshot,
    status: () => status,
    begin() {
      if (active || latched || stopping || !permits(STOP)) return false;
      active = true;
      update("Mueve el joystick para dirigir.");
      return true;
    },
    aim(code) {
      if (!active) return;
      desired = permits(code) ? code : undefined;
      if (movement && movement.code !== desired) askStop();
      else advance();
    },
    interrupt() {
      const wasActive = active;
      finishInput();
      if (movement && !stopping) askStop();
      else if (wasActive && !stopping && !latched) update("En neutral.");
    },
    emergencyStop(previous) {
      finishInput();
      return askStop(previous ?? pendingMove ?? movement);
    }
  };
}
