import assert from "node:assert/strict";
import test from "node:test";
import { checkedVehicles, hasPermission, preferredVehicle, rememberMovement, rememberVehicle } from "../assets/js/state.js";
globalThis.window = { location: { hostname: "localhost" } };
const { VehicleSocket } = await import("../assets/js/websocket.js");

test("La selección guardada se filtra por identidad y vehículos activos autorizados", () => {
  const values = new Map();
  globalThis.sessionStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  };
  const user = { id_usuario: 34 };
  const other = { id_usuario: 35 };
  const vehicles = checkedVehicles([
    { id_vehiculo: 11, activo: 1 },
    { id_vehiculo: 12, activo: 1 },
    { id_vehiculo: 12, activo: 1 },
    { id_vehiculo: 13, activo: 0 }
  ]);
  rememberVehicle(user, 12);
  assert.equal(preferredVehicle(user, vehicles), 12);
  assert.equal(preferredVehicle(other, vehicles), null);
  assert.equal(preferredVehicle(user, [vehicles[0]]), 11);
  rememberVehicle(user, null);
  assert.equal(preferredVehicle(user, vehicles), null);
});

test("Los permisos empresariales se evalúan solo en la empresa de la unidad", () => {
  const user = {
    permisos_globales: ["vehiculos.ver"],
    permisos_por_empresa: { 8: ["vehiculos.controlar"] }
  };
  assert.equal(hasPermission(user, "vehiculos.ver", 19), true);
  assert.equal(hasPermission(user, "vehiculos.controlar", 8), true);
  assert.equal(hasPermission(user, "vehiculos.controlar", 19), false);
});

test("El historial descarta órdenes no confirmadas, demos y duplicados y conserva diez", () => {
  const seen = new Set();
  const event = {
    tipo_evento: "movimiento_individual", estado: "ejecutado", id_orden: "orden", comando: "DETENER"
  };
  let rows = rememberMovement([], { ...event, estado: "solicitado" }, seen);
  rows = rememberMovement(rows, { ...event, tipo_evento: "demo_movimiento" }, seen);
  assert.equal(rows.length, 0);
  for (let i = 0; i < 15; i++) {
    rows = rememberMovement(rows, { ...event, id_orden: String(i), timestamp: new Date(i * 1000).toISOString() }, seen);
  }
  assert.equal(rows.length, 10);
  assert.equal(rows[0].id_orden, "14");
  assert.equal(rows[9].id_orden, "5");
  assert.equal(rememberMovement(rows, { ...event, id_orden: "1" }, seen), rows);
});

test("Invalidar una conexión pendiente impide abrir el socket del vehículo anterior", async () => {
  let createCount = 0;
  const OriginalSocket = globalThis.WebSocket;
  globalThis.WebSocket = class { constructor() { createCount++; } };
  try {
    let provideToken;
    const socket = new VehicleSocket({
      vehicleId: 1, getAccessToken: () => new Promise(resolve => { provideToken = resolve; }),
      onStatus() {}, onMessage() {}
    });
    const pending = socket.connect();
    socket.disconnect();
    provideToken("token-del-entorno-de-prueba");
    await pending;
    assert.equal(createCount, 0);
  } finally {
    globalThis.WebSocket = OriginalSocket;
  }
});

test("DETENER invalida el reenvío de un movimiento que esperaba renovar la sesión", async t => {
  const { api } = await import("../assets/js/api.js");
  const calls = [];
  const tokens = { access_token: "acceso-local", refresh_token: "renovacion-local", expires_in: 10 };
  const json = (data, status = 200) => Response.json(data, { status });
  let startRefresh;
  const refreshStarted = new Promise(resolve => { startRefresh = resolve; });
  let finishRefresh;
  const refreshResponse = new Promise(resolve => { finishRefresh = resolve; });
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });

  globalThis.fetch = async (url, options) => {
    const path = new URL(url).pathname;
    if (path.endsWith("/login")) return json(tokens);
    if (path.endsWith("/refresh")) {
      startRefresh();
      return refreshResponse;
    }
    const code = JSON.parse(options.body).comando;
    calls.push(code);
    return code === 11 ? json({ status: "ok" }) : json({ detail: "Token de prueba caducado" }, 401);
  };

  let armed = true;
  await api.login("operador@example.test", "local");
  const movement = api.move(1, 1, null, { canSend: () => armed });
  await refreshStarted;
  armed = false;
  await api.move(1, 11, null, { keepalive: true });
  finishRefresh(json({ ...tokens, access_token: "acceso-local-renovado" }));
  await assert.rejects(movement, error => error.detail?.estado === "envio_cancelado");
  assert.deepEqual(calls, [1, 11]);
});

test("WebSocket comparte la obtención del token y descarta eventos de conexiones anteriores", async t => {
  const { VehicleSocket } = await import("../assets/js/websocket.js");
  const original = globalThis.WebSocket;
  const opened = [];
  const calls = [];
  const received = [];
  let grant;
  globalThis.WebSocket = class {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = 0;
    constructor() { opened.push(this); }
    send() {}
    close() { this.readyState = 3; }
  };
  const panel = new VehicleSocket({
    vehicleId: 1,
    getAccessToken(rejected) {
      calls.push(rejected);
      return calls.length === 1 ? new Promise(resolve => { grant = resolve; }) : "renovado";
    },
    onStatus() {}, onMessage: message => received.push(message.tipo_evento)
  });
  t.after(() => { panel.disconnect(); globalThis.WebSocket = original; });
  const pending = panel.connect();
  await panel.connect();
  assert.equal(calls.length, 1);
  grant("primero");
  await pending;
  const [old] = opened;
  const message = (ws, tipo_evento) => ws.onmessage({
    data: JSON.stringify({tipo_evento, rol_conexion: "panel", vehiculo_id: 1})
  });
  message(old, "autenticacion_exitosa");
  old.onclose({ code: 1008, reason: "Token expired" });
  message(old, "autenticacion_exitosa");
  message(old, "dispositivo_conectado");
  await panel.connect();
  const next = opened[1];
  assert.deepEqual(calls, [null, "primero"]);
  message(next, "dispositivo_conectado");
  message(next, "autenticacion_exitosa");
  message(old, "dispositivo_desconectado");
  message(next, "dispositivo_conectado");
  assert.deepEqual(received, ["autenticacion_exitosa", "autenticacion_exitosa", "dispositivo_conectado"]);
});
