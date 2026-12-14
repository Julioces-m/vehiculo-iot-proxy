import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import WebSocket from "ws";

const root = fileURLToPath(new URL("../", import.meta.url));
const browserBinary = [
  process.env.IOT_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/chromium", "/usr/bin/google-chrome"
].find(path => path && existsSync(path));

function installFixtures() {
  const list = [
    { id_vehiculo: 1, id_empresa: 8, nombre: "Unidad de prueba A", activo: 1 },
    { id_vehiculo: 2, id_empresa: 8, nombre: "Unidad de prueba B", activo: 1 }
  ];
  const companyPermissions = ["vehiculos.ver", "vehiculos.controlar", "vehiculos.monitorear", "demos.ver", "demos.ejecutar"];
  const original = new URLSearchParams(location.search).has("original");
  if (original) list[0].id_empresa = null;
  const user = {
    id_usuario: 42, nombre: "Operadora", apellidos: "de prueba", roles: ["USUARIO"],
    permisos_globales: original ? companyPermissions : [], permisos_por_empresa: { 8: companyPermissions }
  };
  const commands = {
    1: [{ codigo: 1, nombre: "AVANZAR", activo: 1 }, { codigo: 4, nombre: "DERECHA", activo: 1 },
      { codigo: 11, nombre: "DETENER", activo: 1 }],
    2: [{ codigo: 2, nombre: "RETROCEDER", activo: 1 }]
  };
  if (original) {
    commands[1] = [
      "AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA", "SUBIR_BRAZO",
      "BAJAR_BRAZO", "ABRIR_PALA", "CERRAR_PALA", "LUZ", "SONIDO", "DETENER"
    ].map((nombre, index) => ({ codigo: index + 1, nombre, activo: 1 }));
  }
  const tokens = { access_token: "token-local", refresh_token: "refresh-local", expires_in: 300 };
  const mock = window.mock = {
    calls: [], sockets: [], status: {}, admin: false, withoutAck: false,
    deny: [], held: {}, aborted: [], failures: [], deviceConnected: true,
    historyScoped: false,
    emit(data) {
      for (const socket of this.sockets) {
        if (socket.readyState === 1) socket.onmessage?.({ data: JSON.stringify(data) });
      }
    }
  };
  window.fetch = async (url, options = {}) => {
    const path = new URL(url).pathname;
    const method = options.method ?? "GET";
    const body = options.body ? JSON.parse(options.body) : undefined;
    mock.calls.push({ path, method, body, headers: options.headers });
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (mock.failures.includes(path)) throw new TypeError("Fallo local simulado");
    if (mock.status[path]) return json({ detail: "Servicio simulado no disponible" }, mock.status[path]);
    if (path === "/health") return json({ status: "ok", database: "conectado",
      historial_ack: mock.historyScoped ? "proceso" : undefined });
    if (path === "/api/v1/auth/login" || path === "/api/v1/auth/refresh") return json(tokens);
    if (path === "/api/v1/auth/me") return json(mock.admin ? { ...user, roles: ["ADMIN_EMPRESA"] } : user);
    if (path === "/api/v1/auth/logout") return json({ mensaje: "Sesión cerrada" });
    if (path === "/api/v1/vehiculos") return json(list.filter(row => !mock.deny.includes(row.id_vehiculo)));
    if (path === "/api/v1/admin/empresas") return json([{ id_empresa: 8, nombre: "Empresa de prueba" }]);
    if (path === "/api/v1/admin/dashboard") return json({ usuarios: 1, clientes: 0, unidades: 2, asignaciones: 0 });
    if (path === "/api/v1/admin/unidades" || path === "/api/v1/admin/asignaciones") return json([]);
    if (path.startsWith("/api/v1/historial/vehiculos/") && mock.historyScoped) {
      const id = Number(path.split("/").at(-1));
      return new Response(JSON.stringify([{
        vehiculo_id: id, id_orden: "historial-" + id, estado: "ejecutado",
        tipo_evento: "movimiento_individual", comando: "Recuperado " + id,
        timestamp: "2026-12-01T12:00:00+00:00"
      }]), { headers: { "Content-Type": "application/json", "X-Historial-Alcance": "proceso" } });
    }
    const detail = path.match(/^\/api\/v1\/vehiculos\/(\d+)$/);
    if (detail) {
      const id = Number(detail[1]);
      if (mock.held[id]) {
        await new Promise((resolve, reject) => {
          mock.held[id] = resolve;
          options.signal?.addEventListener("abort", () => {
            mock.aborted.push(id);
            reject(options.signal.reason);
          }, { once: true });
        });
      }
      if (mock.deny.includes(id)) return json({ detail: "Unidad no autorizada" }, 403);
      return json({
        ...list.find(row => row.id_vehiculo === id), comandos: commands[id],
        demos: id === 1 ? [{ id_demo: 90, nombre: "Secuencia de prueba", activo: 1 }] : [],
        estado: { conectado: 1, id_comando: 99 }
      });
    }
    const movement = path.match(/^\/api\/v1\/estado\/vehiculos\/(\d+)\/movimiento$/);
    if (movement && method === "POST") {
      if (body.comando === 11 && mock.failStop) throw new TypeError("Fallo de parada simulado");
      const timestamp = new Date().toISOString();
      if (body.comando !== 11 && mock.holdMovementAck) {
        await new Promise(resolve => { mock.releaseMovementAck = resolve; });
        mock.holdMovementAck = false;
      }
      return json({
        status: "ok",
        data: mock.withoutAck ? { codigo: body.comando } : {
          tipo_evento: "movimiento_individual", vehiculo_id: Number(movement[1]), estado: "ejecutado",
          comando: body.comando === 11 ? "DETENER" : "AVANZAR", codigo: body.comando,
          id_orden: "orden-rest-" + mock.calls.length, timestamp
        }
      });
    }
    // TWIN_BROWSER_FIXTURES_V1
    if (path === "/api/v1/demos/90/movimientos") {
      return json([
        {
          id_comando: 1,
          codigo: 1,
          comando: "AVANZAR",
          orden: 1,
          duracion_ms: 1000,
          pausa_ms: 100
        },
        {
          id_comando: 4,
          codigo: 4,
          comando: "GIRAR_DERECHA",
          orden: 2,
          duracion_ms: 1000,
          pausa_ms: 100
        }
      ]);
    }

    if (path === "/api/v1/demos/90/ejecutar") {
      return json({ status: "en_proceso", vehiculo_id: 1, execution_id: "secuencia-local" });
    }
    if (path === "/api/v1/demos/vehiculo/1/renovar/secuencia-local") return json({ status: "ok" });
    if (path === "/api/v1/demos/vehiculo/1/cancelar/secuencia-local") {
      return json({ status: "cancelacion_solicitada", execution_id: "secuencia-local" });
    }
    if (path === "/api/v1/demos/vehiculo/1/cancelar") return json({ status: "cancelada", mensaje: "Solicitud aceptada" });
    return json({ detail: "Ruta inesperada en las pruebas" }, 404);
  };
  window.WebSocket = class FixtureSocket {
    static CONNECTING = 0;
    static OPEN = 1;
    constructor(url) {
      this.vehicleId = Number(new URL(url).searchParams.get("vehiculo_id") || 1);
      this.readyState = 0;
      this.frames = [];
      mock.sockets.push(this);
      queueMicrotask(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.onopen?.();
      });
    }
    send(data) {
      this.frames.push(JSON.parse(data).tipo_evento);
      queueMicrotask(() => {
        this.onmessage?.({ data: JSON.stringify({ tipo_evento: "autenticacion_exitosa", rol_conexion: "panel", vehiculo_id: this.vehicleId }) });
        if (mock.deviceConnected) this.onmessage?.({ data: JSON.stringify({
          tipo_evento: "dispositivo_conectado", vehiculo_id: this.vehicleId, conectado: true
        }) });
      });
    }
    close(code = 1000) {
      this.readyState = 3;
      queueMicrotask(() => this.onclose?.({ code }));
    }
  };
}

