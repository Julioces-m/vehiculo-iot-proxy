import { CONFIG } from "./config.js";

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
  }

  async connect() {
    if (this.closedByUser || this.socket) return;

    clearTimeout(this.retryTimer);

    const attempt = ++this.connectionAttempt;

    this.authenticated = false;
    this.onStatus("connecting");

    try {
      if (typeof this.getAccessToken !== "function") {
        throw new Error("No se configuró el proveedor del token.");
      }

      const token = await this.getAccessToken();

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
      this.handshakeTimer = setTimeout(() => {
        if (this.socket === ws && !this.authenticated) ws.close();
      }, CONFIG.REQUEST_TIMEOUT_MS + 3000);

      ws.onopen = () => {
        if (attempt !== this.connectionAttempt) return;

        this.onStatus("authenticating");

        ws.send(JSON.stringify({
          tipo_evento: "autenticacion_panel",
          token
        }));
      };

      ws.onmessage = (event) => {
        if (attempt !== this.connectionAttempt) return;

        let payload;

        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (payload?.tipo_evento === "autenticacion_exitosa") {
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
          clearTimeout(this.handshakeTimer);
          this.retry = 0;
          this.onStatus("connected");
        }

        if (!this.authenticated || Number(payload?.vehiculo_id) !== this.vehicleId) return;

        this.onMessage(payload);
      };

      ws.onerror = () => {
        if (attempt === this.connectionAttempt) {
          this.onStatus("error");
        }
      };

      ws.onclose = (event) => {
        if (attempt !== this.connectionAttempt) return;

        const wasAuthenticated = this.authenticated;
        clearTimeout(this.handshakeTimer);
        this.authenticated = false;
        this.socket = null;

        if (this.closedByUser) return;

        // 1008: el backend rechazó la autenticación o autorización.
        // No se reintenta indefinidamente con la misma sesión.
        if (event.code === 1008) {
          this.rejectedToken = token;
          this.onStatus("unauthorized");
          if (wasAuthenticated) this.connect();
          return;
        }

        this.onStatus("disconnected");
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
