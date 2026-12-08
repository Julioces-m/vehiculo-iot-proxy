import { GESTURES } from "./gesture-engine.js";

const DEFAULTS = Object.freeze({
  activationMs: 250,
  safetyTimeoutMs: 200
});

export class CommandController {
  constructor(options = {}) {
    this.config = { ...DEFAULTS, ...options };

    if (
      !Number.isFinite(this.config.activationMs) ||
      this.config.activationMs < 0 ||
      !Number.isFinite(this.config.safetyTimeoutMs) ||
      this.config.safetyTimeoutMs < 0
    ) {
      throw new RangeError("Los tiempos del controlador deben ser válidos");
    }

    this.activeCommand = null;
    this.pendingCommand = null;
    this.pendingSince = null;

    this.invalidSince = null;
    this.noCommandSince = null;
    this.lastNow = null;

    this.stopLatched = false;
    this.manualStopLatched = false;
  }

  validateTimestamp(now) {
    if (!Number.isFinite(now)) {
      throw new TypeError("update requiere un timestamp numérico en now");
    }

    if (this.lastNow !== null && now < this.lastNow) {
      throw new RangeError("El timestamp no puede retroceder");
    }

    this.lastNow = now;
  }

  update({
    candidateCommand = null,
    trackingValid = true,
    ambiguous = false,
    leftGesture = GESTURES.UNKNOWN,
    rightGesture = GESTURES.UNKNOWN,
    stopPressed = false,
    now
  } = {}) {
    this.validateTimestamp(now);

    if (this.manualStopLatched) {
      return {
        type: "IDLE",
        command: null,
        reason: "MANUAL_STOP_LATCHED"
      };
    }

    // STOP de emergencia: siempre tiene prioridad.
    const emergency =
      stopPressed ||
      leftGesture === GESTURES.FIST ||
      rightGesture === GESTURES.FIST;

    if (emergency) {
      return this.stop(
        stopPressed ? "STOP_BUTTON" : "FIST_GESTURE"
      );
    }

    if (
      candidateCommand !== null &&
      (typeof candidateCommand !== "string" ||
        candidateCommand.trim() === "")
    ) {
      throw new TypeError("candidateCommand debe ser null o texto válido");
    }

    const validTracking =
      trackingValid === true && ambiguous === false;

    if (this.invalidSince !== null && now - this.invalidSince >= this.config.safetyTimeoutMs) {
      return this.stop(this.invalidReason);
    }

    // Pérdida de seguimiento o gesto ambiguo.
    if (!validTracking) {
      this.pendingCommand = null;
      this.pendingSince = null;
      this.noCommandSince = null;

      if (this.invalidSince === null) {
        this.invalidSince = now;
        this.invalidReason = trackingValid ? "AMBIGUOUS_GESTURE" : "TRACKING_LOST";
      }

      const elapsed = now - this.invalidSince;

      if (elapsed >= this.config.safetyTimeoutMs) {
        return this.stop(
          trackingValid ? "AMBIGUOUS_GESTURE" : "TRACKING_LOST"
        );
      }

      return {
        type: this.activeCommand ? "HOLD" : "IDLE",
        command: this.activeCommand,
        reason: "WAITING_FOR_TRACKING",
        elapsedMs: elapsed
      };
    }

    // El seguimiento volvió a ser válido.
    this.invalidSince = null;
    this.stopLatched = false;

    // No existe una orden candidata.
    if (candidateCommand === null) {
      this.pendingCommand = null;
      this.pendingSince = null;

      if (this.activeCommand === null) {
        this.noCommandSince = null;

        return {
          type: "IDLE",
          command: null,
          reason: "NO_COMMAND"
        };
      }

      // Iniciar el temporizador una sola vez.
      if (this.noCommandSince === null) {
        this.noCommandSince = now;
      }

      const elapsed = now - this.noCommandSince;

      if (elapsed >= this.config.safetyTimeoutMs) {
        return this.stop("NO_COMMAND");
      }

      return {
        type: "HOLD",
        command: this.activeCommand,
        reason: "WAITING_FOR_COMMAND",
        elapsedMs: elapsed
      };
    }

    // Hay una orden nueva o se mantiene la orden actual.
    this.noCommandSince = null;

    if (this.activeCommand === candidateCommand) {
      return {
        type: "HOLD",
        command: this.activeCommand,
        reason: "COMMAND_ALREADY_ACTIVE"
      };
    }

    if (this.pendingCommand !== candidateCommand) {
      // Desactivar la orden anterior mientras se valida la nueva.
      this.activeCommand = null;
      this.pendingCommand = candidateCommand;
      this.pendingSince = now;
    }

    const stableFor = now - this.pendingSince;

    if (stableFor < this.config.activationMs) {
      return {
        type: "IDLE",
        command: null,
        reason: "WAITING_FOR_STABILITY",
        elapsedMs: stableFor
      };
    }

    this.activeCommand = candidateCommand;

    return {
      type: "COMMAND",
      command: candidateCommand,
      reason: "STABLE_COMMAND"
    };
  }

  stop(reason = "AUTOMATIC_STOP") {
    const hadActiveCommand = this.activeCommand !== null;

    this.activeCommand = null;
    this.pendingCommand = null;
    this.pendingSince = null;
    this.invalidSince = null;
    this.noCommandSince = null;

    if (this.stopLatched && !hadActiveCommand) {
      return {
        type: "IDLE",
        command: null,
        reason: "STOP_ALREADY_APPLIED"
      };
    }

    this.stopLatched = true;

    return {
      type: "STOP",
      command: "STOP",
      reason
    };
  }

  manualStop(reason = "MANUAL_STOP") {
    if (this.manualStopLatched) {
      return {
        type: "IDLE",
        command: null,
        reason: "MANUAL_STOP_ALREADY_LATCHED"
      };
    }

    this.manualStopLatched = true;

    // Una pulsación manual explícita debe generar un STOP.
    this.stopLatched = false;

    return this.stop(reason);
  }

  cancelUncommittedCommand() {
    this.activeCommand = null;
    this.pendingCommand = null;
    this.pendingSince = null;
  }

  resume() {
    this.activeCommand = null;
    this.pendingCommand = null;
    this.pendingSince = null;
    this.invalidSince = null;
    this.noCommandSince = null;

    this.stopLatched = false;
    this.manualStopLatched = false;

    return {
      type: "IDLE",
      command: null,
      reason: "MANUAL_RESUME"
    };
  }

  reset() {
    this.activeCommand = null;
    this.pendingCommand = null;
    this.pendingSince = null;

    this.invalidSince = null;
    this.noCommandSince = null;
    this.lastNow = null;

    this.stopLatched = false;
    this.manualStopLatched = false;

    return {
      type: "IDLE",
      command: null,
      reason: "RESET"
    };
  }

  getState() {
    return {
      activeCommand: this.activeCommand,
      pendingCommand: this.pendingCommand,
      pendingSince: this.pendingSince,
      invalidSince: this.invalidSince,
      noCommandSince: this.noCommandSince,
      lastNow: this.lastNow,
      stopLatched: this.stopLatched,
      manualStopLatched: this.manualStopLatched
    };
  }
}
