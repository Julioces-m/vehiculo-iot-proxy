import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { WebSocket, WebSocketServer } from "ws";
import relay from "../lib/ws-relay.cjs";

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return "ws://127.0.0.1:" + server.address().port;
}

test("El puente encamina dos unidades, rechaza parámetros y conserva 1008", { timeout: 10000 }, async t => {
  const upstream = createServer();
  const backend = new WebSocketServer({ server: upstream });
  const touched = [];
  backend.on("connection", (socket, req) => {
    assert.equal(req.headers["x-ws-bridge-secret"], "credencial-de-prueba-local");
    touched.push(req.url);
    const id = Number(req.url.split("/").at(-1));
    socket.on("message", data => {
      const frame = JSON.parse(data.toString());
      if (frame.reject) socket.close(1008, "Prueba local");
      else socket.send(JSON.stringify({ vehiculo_id: id, tipo_evento: frame.tipo_evento }));
    });
  });
  const base = await listen(upstream);
  const proxy = relay.createRelay({
    base: base + "/ws/vehiculos/1", secret: "credencial-de-prueba-local",
    allowedOrigin: "https://panel.example.test"
  });
  const panel = await listen(proxy);
  const sockets = [];
  t.after(async () => {
    for (const socket of [...sockets, ...backend.clients]) socket.terminate();
    await Promise.all([new Promise(resolve => proxy.close(resolve)), new Promise(resolve => upstream.close(resolve))]);
  });

  async function connect(query, origin = "https://panel.example.test") {
    const socket = new WebSocket(panel + "/api/ws" + query, { origin });
    sockets.push(socket);
    await once(socket, "open");
    return socket;
  }

  const first = await connect("?vehiculo_id=1");
  const second = await connect("?vehiculo_id=2");
  const frames = [once(first, "message"), once(second, "message")];
  first.send(JSON.stringify({ tipo_evento: "autenticacion_panel" }));
  second.send(JSON.stringify({ tipo_evento: "autenticacion_panel" }));
  assert.deepEqual(await Promise.all(frames.map(async promise => JSON.parse((await promise)[0]))), [
    { vehiculo_id: 1, tipo_evento: "autenticacion_panel" },
    { vehiculo_id: 2, tipo_evento: "autenticacion_panel" }
  ]);
  const closed = once(second, "close");
  second.send(JSON.stringify({ reject: true }));
  assert.equal((await closed)[0], 1008);
  assert.equal(first.readyState, WebSocket.OPEN);

  for (const query of ["?vehiculo_id=0", "?vehiculo_id=1&vehiculo_id=2", "?vehiculo_id=2&url=ws://another.invalid"]) {
    const invalid = await connect(query);
    assert.equal((await once(invalid, "close"))[0], 1008);
  }
  const foreign = await connect("?vehiculo_id=2", "https://other.example.test");
  assert.equal((await once(foreign, "close"))[0], 1008);
  assert.deepEqual(touched.sort(), ["/ws/vehiculos/1", "/ws/vehiculos/2"]);
});
