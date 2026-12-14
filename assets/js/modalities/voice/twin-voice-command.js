import { CommandController } from "./command-controller.js";
import { STATES } from "./config.js";

export class TwinVoiceCommand extends CommandController {

  constructor({ manager, ...options }) {
    super({
      ...options,
      remoteReady: code => manager.isReal() && manager.permits(code ?? 11)
    });

    this.manager = manager;
    this.twinToken = null;
  }

  releaseTwin(reason) {
    if (!this.manager) return;

    const state = this.manager.snapshot();

    if (
      this.twinToken !== null &&
      state.owner === "voice" &&
      state.generation === this.twinToken
    ) {
      this.manager.release(reason);
    }

    this.twinToken = null;
  }

  invalidate() {
    this.releaseTwin("Orden de voz invalidada");

    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;

    super.invalidate();
    this.finishLocal?.();
    this.finishLocal = null;
  }

  async execute() {
    const accepted = await this.confirm();
    if (accepted && this.mode === "local" && this.active) {
      await new Promise(resolve => { this.finishLocal = resolve; });
    }
    return accepted;
  }

  async confirm() {
    if (
      this.state !== STATES.PROPOSAL ||
      !this.proposal ||
      this.active ||
      this.stopping
    ) {
      return false;
    }

    const proposal = this.proposal;

    if (proposal.number === 11) {
      return this.stop();
    }

    const code = proposal.number;

    if (!Number.isInteger(code) || code < 1 || code > 10) {
      this.disarm("Codigo de voz invalido", true);
      return false;
    }

    const token = this.manager.acquire("voice");

    if (token === null) {
      this.disarm("Modalidad de voz no autorizada", true);
      return false;
    }

    this.twinToken = token;

    if (this.mode === "remote") {
      // El controlador compartido mantiene el enclavamiento entre órdenes.
      this.remoteUncertain = false;
      this.move = async (requested, valid) => {
        if (requested === 11) {
          if (await this.manager.stopReal()) return;
        } else if (valid() &&
            this.manager.submit("voice", token, requested, proposal.duracion_ms) &&
            await this.manager.completion("voice", token)) {
          return;
        }
        throw new Error("Movimiento o detención sin confirmar");
      };
    } else if (!this.manager.submit("voice", token, code)) {
      this.disarm("Movimiento rechazado", true);
      return false;
    }

    this.heartbeatTimer = setInterval(() => {
      if (!this.manager.heartbeat("voice", token)) {
        this.disarm("Autorizacion de voz perdida", true);
      }
    }, 70);

    try {
      const confirmed = await super.confirm();

      if (!confirmed) {
        this.disarm("Confirmacion rechazada", true);
      }

      return confirmed;

    } catch (error) {
      this.disarm(error.message, true);
      return false;
    }
  }

  async stop(manual = true) {
    if (this.mode === "remote") {
      this.move = async () => {
        if (!await this.manager.stopReal()) throw new Error("Detención sin confirmar");
      };
    }
    return super.stop(manual);
  }
}
