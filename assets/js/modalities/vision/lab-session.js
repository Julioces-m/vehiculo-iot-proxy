import { CommandController } from "./command-controller.js";
import { CONFIG } from "./config.js";
import { GESTURES, isNeutralPose } from "./gesture-engine.js";
import { HAND_NAMES } from "./hand-observation.js";
import { mapGesturesToCommand } from "./gesture-command-mapper.js";

export const MODES = Object.freeze({
  DESARMADO: "DESARMADO",
  LOCAL: "LOCAL",
  ARMADO: "ARMADO",
  ENVIANDO: "ENVIANDO",
  ERROR: "ERROR"
});

export class LabSession {
  mode = MODES.DESARMADO;
  controlMode = "LOCAL";
  controller = new CommandController(CONFIG.safety);
  lastFrame = null;
  lastNeutral = false;
  stopped = false;
  sourceSide = null;
  lastDecision = null;
  lastStop = null;
  #invalidDetail = null;
  report;

  #dispatchToken = null;

  constructor(report = () => {}, transport = null) {
    this.report = report;
    this.transport = transport;
  }

  get armed() {
    return this.mode === MODES.ARMADO || this.mode === MODES.ENVIANDO;
  }

  get canArmRemote() {
    return this.transport?.canArm === true;
  }

  selectControlMode(mode) {
    if (!["LOCAL", "REMOTO"].includes(mode) ||
        (mode === "REMOTO" && !this.canArmRemote)) return false;
    if (mode === this.controlMode) return true;
    this.stop("Cambio de modo de control");
    this.controlMode = mode;
    this.report({ type: "MODE" });
    return true;
  }

  transportFault(reason, options) {
    if (this.controlMode === "REMOTO" && this.armed) this.stop(reason, options);
  }

  open() {
    this.lastFrame = null;
    this.lastNeutral = false;
    this.lastDecision = null;
    this.lastStop = null;
    this.mode = MODES.LOCAL;
    this.report({ type: "MODE" });
  }

  close() {
    this.stop("Cámara cerrada");
    this.mode = MODES.DESARMADO;
    this.report({ type: "MODE" });
  }

  fail(message) {
    this.stop("Fallo de cámara o inferencia");
    this.mode = MODES.ERROR;
    this.report({ type: "ERROR", message });
  }

  arm(now, reference) {
    if (this.mode !== MODES.LOCAL || !reference || !this.lastNeutral ||
        (this.controlMode === "REMOTO" && !this.canArmRemote) ||
        this.lastFrame === null || now - this.lastFrame >= CONFIG.safety.safetyTimeoutMs) return false;
    this.controller.reset();
    this.#invalidDetail = null;
    this.stopped = false;
    this.mode = MODES.ARMADO;
    this.report({ type: "MODE" });
    return true;
  }

  stop(reason = "Botón STOP", options, detail = null) {
    const duplicate = this.stopped;
    const stopRemote = this.armed && this.controlMode === "REMOTO";
    this.#dispatchToken = null;
    this.controller.manualStop();
    this.lastNeutral = false;
    this.sourceSide = null;
    this.stopped = true;
    if (this.armed) this.mode = MODES.LOCAL;
    if (!duplicate) {
      this.lastStop = { reason, detail };
      this.report({ type: "STOP", command: "DETENER", reason });
    }
    if (stopRemote) this.transport.stop(options);
  }

  checkFrameTimeout(now) {
    if (this.lastFrame === null || now - this.lastFrame < CONFIG.safety.safetyTimeoutMs) return;
    this.lastNeutral = false;
    if (this.armed) this.stop("Sin fotogramas de cámara", undefined,
      Math.round(now - this.lastFrame) + " ms desde el último fotograma procesado");
  }

