import { CONFIG } from "./config.js";
import { safeCloseReason } from "./control-diagnostics.js";

export class VehicleSocket {
  constructor({ vehicleId, getAccessToken, onStatus, onMessage }) {
    this.vehicleId = vehicleId;
    this.getAccessToken = getAccessToken;
    this.onStatus = onStatus;
    this.onMessage = onMessage;

    this.socket = null;
    this.retry = 0;
    this.closedByUser = false;
    this.retryTimer = null;
    this.handshakeTimer = null;
    this.connectionAttempt = 0;
    this.authenticated = false;
    this.rejectedToken = null;
    this.connecting = false;
    this.renewalAttempted = false;
  }

  async connect() {
    if (this.closedByUser || this.socket || this.connecting) return;

    clearTimeout(this.retryTimer);
    this.connecting = true;

    const attempt = ++this.connectionAttempt;

    this.authenticated = false;
    this.onStatus("connecting");

    try {
      if (typeof this.getAccessToken !== "function") {
        throw new Error("No se configuró el proveedor del token.");
      }

      const token = await this.getAccessToken(this.rejectedToken);

      if (this.closedByUser || attempt !== this.connectionAttempt) {
        return;
      }

      if (!token) {
        throw new Error("No se obtuvo un token de acceso.");
      }

      if (token === this.rejectedToken) {
        this.onStatus("unauthorized");
        return;
      }
      const url = new URL(CONFIG.WS_PATH, CONFIG.API_BASE);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      url.searchParams.set("vehiculo_id", String(this.vehicleId));

      const ws = new WebSocket(url.href);
      this.socket = ws;
      const current = () => attempt === this.connectionAttempt && this.socket === ws;
      let failed = false;
      this.handshakeTimer = setTimeout(() => {
        if (current() && !this.authenticated) ws.close(4000, "Tiempo de autenticación agotado");
      }, CONFIG.REQUEST_TIMEOUT_MS + 3000);

      ws.onopen = () => {
        if (!current() || failed) return;

        this.onStatus("authenticating");

        try {
          ws.send(JSON.stringify({ tipo_evento: "autenticacion_panel", token }));
        } catch {
          if (current()) ws.close(4000, "Error al enviar autenticación");
        }
      };

      ws.onmessage = (event) => {
        if (!current() || failed) return;

        let payload;

        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (payload?.tipo_evento === "autenticacion_exitosa") {
          if (this.authenticated) return;
          if (
            payload.rol_conexion !== "panel" ||
            Number(payload.vehiculo_id) !== this.vehicleId
          ) {
            this.onStatus("unauthorized");
            ws.close(1008, "Confirmación de panel incorrecta");
            return;
          }

          this.authenticated = true;
          this.rejectedToken = null;
          this.renewalAttempted = false;
          clearTimeout(this.handshakeTimer);
          this.retry = 0;
          this.onStatus("connected");
        }

        if (!this.authenticated || Number(payload?.vehiculo_id) !== this.vehicleId) return;

        this.onMessage(payload);
      };

      ws.onerror = () => {
        if (current()) {
          failed = true;
          this.authenticated = false;
          this.onStatus("error");
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close(4000, "Error de transporte");
          }
        }
      };

      ws.onclose = (event) => {
        if (!current()) return;

        clearTimeout(this.handshakeTimer);
        this.authenticated = false;
        this.socket = null;

        if (this.closedByUser) return;

        // 1008: el backend rechazó la autenticación o autorización.
        // No se reintenta indefinidamente con la misma sesión.
        const details = { code: event.code, reason: safeCloseReason(event.reason) };
        if (event.code === 1008) {
          this.rejectedToken = token;
          this.onStatus("unauthorized", details);
          if (!this.renewalAttempted) {
            this.renewalAttempted = true;
            this.scheduleReconnect();
          }
          return;
        }

        this.onStatus("disconnected", details);
        this.scheduleReconnect();
      };

    } catch (error) {
      if (attempt !== this.connectionAttempt || this.closedByUser) {
        return;
      }

      if (error.status === 401 || error.status === 403) {
        this.onStatus("unauthorized");
        return;
      }
      this.onStatus("error");
      this.scheduleReconnect();
    } finally {
      if (attempt === this.connectionAttempt) this.connecting = false;
    }
  }

  scheduleReconnect() {
    if (this.closedByUser) return;

    clearTimeout(this.retryTimer);
    clearTimeout(this.handshakeTimer);

    const delay = Math.min(
      CONFIG.RECONNECT_BASE_MS * (2 ** this.retry),
      CONFIG.RECONNECT_MAX_MS
    );

    this.retry = Math.min(this.retry + 1, 8);

    this.retryTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  disconnect() {
    this.closedByUser = true;
    this.connecting = false;
    this.connectionAttempt++;

    clearTimeout(this.retryTimer);

    this.authenticated = false;
    clearTimeout(this.handshakeTimer);

    if (this.socket) {
      const ws = this.socket;
      this.socket = null;

      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close(1000, "Panel desconectado");
      }
    }
  }
}
