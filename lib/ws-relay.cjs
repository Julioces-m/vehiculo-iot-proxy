const { createServer } = require("node:http");
const { WebSocket, WebSocketServer } = require("ws");

const MAX_BYTES = 64 * 1024;
const DEFAULT_UPSTREAM = "wss://52.202.106.94";
const VALID_CLOSE_CODES = new Set([1000, 1001, 1002, 1003, 1007, 1008, 1009, 1011, 1012, 1013, 1014]);

function vehicleFromPath(path) {
  const request = new URL(path, "http://relay.invalid");
  if (request.origin !== "http://relay.invalid" || request.pathname !== "/api/ws" || request.hash) return null;
  const query = [...request.searchParams];
  if (query.length === 0) return "1";
  if (query.length !== 1 || query[0][0] !== "vehiculo_id") return null;
  const id = query[0][1];
  if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) return null;
  return id;
}

function upstreamFor(base, vehicleId) {
  const url = new URL(base);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "wss:" && !(loopback && url.protocol === "ws:"))
      || url.username || url.password || url.search || url.hash
      || (url.pathname !== "/" && !/^\/ws\/vehiculos\/[1-9]\d*$/.test(url.pathname))) {
    throw new Error("UPSTREAM_WS_URL debe identificar el servicio WSS configurado");
  }
  url.pathname = "/ws/vehiculos/" + vehicleId;
  return url;
}

function createRelay({ base = process.env.UPSTREAM_WS_URL || DEFAULT_UPSTREAM,
  secret = process.env.WS_BRIDGE_SHARED_SECRET, allowedOrigin = process.env.ALLOWED_ORIGIN } = {}) {
  // Valida la configuración al iniciar. El navegador solo elige el ID.
  upstreamFor(base, "1");
  const origins = allowedOrigin?.split(",").map(origin => origin.trim());
  const server = createServer((_request, response) => response.writeHead(404).end());
  const wss = new WebSocketServer({ server, path: "/api/ws", maxPayload: MAX_BYTES });

  wss.on("connection", (client, request) => {
    const vehicleId = vehicleFromPath(request.url);
    if (!vehicleId || (origins && !origins.includes(request.headers.origin))) {
      client.close(1008, "Solicitud de conexión no autorizada");
      return;
    }
    const upstream = new WebSocket(upstreamFor(base, vehicleId), {
      handshakeTimeout: 10000,
      maxPayload: MAX_BYTES,
      headers: secret ? { "X-WS-Bridge-Secret": secret } : undefined
    });
    let closed = false;
    let queuedBytes = 0;
    const pending = [];

    function closeBoth(code, reason) {
      if (closed) return;
      closed = true;
      pending.length = 0;
      for (const socket of [client, upstream]) {
        if (socket.readyState === WebSocket.OPEN) socket.close(code, reason);
        else if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
      }
    }

    function forward(socket, data, binary) {
      if (socket.readyState !== WebSocket.OPEN) return;
      if (socket.bufferedAmount + data.length > MAX_BYTES) {
        closeBoth(1013, "Cola de mensajes llena");
        return;
      }
      socket.send(data, { binary }, error => {
        if (error) closeBoth(1011, "No fue posible reenviar el mensaje");
      });
    }

    client.on("message", (data, binary) => {
      if (closed) return;
      if (upstream.readyState === WebSocket.OPEN) {
        forward(upstream, data, binary);
      } else if (upstream.readyState === WebSocket.CONNECTING
          && pending.length < 16 && queuedBytes + data.length <= MAX_BYTES) {
        pending.push({ data, binary });
        queuedBytes += data.length;
      } else {
        closeBoth(1013, "Backend no disponible o cola llena");
      }
    });
    upstream.on("open", () => {
      for (const { data, binary } of pending) forward(upstream, data, binary);
      pending.length = 0;
    });
    upstream.on("message", (data, binary) => forward(client, data, binary));
    client.on("close", () => closeBoth(1000, "Cliente desconectado"));
    upstream.on("close", code => {
      const mapped = VALID_CLOSE_CODES.has(code) || (code >= 3000 && code <= 4999) ? code : 1011;
      closeBoth(mapped, mapped === 1008 ? "Acceso rechazado por el backend" : "Backend desconectado");
    });
    client.on("error", () => closeBoth(1011, "Error del cliente"));
    upstream.on("error", () => closeBoth(1011, "Error del backend"));
  });
  return server;
}

module.exports = { createRelay };