  frame(states, ambiguous, now, trackingIssues = []) {
    const mapped = mapGesturesToCommand(states);
    const reasons = [...trackingIssues, ...mapped.ambiguityReasons];
    if (ambiguous && !trackingIssues.length) reasons.unshift("Detección ambigua por el seguimiento");
    const sourceLost = this.sourceSide && !states[this.sourceSide] ? this.sourceSide : null;
    const decision = {
      candidates: mapped.candidates,
      command: sourceLost || ambiguous ? null : mapped.candidateCommand,
      ambiguity: reasons,
      tracking: sourceLost ? "Se perdió la mano activa " + HAND_NAMES[sourceLost]
        : mapped.trackingValid ? "Mano identificada" : "Sin manos identificadas",
      frameGapMs: this.lastFrame === null ? null : now - this.lastFrame,
      stabilityMs: 0,
      invalidMs: 0,
      result: "Sin evaluación de mando"
    };
    this.lastDecision = decision;
    const leftFist = mapped.leftGesture === GESTURES.FIST;
    const rightFist = mapped.rightGesture === GESTURES.FIST;
    if (!ambiguous && leftFist && rightFist) {
      decision.command = "DETENER";
      decision.result = "STOP inmediato por ambos puños";
      this.stop("Ambos puños");
      return;
    }
    if (CONFIG.safety.preventiveSingleFist && (leftFist || rightFist)) {
      const side = leftFist ? "izquierda" : "derecha";
      decision.command = "DETENER";
      decision.result = "STOP inmediato por puño";
      this.stop("Puño preventivo", undefined, "Puño en mano " + side);
      return;
    }

    this.checkFrameTimeout(now);
    this.lastFrame = now;
    this.lastNeutral = !ambiguous && mapped.trackingValid && Object.values(states).every(isNeutralPose);
    if (!this.armed) return;

    const before = this.controller.getState();
    const trackingValid = mapped.trackingValid && !sourceLost;
    if (before.invalidSince === null && (!trackingValid || reasons.length)) {
      this.#invalidDetail = [...(!trackingValid ? [decision.tracking] : []), ...reasons].join(" · ");
    }
    const event = this.controller.update({
      candidateCommand: mapped.candidateCommand,
      trackingValid,
      ambiguous: ambiguous || mapped.ambiguous,
      now
    });
    decision.result = event.reason;
    if (event.reason === "WAITING_FOR_STABILITY") decision.stabilityMs = event.elapsedMs;
    if (event.type === "COMMAND" || event.reason === "COMMAND_ALREADY_ACTIVE") {
      decision.stabilityMs = CONFIG.safety.activationMs;
    }
    if (event.reason === "WAITING_FOR_TRACKING") decision.invalidMs = event.elapsedMs;

    if (event.type === "STOP") {
      const labels = {
        TRACKING_LOST: "Pérdida de seguimiento",
        AMBIGUOUS_GESTURE: "Gesto ambiguo",
        NO_COMMAND: "Sin gesto de mando"
      };
      if (before.invalidSince !== null) decision.invalidMs = now - before.invalidSince;
      this.stop(labels[event.reason] ?? event.reason, undefined,
        event.reason === "NO_COMMAND" ? "Se mantuvo la pose sin orden tras un mando activo" : this.#invalidDetail);
      return;
    }

    const { activeCommand, pendingCommand, invalidSince } = this.controller.getState();
    if (invalidSince === null) this.sourceSide = activeCommand || pendingCommand
      ? mapped.sourceSide ?? this.sourceSide
      : null;

    if (this.controlMode === "LOCAL" && this.#dispatchToken &&
        (event.type !== "HOLD" || event.reason !== "COMMAND_ALREADY_ACTIVE")) {
      this.#dispatchToken = null;
      this.mode = MODES.ARMADO;
      if (event.type !== "COMMAND" && activeCommand) this.controller.cancelUncommittedCommand();
    }
    if (event.type === "COMMAND") {
      if (this.#dispatchToken) {
        this.stop("La orden anterior sigue pendiente");
        return;
      }
      const token = Symbol();
      this.#dispatchToken = token;
      this.mode = MODES.ENVIANDO;
      this.report({ type: "MODE", command: event.command });
      if (this.controlMode === "REMOTO") {
        this.transport.dispatch(event.command).then(() => {
          if (this.#dispatchToken !== token) return;
          this.#dispatchToken = null;
          this.mode = MODES.ARMADO;
          this.report({ type: "HTTP_ACCEPTED", command: event.command });
        }).catch(() => {
          if (this.#dispatchToken === token) this.stop("Fallo de envío REST");
        });
        return;
      }
      queueMicrotask(() => {
        if (this.#dispatchToken !== token) return;
        this.#dispatchToken = null;
        this.mode = MODES.ARMADO;
        this.report({ type: "SIMULATED", command: event.command });
      });
    } else {
      if (!this.#dispatchToken || this.controlMode === "LOCAL") this.report(event);
    }
  }
}

