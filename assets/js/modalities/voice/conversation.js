import { spokenText, splitWake } from "./wake-word-manager.js?v=control-movil-v1";
import { isVoiceStop } from "./config.js";

export const CONVERSATION = Object.freeze({
  OFF: "DESACTIVADO", LISTEN: "ESCUCHANDO", WAKE: "ACTIVADO", CAPTURE: "CAPTURANDO",
  THINK: "INTERPRETANDO", EXECUTE: "EJECUTANDO", CANCELED: "CANCELADO",
  ERROR: "ERROR", STOP: "DETENER"
});

const MAX_INTERPRETATION_MS = 5000;
const MIN_REAL_CONFIDENCE = 0.65;

export class Conversation {
  constructor({ propose, command, chat, show, recognition, audio, fault,
    canMove = () => true, now = () => performance.now() }) {
    Object.assign(this, { propose, command, chat, show, recognition, audio, fault, canMove, now });
    this.state = CONVERSATION.OFF;
    this.enabled = false;
    this.epoch = 0;
  }

  start(keyword, continuous) {
    if (this.enabled) return false;
    this.enabled = true;
    this.keyword = keyword;
    this.continuous = continuous;
    this.ready();
    return true;
  }

  status(state) {
    this.state = state;
    this.show(state, this.enabled, this.continuous);
  }

  invalidate() {
    this.epoch++;
    this.audio.cancelSegment();
    this.command.disarm();
    return this.epoch;
  }

  end() {
    this.enabled = false;
    this.invalidate();
    this.recognition.stop();
    this.status(CONVERSATION.OFF);
  }

  ready() {
    this.status(this.continuous ? CONVERSATION.LISTEN : CONVERSATION.WAKE);
  }

  finish(message) {
    this.chat("Asistente", message);
    this.ready();
  }

  async manualCapture() {
    if (!this.enabled || this.continuous || this.state !== CONVERSATION.WAKE) return;
    if (this.command.mode === "remote" && !this.canMove()) return this.finish("Arma el control REAL antes de grabar.");
    this.status(CONVERSATION.CAPTURE);
    const ticket = this.epoch;
    const input = await this.audio.segment();
    if (ticket !== this.epoch || !this.enabled) return;
    if (!input?.blob) return this.finish(input?.issue || "No se recibió audio.");
    await this.interpret({ audio: input.blob });
  }

  async interpret(input) {
    const remote = this.command.mode === "remote";
    const ticket = ++this.epoch;
    const started = this.now();
    if (input.text) this.chat("Tú", input.text);
    this.status(CONVERSATION.THINK);
    const outcome = await this.propose({ ...input, remote, keyword: this.keyword });
    if (ticket !== this.epoch || !this.enabled) return false;
    if (outcome?.critical) return this.fault(outcome.message);
    const proposal = outcome?.proposal;
    if (!proposal || proposal !== this.command.proposal) {
      return this.finish(outcome?.message || "No identifiqué una instrucción válida.");
    }
    if (proposal.number === 11) return this.stop();
    if (!input.text) this.chat("Tú", proposal.transcripcion);
    if (this.now() - started > MAX_INTERPRETATION_MS || (remote && !this.canMove())) {
      this.command.disarm();
      return this.finish("La instrucción caducó o el control REAL está desarmado.");
    }
    this.status(CONVERSATION.EXECUTE);
    const ok = await this.command.execute();
    if (ticket !== this.epoch || !this.enabled) return false;
    this.finish(ok
      ? remote ? "Movimiento y detención confirmados." : "Simulación terminada."
      : "Movimiento rechazado o detención sin confirmar.");
    return ok;
  }

  cancel(reason = "Instrucción cancelada.") {
    this.invalidate();
    if (this.enabled) this.finish(reason);
  }

  async stop() {
    if (this.state === CONVERSATION.STOP) return false;
    this.audio.cancelSegment();
    const ticket = ++this.epoch;
    this.status(CONVERSATION.STOP);
    const ok = await this.command.stop();
    if (ticket === this.epoch) {
      if (this.enabled) this.finish(ok ? "Detención confirmada." : "La detención no se confirmó.");
      else this.status(CONVERSATION.OFF);
    }
    return ok;
  }

  async receive(text, { confidence = 0, final = true } = {}) {
    if (!this.enabled || !this.continuous || !final) return;
    const triggered = splitWake(text, this.keyword);
    const words = triggered ?? spokenText(text);
    if (isVoiceStop(words)) {
      this.chat("Tú", words);
      return this.stop();
    }
    if (this.state !== CONVERSATION.LISTEN || triggered === null || !words) return;
    if (this.command.mode === "remote") {
      if (!this.canMove()) return this.finish("Arma el control REAL antes de dar órdenes.");
      if (!Number.isFinite(confidence) || confidence < MIN_REAL_CONFIDENCE) {
        return this.finish("Reconocimiento poco confiable. Repite la instrucción.");
      }
    }
    return this.interpret({ text: words });
  }
}