async function until(check, message, timeout = 7000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await delay(35);
  }
  throw new Error(message);
}

async function staticServer(t) {
  const mime = { html: "text/html", js: "text/javascript", css: "text/css", svg: "image/svg+xml" };
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/assets/vendor/mediapipe/vision_bundle.mjs") {
      response.writeHead(200, { "Content-Type": "text/javascript" }).end(`
        export const FilesetResolver = { forVisionTasks: async () => ({}) };
        export const HandLandmarker = { createFromOptions: async (_, {baseOptions: {delegate}}) => {
          mock.visionModels = (mock.visionModels ?? 0) + 1;
          return {
            detectForVideo: video => {
              if (video.readyState < 2 || !video.videoWidth) throw new Error("Video sin fotogramas");
              if (delegate === "GPU" && mock.visionFailGPU) throw new Error("GPU de prueba interrumpida");
              mock.visionFrames = (mock.visionFrames ?? 0) + 1;
              return mock.visionLandmarks
                ? {landmarks: [mock.visionLandmarks], handedness: [[{categoryName: mock.visionSide ?? "Right", score: mock.visionScore ?? 0.98}]]}
                : {landmarks: []};
            },
            close: () => { mock.visionClosed = (mock.visionClosed ?? 0) + 1; }
          };
        }};
      `);
      return;
    }
    const path = pathname === "/" ? "index.html" : pathname.slice(1);
    if (!/^(index\.html|(?:css|js|assets)\/[a-z0-9/.-]+\.(?:js|css|svg))$/i.test(path) || path.includes("..")) {
      response.writeHead(404).end();
      return;
    }
    try {
      const content = await readFile(join(root, path));
      response.writeHead(200, {
        "Content-Type": mime[path.split(".").at(-1)] + "; charset=utf-8",
        "Content-Security-Policy": "default-src 'self'; connect-src 'none'"
      }).end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    server.closeAllConnections();
    return new Promise(resolve => server.close(resolve));
  });
  return "http://127.0.0.1:" + server.address().port + "/";
}

async function browserSession(t, folder) {
  const profile = join(folder, "edge-profile");
  const browser = spawn(browserBinary, [
    "--headless=new", "--disable-gpu", "--disable-background-networking", "--no-first-run",
    "--no-default-browser-check", "--remote-debugging-port=0", "--user-data-dir=" + profile, "about:blank"
  ], { windowsHide: true, stdio: ["ignore", "ignore", "ignore"] });
  let spawnError;
  browser.on("error", error => { spawnError = error; });
  t.after(() => browser.kill());
  const portFile = join(profile, "DevToolsActivePort");
  const port = await until(async () => {
    if (spawnError) throw spawnError;
    if (browser.exitCode !== null) throw new Error("El navegador terminó con código " + browser.exitCode);
    return (await readFile(portFile, "utf8").catch(() => "")).split("\n")[0];
  }, "El navegador no habilitó DevTools.");
  const pages = await (await fetch("http://127.0.0.1:" + port.trim() + "/json/list", {
    signal: AbortSignal.timeout(6000)
  })).json();
  const ws = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl, { handshakeTimeout: 6000 });
  await new Promise((resolve, reject) => {
    ws.once("open", resolve);
    ws.once("error", reject);
  });
  t.after(() => ws.close());
  let counter = 0;
  const pending = new Map();
  ws.on("message", data => {
    const message = JSON.parse(data);
    const operation = pending.get(message.id);
    if (!operation) return;
    pending.delete(message.id);
    clearTimeout(operation.timeout);
    if (message.error) operation.reject(new Error(message.error.message));
    else operation.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++counter;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error("DevTools no respondió a " + method));
    }, 12000);
    pending.set(id, { resolve, reject, timeout });
    ws.send(JSON.stringify({ id, method, params }));
  });

  async function js(expression) {
    const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }

  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: "(" + installFixtures.toString() + ")()" });
  return {
    send, js,
    wait: (expression, message = expression) => until(() => js(expression), message),
    async capture(name) {
      const result = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
      await writeFile(join(folder, name + ".png"), Buffer.from(result.data, "base64"));
    },
    async viewport(width, height, mobile = false) {
      await send("Emulation.setDeviceMetricsOverride", { width, height, mobile, deviceScaleFactor: 1 });
    }
  };
}

async function changeMode(page, mode) {
  await page.js(
    `import("./assets/js/twin-sync.js").then(m => m.setTwinMode(${JSON.stringify(mode)}))`
  );

  await page.wait(
    `import("./assets/js/twin-sync.js").then(m => m.getTwinMode() === ${JSON.stringify(mode)})`
  );
}

async function armControl(page) {
  // TWIN_BROWSER_FOCUS_V3
  await page.send("Page.bringToFront");

  await page.send(
    "Emulation.setFocusEmulationEnabled",
    { enabled: true }
  );

  await page.wait(
    "document.hasFocus() && !document.hidden"
  );
  await page.js("window.dispatchEvent(new Event('focus'))");

  await changeMode(page, "REAL");

  const button = ".twin-arm-panel button";

  await page.wait(
    `Boolean(document.querySelector("${button}")) &&
     !document.querySelector("${button}").disabled`
  );

  const armed = await page.js(
    `document.querySelector("${button}").textContent === "DESARMAR REAL"`
  );

  if (armed) return;

  const before = await page.js(movements);
  await page.js(`document.querySelector("${button}").click()`);

  if (await page.js(`document.querySelector("${button}").textContent === "CONFIRMAR ARMADO"`)) {
    assert.equal(await page.js("document.querySelector('#real-arm-status').dataset.state"), "DESARMADO");
    assert.equal(await page.js("Boolean(document.querySelector('dialog[open]'))"), false);
    assert.equal(await page.js(movements), before);
    await page.js(`document.querySelector("${button}").click()`);
  }

  await page.wait(
    `document.querySelector("${button}").textContent === "DESARMAR REAL"`
  );
}

const currentView = "document.querySelector('[data-view]:not([hidden])')?.dataset.view";
const movements = "mock.calls.filter(call => call.path.endsWith('/movimiento')).length";
const openSockets = "mock.sockets.filter(socket => socket.readyState === 1).length";
const detailOne = "mock.calls.filter(call => call.path === '/api/v1/vehiculos/1').length";
const visible = "document.querySelector('#dashboard')?.hidden === false";

async function login(page, admin = false) {
  await page.js(`(() => {
    mock.admin = ${admin};
    document.querySelector('#login-email').value = 'prueba@example.test';
    document.querySelector('#login-password').value = 'local';
    document.querySelector('#login-form').requestSubmit();
  })()`);
  await page.wait(visible);
  await page.wait("!document.querySelector('#control-vehicle').disabled");
}

test("Plataforma en navegador con REST y WebSocket simulados", { timeout: process.env.IOT_SOAK ? 395000 : 90000 }, async t => {
  assert.ok(browserBinary, "Configura IOT_BROWSER con la ruta a Edge o Chromium.");
  const folder = await mkdtemp(join(tmpdir(), "vehiculo-iot-capturas-"));
  const url = await staticServer(t);
  const page = await browserSession(t, folder);
  const { js, wait, send } = page;
  const choose = id => js(`(() => {
    const picker = document.querySelector('#control-vehicle');
    picker.value = '${id}';
    picker.dispatchEvent(new Event('change'));
  })()`);
  const navigate = async hash => {
    await js("location.hash = " + JSON.stringify(hash));
    await wait("location.hash === " + JSON.stringify(hash));
  };

  await t.test("Acceso directo, navegación y botones anterior/siguiente", async () => {
    await page.viewport(1365, 1000);
    await send("Page.navigate", { url: url + "#/monitoreo" });
    await wait("document.readyState === 'complete' && Boolean(document.querySelector('#login-form'))");
    await login(page);
    assert.equal(await js(currentView), "monitoreo");
    await navigate("#/control");
    await wait(currentView + " === 'control'");
    await navigate("#/administracion");
    await wait(currentView + " === 'administracion'");
    await js("history.back()");
    await wait(currentView + " === 'control'");
    await js("history.forward()");
    await wait(currentView + " === 'administracion'");
    assert.match(await js("document.querySelector('#admin-content').textContent"), /no tiene acceso/);
    assert.equal(await js(movements), 0);
    assert.equal(await js(openSockets), 0);
  });

  await t.test("Selección compartida, un solo WSS y separación de las prácticas", async () => {
    await navigate("#/control");
    await choose(1);
    await wait(openSockets + " === 1");
    await wait(detailOne + " >= 2");
    assert.equal(await js("document.querySelector('#ws-indicator b').textContent"), "Autenticado");
    assert.deepEqual(await js("mock.sockets[0].frames"), ["autenticacion_panel"]);
    await navigate("#/monitoreo");
    await wait(currentView + " === 'monitoreo'");
    assert.equal(await js("document.querySelector('#monitor-vehicle').value"), "1");
    assert.equal(await js("document.querySelector('#confirmed-command').textContent"), "Sin confirmación");
    assert.equal(await js("document.querySelector('#device-indicator b').textContent"), "Conectado");
    assert.equal(await js("document.querySelector('[data-view=monitoreo] [data-command]')"), null);
    assert.equal(await js("document.querySelector('[data-view=control] #event-log')"), null);
    assert.equal(await js("mock.sockets.length"), 1);
    assert.equal(await js(movements), 0);
  });

  await t.test("Confirmaciones, deduplicación, máximo diez y reconciliación al reconectar", async () => {
    await js(`mock.emit({ tipo_evento: 'movimiento_individual', vehiculo_id: 1, comando: 'No confirmado' })`);
    assert.equal(await js("document.querySelector('#confirmed-command').textContent"), "Sin confirmación");
    await js(`(() => {
      for (let i = 0; i < 11; i++) mock.emit({
        tipo_evento: 'movimiento_individual', estado: 'ejecutado', vehiculo_id: 1,
        id_orden: 'prueba-' + i, comando: 'Movimiento de prueba ' + i,
        timestamp: new Date(Date.UTC(2026, 11, 1, 12, i)).toISOString()
      });
      mock.emit({ tipo_evento: 'movimiento_individual', estado: 'ejecutado', vehiculo_id: 1,
        id_orden: 'prueba-0', comando: 'Duplicado', timestamp: '2026-12-01T14:01:00Z' });
      mock.emit({ tipo_evento: 'movimiento_individual', estado: 'ejecutado', vehiculo_id: 2,
        id_orden: 'otra-unidad', comando: 'Otra unidad', timestamp: '2026-12-01T14:00:00Z' });
    })()`);
    assert.equal(await js("document.querySelectorAll('#movement-history tr').length"), 10);
    assert.equal(await js("document.querySelector('#confirmed-command').textContent"), "Movimiento de prueba 10");
    assert.equal(await js("document.querySelector('#event-log').textContent.includes('Duplicado')"), false);
    await page.capture("escritorio-monitoreo");
    const reads = await js(detailOne);
    await js("mock.sockets[0].close(1011)");
    await wait("mock.sockets.length === 2 && " + openSockets + " === 1");
    await wait(detailOne + " > " + reads);
    assert.equal(await js("mock.calls.some(call => call.path.includes('/historial/'))"), false);
  });

  // TWIN_BROWSER_CONTROL_V1

  await t.test("Control DEMO local y secuencias sin ordenes fisicas", async () => {
    await navigate("#/control");
    await wait(currentView + " === 'control'");
    await changeMode(page, "DEMO");

    // TWIN_BROWSER_LOCAL_VIEWER_V2
    await js(`(() => {
      window.localTwinCommands = [];

      document.addEventListener("twin:command", event => {
        window.localTwinCommands.push(event.detail);
        event.preventDefault();
      });
    })()`);



    assert.equal(
      await js("document.querySelectorAll('.main-grid [data-command]').length"),
      11
    );

    const before = await js(movements);

    await wait("!document.querySelector('[data-command=\"1\"]').disabled");

    await js("document.querySelector('[data-command=\"1\"]').click()");

    assert.equal(await js(movements), before);

    await js("document.querySelector('#stop-button').click()");

    assert.equal(await js(movements), before);

    await wait(
      "Array.from(document.querySelector('#demo-select').options).some(o => o.value === '90')"
    );

    await js(`(() => {
      const picker = document.querySelector("#demo-select");
      picker.value = "90";
      picker.dispatchEvent(new Event("change"));
    })()`);

    await wait("!document.querySelector('#run-demo').disabled");

    await js("document.querySelector('#run-demo').click()");

    await wait(
      "mock.calls.some(call => call.path === '/api/v1/demos/90/movimientos')"
    );

    await wait("!document.querySelector('#cancel-demo').disabled");

    assert.equal(
      await js("document.querySelector('[data-command=\"1\"]').disabled"),
      true
    );

    assert.equal(
      await js("document.querySelector('#joystick').getAttribute('aria-disabled')"),
      "true"
    );

    await js("document.querySelector('#cancel-demo').click()");

    await wait("document.querySelector('#cancel-demo').disabled");

    assert.equal(await js(movements), before);

    assert.equal(
      await js("mock.calls.filter(call => call.path.endsWith('/ejecutar')).length"),
      0
    );

    await page.capture("escritorio-control-demo");
  });


  await t.test("Un fallo de visión y un cambio de foco al abrir preservan ruta, sesión y conexión", async () => {
    await js(`Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      configurable: true, value: () => Promise.reject(new DOMException("Permiso de prueba denegado", "NotAllowedError"))
    })`);
    const before = await js(movements);
    const pageIdentity = await js("[performance.timeOrigin, location.hash]");
    await js("document.querySelector('#modality-vision').click()");
    await wait("!document.querySelector('#vision-start').disabled");
    for (let i = 0; i < 2; i++) {
      await js("document.querySelector('#vision-start').click(); window.dispatchEvent(new Event('blur'))");
      assert.equal(await js("document.querySelector('#modality-vision').getAttribute('aria-pressed')"), "true");
      await wait("!document.querySelector('#vision-start').disabled");
    }
    assert.equal(await js(currentView), "control");
    assert.equal(await js(visible), true);
    assert.equal(await js(openSockets), 1);
    assert.deepEqual(await js("[performance.timeOrigin, location.hash]"), pageIdentity);
    assert.equal(await js(movements), before);
    await wait("document.querySelector('#vision-state').textContent === 'Error de cámara'");
    await js("delete navigator.mediaDevices.getUserMedia");
    await js("document.querySelector('#modality-manual').click()");
  });

  await t.test("Visión DEMO abre al primer intento con un stream de video sintético", async () => {
    const before = await js(movements);
    await js(`(() => {
      mock.visionStreams = 0;
      mock.visionStopped = 0;
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => {
          mock.visionStreams++;
          const canvas = document.createElement("canvas");
          const ctx = canvas.getContext("2d");
          const stream = canvas.captureStream(24);
          const [track] = stream.getVideoTracks();
          let count = 0;
          const frames = setInterval(() => {
            ctx.fillStyle = count++ % 2 ? "orange" : "navy";
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }, 40);
          const stop = track.stop.bind(track);
          track.stop = () => { clearInterval(frames); mock.visionStopped++; stop(); };
          return stream;
        }
      });
      document.querySelector("#modality-vision").click();
      document.querySelector("#vision-start").click();
      document.querySelector("#vision-start").click();
    })()`);
    try {
      await wait("document.querySelector('#vision-state').textContent.includes('Modelo listo') && mock.visionFrames > 2");
    } catch (error) {
      const state = await js(`[...["vision-state", "vision-feedback", "vision-diagnostics"].map(id =>
        document.getElementById(id).textContent), mock.visionFrames, mock.visionModels, mock.visionStreams]`);
      throw new Error("Arranque de cámara: " + JSON.stringify(state), { cause: error });
    }
    assert.equal(await js("mock.visionStreams"), 1);
    assert.equal(await js("mock.visionModels"), 1);
    assert.equal(await js("Boolean(document.querySelector('#vision-group'))"), false);
    await js("mock.visionFailGPU = true");
    await wait("mock.visionModels === 2 && document.querySelector('#vision-diagnostics').textContent.includes('CPU')");
    assert.equal(await js("mock.visionStreams"), 1);
    assert.equal(await js("mock.visionClosed"), 1);
    await js("mock.visionFailGPU = false");
    await js("document.querySelector('#modality-manual').click()");
    assert.equal(await js("mock.visionClosed"), 2);
    assert.equal(await js("mock.visionStopped"), 1);
    assert.equal(await js(movements), before);
    await js("delete navigator.mediaDevices.getUserMedia");
  });

  if (process.env.IOT_SOAK) await t.test("Cinco minutos de DEMO móvil con cámara, gestos y reconexiones", { timeout: 320000 }, async () => {
    await page.viewport(390, 844, true);
    const before = await js(movements);
    const started = performance.now();
    await js(`(() => {
      window.soak = { commands: [], streams: 0, stopped: 0 };
      const hand = (palm, landscape = false) => {
        const points = Array.from({length: 21}, () => ({x: .5, y: .7, z: 0}));
        for (let i = 0; i < 4; i++) {
          const x = .4 + .06*i, a = 5 + 4*i, extended = i === 0 || palm;
          points[a] = {x,y:.56}; points[a+1] = {x,y:.48};
          points[a+2] = {x,y: extended ? .4 : .53}; points[a+3] = {x,y: extended ? .32 : .59};
        }
        points[4] = {x:.44,y:.56};
        return landscape ? points.map(({x,y,z}) => ({x: y, y: 1 - x, z})) : points;
      };
      soak.hand = hand;
      document.addEventListener("twin:command", event => {
        soak.commands.push(event.detail);
        event.preventDefault();
      });
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => {
          soak.streams++;
          const canvas = document.createElement("canvas");
          canvas.width = 480; canvas.height = 640;
          const context = canvas.getContext("2d");
          const stream = canvas.captureStream(24);
          const [track] = stream.getVideoTracks();
          let ticks = 0;
          const timer = setInterval(() => {
            context.fillStyle = ticks++ % 2 ? "navy" : "orange";
            context.fillRect(0, 0, canvas.width, canvas.height);
          }, 42);
          soak.rotate = () => { canvas.width = 640; canvas.height = 480; };
          const finish = track.stop.bind(track);
          track.stop = () => { clearInterval(timer); soak.stopped++; finish(); };
          return stream;
        }
      });
      document.querySelector("#modality-vision").click();
      document.querySelector("#vision-start").click();
    })()`);
    await wait("document.querySelector('#vision-state').textContent.includes('Modelo listo')");
    const initialPage = await js("performance.timeOrigin");
    for (let i = 0; i < 3; i++) {
      await delay(60000);
      assert.equal(await js("document.querySelector('#vision-hands').textContent"), "Sin mano");
      assert.equal(await js("soak.streams"), 1);
    }
    for (let index = 0; index < 20; index++) {
      const landscape = index >= 10;
      if (index === 10) {
        await page.viewport(844, 390, true);
        await js("soak.rotate()");
      }
      await js(`mock.visionLandmarks = soak.hand(true, ${landscape})`);
      await delay(560);
      const arm = "document.querySelector('#vision-arm')";
      await js(arm + ".click()");
      const pressed = await js("document.querySelector('#vision-armed').textContent.includes('Habilitado')");
      assert.equal(pressed, true);
      const previous = await js("soak.commands.filter(command => command.code === 1).length");
      await js(`mock.visionLandmarks = soak.hand(false, ${landscape})`);
      await wait("soak.commands.filter(command => command.code === 1).length > " + previous);
      if (index % 5 === 0) {
        await js("mock.sockets.find(socket => socket.readyState === 1)?.close(1006); window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus'))");
        await wait(openSockets + " === 1");
      } else {
        await js("mock.visionLandmarks = null");
        await delay(620);
      }
    }
    const remaining = 300000 - (performance.now() - started);
    if (remaining > 0) await delay(remaining);
    assert.equal(await js("performance.timeOrigin"), initialPage);
    assert.equal(await js(currentView), "control");
    assert.equal(await js(movements), before);
    assert.equal(await js("soak.streams"), 1);
    await js("document.querySelector('#modality-manual').click(); delete navigator.mediaDevices.getUserMedia");
    assert.equal(await js("soak.stopped"), 1);
    await page.viewport(1365, 1000);
  });

  await t.test("Recarga, cancelación de consultas anteriores y revocación del vehículo", async () => {
    await navigate("#/monitoreo");
    await send("Page.reload");
    await wait(visible + " && performance.getEntriesByType('navigation')[0]?.type === 'reload'"
      + " && document.querySelector('#monitor-vehicle').value === '1'");
    await wait(openSockets + " === 1");
    await wait(detailOne + " >= 2");
    await js("mock.held[2] = true");
    await choose(2);
    await wait("typeof mock.held[2] === 'function'");
    await choose(1);
    await wait("mock.aborted.includes(2) && " + openSockets + " === 1");
    assert.equal(await js("document.querySelector('#monitor-vehicle').value"), "1");
    await wait("!document.querySelector('#refresh-monitor').disabled");
    await js("mock.deny.push(1); document.querySelector('#refresh-monitor').click()");
    await wait("document.querySelector('#monitor-vehicle').value === '' && " + openSockets + " === 0");
    assert.equal(await js("sessionStorage.getItem('vehiculo-iot-selection:42')"), null);
    assert.equal(await js(movements), 0);
  });

  await t.test("Logout, reingreso sin recarga, servicios no disponibles y móvil", async () => {
    await js("document.querySelector('#logout-button').click()");
    await wait("!document.querySelector('#login-submit').disabled && document.querySelector('#dashboard').hidden");
    await js("mock.deny = []");
    await login(page, true);
    await choose(1);
    await wait(openSockets + " === 1");
    await changeMode(page, "REAL");

    assert.equal(
      await js("document.querySelector('#stop-button').disabled"),
      true
    );

    await changeMode(page, "DEMO");
    await wait("!document.querySelector('#refresh-monitor').disabled");
    await js("mock.status['/api/v1/vehiculos/1'] = 503; document.querySelector('#refresh-monitor').click()");
    await wait("document.querySelector('#monitor-sync').textContent.includes('503')");
    assert.equal(await js(openSockets), 1);
    assert.equal(await js("document.querySelector('#api-indicator b').textContent"), "Disponible");

    await navigate("#/administracion");
    await wait("document.querySelector('#admin-content').textContent.includes('Inventario comercial')");
    await page.capture("escritorio-administracion");
    await page.viewport(390, 880, true);
    await wait("!document.querySelector('#admin-sidebar').open");
    await js("document.querySelector('#admin-sidebar summary').click()");
    assert.equal(await js("document.querySelectorAll('#admin-navigation a').length"), 13);
    await page.capture("movil-sidebar");
    await js("document.querySelector('a[href=\"#/administracion/asignaciones\"]').click()");
    await wait("document.querySelector('#admin-section-title').textContent === 'Asignaciones'");
    await wait("document.querySelector('#admin-content').textContent.includes('No hay registros disponibles')");
    assert.ok(await js("document.documentElement.scrollWidth <= innerWidth"));
    await page.capture("movil-administracion");

    await navigate("#/monitoreo");
    await wait(currentView + " === 'monitoreo'");
    assert.ok(await js("document.documentElement.scrollWidth <= innerWidth"));
    await page.capture("movil-monitoreo");

    assert.equal(await js(movements), 0);
    assert.equal(await js("mock.calls.filter(call => call.path === '/api/v1/auth/logout').length"), 1);
    assert.equal(await js("mock.calls.some(call => call.path.startsWith('/api/v1/modelos'))"), false);
  });

  await t.test("Fallo de API deja RDS sin verificar y las rutas profundas conservan la sesión", async () => {
    await send("Page.navigate", { url: url + "?directo=control#/control" });
    await wait(visible + " && location.search === '?directo=control' && " + currentView + " === 'control'");
    await send("Page.navigate", { url: url + "?directo=administracion#/administracion/modelos" });
    await wait(visible + " && document.querySelector('#admin-section-title')?.textContent === 'Modelos comerciales'");
    assert.equal(await js(movements), 0);
    await js("document.querySelector('#logout-button').click()");
    await wait("!document.querySelector('#login-submit').disabled && document.querySelector('#dashboard').hidden");
    await js("mock.failures.push('/health')");
    await login(page);
    await navigate("#/monitoreo");
    await wait("document.querySelector('#api-indicator b').textContent === 'Sin respuesta'");
    assert.equal(await js("document.querySelector('#db-indicator b').textContent"), "Sin verificar");
    assert.equal(await js(movements), 0);
  });

  await t.test("Reconciliación protegida al entrar y al suscribir una segunda unidad", async () => {
    await js("document.querySelector('#logout-button').click()");
    await wait("!document.querySelector('#login-submit').disabled && document.querySelector('#dashboard').hidden");
    await js("mock.failures = []; mock.historyScoped = true");
    await login(page);
    await navigate("#/control");
    await choose(1);
    await wait("document.querySelector('#confirmed-command').textContent === 'Recuperado 1'");
    const reads = await js("mock.calls.filter(call => call.path.includes('/historial/')).length");
    await navigate("#/monitoreo");
    await wait("mock.calls.filter(call => call.path.includes('/historial/')).length > " + reads);
    await choose(2);
    await wait("document.querySelector('#confirmed-command').textContent === 'Recuperado 2'");
    await wait("mock.sockets.at(-1).vehicleId === 2 && " + openSockets + " === 1");
    await js("mock.emit({ tipo_evento: 'movimiento_individual', vehiculo_id: 1, estado: 'ejecutado', id_orden: 'tardio', comando: 'Otro vehículo' })");
    assert.equal(await js("document.querySelector('#confirmed-command').textContent"), "Recuperado 2");
    assert.equal(await js(movements), 0);
  });

  await t.test("Joystick con ratón, zona muerta, cambio de dirección, neutral y liberación", async () => {
    await page.viewport(1365, 1080);

    await send("Emulation.setTouchEmulationEnabled", {
      enabled: false
    });

    await send("Page.bringToFront");
    await navigate("#/control");
    await wait(currentView + " === 'control'");
    await choose(1);
    await wait(openSockets + " === 1");
    await armControl(page);

    assert.equal(
      await js("document.querySelector('[data-command=\"3\"]').disabled"),
      true
    );

    assert.equal(
      await js("mock.calls.filter(call => call.path.endsWith('/movimiento')).at(-1).headers['X-Empresa-ID']"),
      "8"
    );

    await js("mock.calls = mock.calls.filter(call => !call.path.endsWith('/movimiento'))");

    await wait("document.querySelector('#joystick').getAttribute('aria-disabled') === 'false'");
    await js("document.querySelector('#joystick').scrollIntoView({block:'center', behavior:'instant'})");
    await wait(`(() => {
      const joy = document.querySelector('#joystick');
      const r = joy.getBoundingClientRect();
      return joy.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })()`);
    const box = await js("document.querySelector('#joystick').getBoundingClientRect().toJSON()");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const motion = "mock.calls.filter(call => call.path.endsWith('/movimiento')).map(call => call.body.comando)";
    // TWIN_MOUSE_INPUT_V6
    const move = (type, px, py, extras = {}) =>
      send("Input.dispatchMouseEvent", {
        type,
        x: px,
        y: py,
        pointerType: "mouse",
        button: extras.buttons === 1 ? "left" : "none",
        buttons: 0,
        ...extras
      });
    // TWIN_BROWSER_MOUSE_DIAGNOSTIC_V2

    console.log("[JOYSTICK BROWSER]", await js(`({
      armado: document.querySelector(".twin-arm-panel button").textContent,
      habilitado: document.querySelector("#joystick").getAttribute("aria-disabled"),
      estado: document.querySelector("#joystick-status").textContent,
      foco: document.hasFocus(),
      oculto: document.hidden,
      conexion: document.querySelector("#ws-indicator b").textContent
    })`));

    // TWIN_POINTER_TRACE_V4

    await js(`(() => {
      window.pointerTrace = [];

      // TWIN_CAPTURE_STACK_V5
      for (const method of [
        "setPointerCapture",
        "releasePointerCapture"
      ]) {
        const original = Element.prototype[method];

        Element.prototype[method] = function (...args) {
          window.pointerTrace.push({
            event: method,
            target: this.id || this.tagName,
            pointerId: args[0],
            stack: new Error().stack,
            time: performance.now()
          });

          return original.apply(this, args);
        };
      }

      const originalJoystick = document.querySelector("#joystick");

      const observer = new MutationObserver(() => {
        const current = document.querySelector("#joystick");

        if (current !== originalJoystick ||
            !originalJoystick.isConnected) {

          window.pointerTrace.push({
            event: "joystick-dom-replaced",
            time: performance.now()
          });

          observer.disconnect();
        }
      });

      observer.observe(document.body, {
        childList: true,
        subtree: true
      });

      for (const name of [
        "pointerdown",
        "pointermove",
        "pointerup",
        "pointercancel",
        "gotpointercapture",
        "lostpointercapture",
        "blur"
      ]) {
        window.addEventListener(name, event => {
          const joy = document.querySelector("#joystick");

          window.pointerTrace.push({
            event: name,
            target: event.target?.id || event.target?.tagName,
            inside: joy.contains(event.target instanceof Node
              ? event.target : null),
            x: event.clientX,
            y: event.clientY,
            buttons: event.buttons,
            pointerType: event.pointerType,
            pointerId: event.pointerId,
            armed: document.querySelector(".twin-arm-panel button").textContent,
            disabled: joy.getAttribute("aria-disabled"),
            status: document.querySelector("#joystick-status").textContent,
            time: performance.now()
          });
        }, true);
      }
    })()`);

    await move("mousePressed", x, y, { button: "left", buttons: 1, clickCount: 1 });
    await move("mouseMoved", x + 3, y + 4, { buttons: 1 });
    assert.deepEqual(await js(motion), []);
    await move("mouseMoved", x, y - box.height * .34, { buttons: 1 });
    try {
      await wait(motion + ".includes(1)");
    } catch (error) {
      console.log(
        "[POINTER TRACE]",
        JSON.stringify(await js("window.pointerTrace"), null, 2)
      );

      console.log("[MOUSE FAILURE]", await js(`({
        status: document.querySelector("#joystick-status").textContent,
        armed: document.querySelector(".twin-arm-panel button").textContent,
        disabled: document.querySelector("#joystick").getAttribute("aria-disabled"),
        calls: mock.calls.filter(c => c.path.endsWith("/movimiento")),
        rect: document.querySelector("#joystick").getBoundingClientRect().toJSON()
      })`));

      await page.capture("fallo-joystick-raton");

      throw error;
    }
    await wait("document.querySelector('#joystick-status').textContent.startsWith('Movimiento confirmado')");
    await move("mouseMoved", x + 2, y - box.height * .33, { buttons: 1 });
    await move("mouseMoved", x + box.width * .34, y, { buttons: 1 });
    await wait(motion + ".includes(4)");
    await wait("document.querySelector('#joystick-status').textContent.startsWith('Movimiento confirmado')");
    await move("mouseMoved", x, y, { buttons: 1 });
    await wait(motion + ".at(-1) === 11");
    await move("mouseReleased", x, y, { button: "left", buttons: 0, clickCount: 1 });
    await wait("document.querySelector('#joystick').getAttribute('aria-disabled') === 'false'");
    assert.equal(await js("document.querySelector('#command-reported').textContent"), "DETENER");
        const received = await js(motion);
    const compressed = received.filter(
      (code, index) => index === 0 || code !== received[index - 1]
    );

    assert.deepEqual(compressed, [1, 11, 4, 11]);
    await page.capture("escritorio-joystick");
  });

  await t.test("Joystick táctil cancelado, fallo de STOP y rearme explícito", async () => {
    await page.viewport(390, 980, true);
    await js("document.querySelector('#joystick').scrollIntoView({block:'center'}); mock.failStop = true");
    const box = await js("document.querySelector('#joystick').getBoundingClientRect().toJSON()");
    const x = box.x + box.width / 2;
    const y = box.y + box.height * .18;
    const motion = "mock.calls.filter(call => call.path.endsWith('/movimiento')).map(call => call.body.comando)";
    const before = await js(motion + ".length");
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await wait(motion + ".slice(" + before + ").includes(1)");
    await send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await wait("document.querySelector('#joystick-status').textContent.includes('para rearmar')");
    assert.deepEqual((await js(motion)).slice(-2), [1, 11]);
    assert.equal(await js("document.querySelector('#joystick').getAttribute('aria-disabled')"), "true");
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.equal(await js(motion + ".at(-1)"), 11);
    await js("mock.failStop = false; document.querySelector('#stop-button').click()");
    await wait("document.querySelector('#joystick-status').textContent.includes('Detención confirmada')");
    assert.deepEqual((await js(motion)).slice(-3), [1, 11, 11]);
    assert.equal(await js("document.querySelector('#joystick').getAttribute('aria-disabled')"), "true");
    await armControl(page);
    await page.capture("movil-joystick");
  });

  await t.test("Flechas del teclado, pérdida de foco y navegación inactiva", async () => {
    await armControl(page);
    const motion = "mock.calls.filter(call => call.path.endsWith('/movimiento')).map(call => call.body.comando)";
    const before = await js(motion + ".length");
    await js("document.querySelector('#joystick').focus()");
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await wait(motion + ".slice(" + before + ").includes(1)");
    await js("window.dispatchEvent(new Event('blur'))");

    await wait(
      "document.querySelector('.twin-arm-panel button').textContent !== 'DESARMAR REAL'"
    );
    await wait(motion + ".at(-1) === 11");
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 });
    await navigate("#/monitoreo");
    await wait(currentView + " === 'monitoreo'");
    await navigate("#/control");
    assert.deepEqual((await js(motion)).slice(-2), [1, 11]);
    assert.equal(await js(motion + ".at(-1)"), 11);
  });

  await t.test("Sensores REAL comparten REST y el gemelo solo aplica ACK de WSS", async () => {
    await send("Page.navigate", { url: url + "?original=1#/control" });
    await page.viewport(1365, 1000);
    await wait(visible + " && !document.querySelector('#control-vehicle').disabled");
    await choose(2);
    await wait(openSockets + " === 1");
    await changeMode(page, "REAL");
    assert.equal(await js("document.querySelector('#modality-vision').disabled"), true);
    await choose(1);
    await wait("!document.querySelector('#modality-sensors').disabled");
    await js("document.querySelector('#modality-sensors').click()");
    assert.equal(await js("document.querySelector('#auxiliary-stop').hidden"), false);
    await js(`(() => {
      window.twinRemote = [];
      document.addEventListener("twin:remote", event => window.twinRemote.push(event.detail.command));
      window.pitch = 0;
      window.sensorSamples = setInterval(() => {
        window.dispatchEvent(new DeviceOrientationEvent("deviceorientation", {alpha: 0, beta: window.pitch, gamma: 0}));
        window.dispatchEvent(new DeviceMotionEvent("devicemotion", {acceleration: {x: 0, y: 0, z: 0}}));
      }, 25);
      document.querySelector("#sensor-start").click();
    })()`);
    await wait("!document.querySelector('#sensor-calibrate').disabled");
    await delay(400);
    await js("document.querySelector('#sensor-calibrate').click()");
    await wait("!document.querySelector('#sensor-hold').disabled");
    await delay(300);
    const hold = `document.querySelector("#sensor-hold").dispatchEvent(new KeyboardEvent("keydown", {key: " "}))`;
    await js(hold);
    assert.equal(await js("document.querySelector('#sensor-hold').getAttribute('aria-pressed')"), "false");
    assert.equal(await js(movements), 0);
    await armControl(page);
    await js(hold);
    await wait("document.querySelector('#sensor-hold').getAttribute('aria-pressed') === 'true'");
    await js("window.pitch = 30");
    const codes = "mock.calls.filter(call => call.path.endsWith('/movimiento')).map(call => call.body.comando)";
    await wait(codes + ".includes(1)");
    assert.deepEqual(await js("window.twinRemote"), []);
    await js(`mock.emit({tipo_evento: "movimiento_individual", vehiculo_id: 1,
      estado: "ejecutado", codigo: 1, comando: "AVANZAR", id_orden: "sensor-wss",
      timestamp: new Date().toISOString()})`);
    assert.deepEqual(await js("window.twinRemote"), ["AVANZAR"]);
    await wait(codes + ".length === 3");
    await delay(230);
    assert.deepEqual(await js(codes), [11, 1, 11]);
    await js("clearInterval(window.sensorSamples)");
    await wait("document.querySelector('#sensor-hold').getAttribute('aria-pressed') === 'false'");
    await js(`mock.emit({tipo_evento: "dispositivo_desconectado", vehiculo_id: 1, conectado: false})`);
    await wait("document.querySelector('#real-arm-status').dataset.state === 'BLOQUEADO'");
    assert.equal(await js("document.querySelector('#sensors-panel').hidden"), false);
    await js("document.querySelector('#modality-manual').click()");
    assert.equal(await js("document.querySelector('.twin-arm-panel button').textContent"), "ARMAR CONTROL REAL");
  });

  await t.test("La secuencia REAL conserva la autorización temporal y la cancelación por ID", async () => {
    await js(`mock.emit({tipo_evento: "dispositivo_conectado", vehiculo_id: 1, conectado: true})`);
    await armControl(page);
    await js(`document.querySelector("#run-demo").click()`);
    await wait("mock.calls.some(call => call.path.endsWith('/renovar/secuencia-local'))");
    await js(`mock.emit({tipo_evento: "demo_movimiento", vehiculo_id: 1, demo_id: 90,
      execution_id: "secuencia-local", estado: "ejecutado", codigo: 4, id_orden: "paso-wss",
      timestamp: new Date().toISOString()})`);
    assert.equal(await js("window.twinRemote.at(-1)"), "GIRAR_DERECHA");
    await js(`document.querySelector("#cancel-demo").click()`);
    await wait("mock.calls.some(call => call.path.endsWith('/cancelar/secuencia-local'))");
    await js(`mock.emit({tipo_evento: "demo_cancelada", vehiculo_id: 1, demo_id: 90,
      execution_id: "secuencia-local", parada_confirmada: true})`);
    await wait("document.querySelector('#cancel-demo').disabled");
  });

  await t.test("El armado reutiliza la confirmación de la misma unidad y verifica un DETENER nuevo", async () => {
    const control = "document.querySelector('.twin-arm-panel button')";
    await js(control + ".click()");
    await wait("document.querySelector('#real-arm-status').dataset.state === 'DESARMADO' && !" + control + ".disabled");
    const before = await js(movements);
    await js(control + ".click()");
    await wait("document.querySelector('#real-arm-status').dataset.state === 'ARMADO'");
    assert.equal(await js(movements), before + 1);
    assert.equal(await js("mock.calls.filter(call => call.path.endsWith('/movimiento')).at(-1).body.comando"), 11);
    assert.equal(await js(openSockets), 1);
  });

  await t.test("Un diálogo que roba brevemente el foco conserva selección y armado REAL en reposo", async () => {
    await js("document.querySelector('#modality-vision').click()");
    await armControl(page);
    const before = await js(movements);
    await js("window.dispatchEvent(new Event('blur'))");
    assert.equal(await js("document.querySelector('#vision-panel').hidden"), false);
    assert.equal(await js("document.querySelector('#real-arm-status').dataset.state"), "BLOQUEADO");
    await js("window.dispatchEvent(new Event('focus'))");
    assert.equal(await js("document.querySelector('#real-arm-status').dataset.state"), "ARMADO");
    assert.equal(await js(movements), before);
  });

  await t.test("Visión REAL envía los diez comandos dos veces con ACK, sin duplicarlos ni desarmar", async () => {
    await js(`(() => {
      window.setTestPose = (pose, side = "Right", score = .78) => {
        mock.visionSide = side;
        mock.visionScore = score;
        if (!pose) { mock.visionLandmarks = null; return; }
        const extended = {index:[0], victory:[0,1], ell:[0], horns:[0,3], thumb:[], fist:[], neutral:[0,1,2,3]}[pose];
        const points = Array.from({length:21}, () => ({x:.5, y:.7, z:0}));
        for (let i = 0; i < 4; i++) {
          const x = .4 + .06*i, j = 5 + 4*i, raised = extended.includes(i);
          points[j] = {x,y:.56}; points[j+1] = {x,y:.48};
          points[j+2] = {x,y:raised ? .4 : .53}; points[j+3] = {x,y:raised ? .32 : .59};
        }
        points[4] = {x:.44, y:.56};
        if (pose === "ell") points.splice(1,4,{x:.42,y:.63},{x:.35,y:.60},{x:.28,y:.57},{x:.20,y:.54});
        if (pose === "thumb") points.splice(1,4,{x:.33,y:.62},{x:.32,y:.52},{x:.31,y:.43},{x:.30,y:.32});
        mock.visionLandmarks = side === "Left" ? points.map(p => ({...p,x:1-p.x})) : points;
      };
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        configurable: true,
        value: async () => {
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = 480;
          const context = canvas.getContext("2d");
          const stream = canvas.captureStream(24);
          const [track] = stream.getVideoTracks();
          let tick = 0;
          const timer = setInterval(() => {
            context.fillStyle = tick++ % 2 ? "navy" : "orange";
            context.fillRect(0, 0, canvas.width, canvas.height);
          }, 42);
          const stop = track.stop.bind(track);
          track.stop = () => { clearInterval(timer); stop(); };
          return stream;
        }
      });
      setTestPose("neutral");
      document.querySelector("#vision-start").click();
    })()`);
    const armState = "document.querySelector('#real-arm-status').dataset.state";
    const arm = "document.querySelector('#vision-arm')";
    const receipt = "document.querySelector('#vision-movement').textContent";
    const codes = "mock.calls.filter(call => call.path.endsWith('/movimiento')).map(call => call.body.comando)";
    const pose = (name, hand, score) => js("setTestPose(" + [name, hand, score].map(value => JSON.stringify(value) ?? "undefined").join(",") + ")");
    await wait("!" + arm + ".disabled");
    const before = await js(movements);
    await pose("index");
    await delay(350);
    assert.equal(await js(movements), before);
    await pose("neutral");
    await wait("!" + arm + ".disabled");
    await js(arm + ".click()");
    const planned = [["index", 1, 5], ["victory", 2, 6], ["ell", 3, 7], ["horns", 4, 8], ["thumb", 9, 10]];
    const expected = [];
    for (const side of ["Right", "Left", "Right", "Left"]) {
      for (const [name, right, left] of planned) {
        const code = side === "Right" ? right : left;
        const offset = await js(movements);
        if (!expected.length) {
          await pose(name, side, .70);
          await delay(500);
          assert.equal(await js(movements), offset);
          assert.equal(await js(armState), "ARMADO");
        }
        await pose(name, side);
        await wait(codes + ".slice(" + offset + ").includes(" + code + ")");
        await pose("neutral", side);
        await wait(receipt + ".includes('y DETENER confirmados')");
        assert.deepEqual((await js(codes)).slice(offset), [code, 11]);
        assert.equal(await js(armState), "ARMADO");
        expected.push(code, 11);
      }
    }
    assert.deepEqual((await js(codes)).slice(before), expected);

    const delayed = await js(movements);
    await js("mock.holdMovementAck = true");
    await pose("index");
    await wait("Boolean(mock.releaseMovementAck)");
    await pose("neutral");
    await wait(codes + ".slice(" + delayed + ").includes(11)");
    await pose("victory");
    await wait("document.querySelector('#vision-feedback').textContent.includes('Orden bloqueada')");
    await js("mock.releaseMovementAck()");
    await wait(receipt + ".includes('y DETENER confirmados')");
    await delay(350);
    assert.deepEqual((await js(codes)).slice(delayed), [1, 11]);
    assert.equal(await js(armState), "ARMADO");
    await pose("neutral");
    await delay(160);
    await pose("victory");
    await wait(codes + ".slice(" + delayed + ").includes(2)");
    await pose("fist");
    await wait(armState + " !== 'ARMADO'");
    await wait(codes + ".slice(" + delayed + ").length === 4");
    assert.deepEqual((await js(codes)).slice(delayed), [1, 11, 2, 11]);

    await pose("neutral");
    await armControl(page);
    await wait("!" + arm + ".disabled");
    await js(arm + ".click()");
    const disconnected = await js(movements);
    await pose("index");
    await wait(codes + ".slice(" + disconnected + ").includes(1)");
    await js("mock.sockets.find(socket => socket.readyState === 1).close(1006)");
    await wait(armState + " === 'BLOQUEADO'");
    await wait(codes + ".slice(" + disconnected + ").includes(11)");
    await wait(openSockets + " === 1");
    await delay(400);
    assert.deepEqual((await js(codes)).slice(disconnected), [1, 11]);
    assert.equal(await js("document.querySelector('#vision-panel').hidden"), false);
    assert.equal(await js(armState), "DESARMADO");
    await js("document.querySelector('#vision-close').click(); delete navigator.mediaDevices.getUserMedia");
  });

  console.log("Capturas con servicios de prueba: " + folder);
});
