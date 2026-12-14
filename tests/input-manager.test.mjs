import test from "node:test";
import assert from "node:assert/strict";

import {
  createInputManager
} from "../assets/js/modalities/input-manager.js";

const wait = ms =>
  new Promise(resolve => setTimeout(resolve, ms));

function fixture(timeoutMs = 200) {
  const commands = [];

  let mode = "DEMO";
  let available = true;
  let accepted = true;

  const manager = createInputManager({
    getMode: () => mode,
    canAcquire: () => available,
    dispatch: code => {
      commands.push(code);
      return accepted;
    },
    timeoutMs
  });

  return {
    manager,
    commands,
    real: () => { mode = "REAL"; },
    deny: () => { available = false; },
    reject: () => { accepted = false; }
  };
}

test("Inicia con modalidad manual", () => {
  const f = fixture();

  assert.equal(f.manager.snapshot().owner, "manual");
  assert.equal(f.manager.isBusy(), false);
});

test("Vision obtiene autorizacion en DEMO", () => {
  const f = fixture();

  assert.ok(f.manager.acquire("vision"));
  assert.equal(f.manager.snapshot().owner, "vision");
  assert.deepEqual(f.commands, [11]);

  f.manager.release();
});

test("No permite modalidades simultaneas", () => {
  const f = fixture();

  f.manager.acquire("vision");

  assert.equal(f.manager.acquire("sensors"), null);
  assert.equal(f.manager.acquire("voice"), null);

  f.manager.release();
});

test("Modalidades auxiliares bloqueadas en REAL", () => {
  const f = fixture();

  f.real();

  assert.equal(f.manager.acquire("vision"), null);
  assert.deepEqual(f.commands, []);
});

test("Rechaza comandos de otra modalidad", () => {
  const f = fixture();

  const token = f.manager.acquire("vision");

  assert.equal(
    f.manager.submit("sensors", token, 1),
    false
  );

  assert.deepEqual(f.commands, [11]);

  f.manager.release();
});

test("Rechaza codigos desconocidos", () => {
  const f = fixture();

  const token = f.manager.acquire("vision");

  for (const code of [0, 12, 99, NaN, "1"]) {
    assert.equal(
      f.manager.submit("vision", token, code),
      false
    );
  }

  f.manager.release();
});

test("Cambio de movimiento ejecuta STOP primero", () => {
  const f = fixture();

  const token = f.manager.acquire("vision");

  assert.equal(
    f.manager.submit("vision", token, 1), true
  );

  assert.equal(
    f.manager.submit("vision", token, 4), true
  );

  assert.deepEqual(f.commands, [11, 1, 11, 4]);

  f.manager.release();
});

test("DETENER invalida la autorizacion anterior", () => {
  const f = fixture();

  const token = f.manager.acquire("vision");

  f.manager.submit("vision", token, 1);
  f.manager.submit("vision", token, 11);

  assert.equal(f.manager.isBusy(), false);

  assert.equal(
    f.manager.submit("vision", token, 1), false
  );

  assert.deepEqual(f.commands, [11, 1, 11]);
});

test("Una entrada caducada produce STOP", async () => {
  const f = fixture(30);

  const token = f.manager.acquire("vision");

  f.manager.submit("vision", token, 1);

  await wait(100);

  assert.equal(f.manager.isBusy(), false);
  assert.equal(f.commands.at(-1), 11);
});

test("Cambiar a REAL impide nuevos comandos", () => {
  const f = fixture();

  const token = f.manager.acquire("vision");

  f.manager.submit("vision", token, 1);

  f.real();

  assert.equal(
    f.manager.submit("vision", token, 2), false
  );

  assert.equal(f.manager.isBusy(), false);
  assert.deepEqual(f.commands, [11, 1]);
});

test("Respeta el bloqueo del controlador principal", () => {
  const f = fixture();

  f.deny();

  assert.equal(f.manager.acquire("voice"), null);
  assert.deepEqual(f.commands, []);
});

test("No adquiere control si el visor rechaza STOP", () => {
  const f = fixture();

  f.reject();

  assert.equal(f.manager.acquire("vision"), null);
  assert.equal(f.manager.isBusy(), false);
});

test("Una nueva modalidad invalida tokens anteriores", () => {
  const f = fixture();

  const first = f.manager.acquire("vision");

  f.manager.release();

  const second = f.manager.acquire("vision");

  assert.notEqual(first, second);

  assert.equal(
    f.manager.submit("vision", first, 1),
    false
  );

  f.manager.release();
});

test("Heartbeat no genera movimientos", () => {
  const f = fixture();
  const token = f.manager.acquire("vision");

  assert.equal(
    f.manager.heartbeat("vision", token),
    true
  );

  assert.deepEqual(f.commands, [11]);

  f.manager.release();
});

test("Heartbeat rechaza otra modalidad y tokens antiguos", () => {
  const f = fixture();
  const token = f.manager.acquire("vision");

  assert.equal(
    f.manager.heartbeat("sensors", token),
    false
  );

  f.manager.release();

  assert.equal(
    f.manager.heartbeat("vision", token),
    false
  );
});

test("Heartbeat sin nuevos fotogramas termina en STOP", async () => {
  const f = fixture(30);

  const token = f.manager.acquire("vision");

  f.manager.heartbeat("vision", token);

  await wait(100);

  assert.equal(f.manager.isBusy(), false);
  assert.equal(f.commands.at(-1), 11);
});

test("Heartbeat no autoriza entradas en REAL", () => {
  const f = fixture();

  const token = f.manager.acquire("vision");

  f.real();

  assert.equal(
    f.manager.heartbeat("vision", token),
    false
  );

  f.manager.release();
});

test("REAL descarta la entrada sostenida y el cambio directo hasta volver a neutro", () => {
  const commands = [];
  let stopping = false;
  const manager = createInputManager({
    getMode: () => "REAL",
    dispatch: () => assert.fail("Se invocó el visor DEMO"),
    real: {
      ready: () => true,
      permits: code => code <= 4,
      start(code) {
        if (stopping) return null;
        commands.push(code);
        return Promise.resolve(true);
      },
      stop() { stopping = true; commands.push(11); }
    }
  });
  const token = manager.acquire("vision");
  assert.equal(manager.acquire("sensors"), null);
  assert.equal(manager.submit("vision", token, 1), true);
  assert.equal(manager.submit("vision", token, 1), true);
  assert.equal(manager.submit("vision", token, 4), false);
  assert.deepEqual(commands, [1, 11]);
  manager.pause("vision", token);
  assert.equal(manager.submitVision(token, 4), "busy");
  assert.equal(manager.snapshot().activeCode, null);
  stopping = false;
  assert.equal(manager.submitVision(token, 4), "neutral");
  assert.deepEqual(commands, [1, 11, 11]);
  manager.pause("vision", token);
  stopping = false;
  manager.submit("vision", token, 4);
  assert.equal(commands.at(-1), 4);
  manager.pause("vision", token, { neutral: false });
  stopping = false;
  manager.submit("vision", token, 1);
  assert.equal(commands.at(-1), 11);
  manager.pause("vision", token, { neutral: true });
  manager.submit("vision", token, 1);
  assert.equal(commands.at(-1), 1);
  manager.release();
  assert.equal(manager.submit("vision", token, 1), false);
});

test("El watchdog de visión detiene a los 200 ms, conserva la modalidad y exige neutro", () => {
  let time = 0;
  let stopped = 0;
  const manager = createInputManager({
    getMode: () => "REAL",
    dispatch: assert.fail,
    now: () => time,
    real: {
      ready: () => true, permits: () => true,
      start: () => new Promise(() => {}),
      stop() { stopped++; }
    }
  });
  const token = manager.acquire("vision");
  time = 205;
  assert.equal(manager.heartbeat("vision", token), true);
  assert.equal(stopped, 0);
  assert.equal(manager.submitVision(token, 1), "started");
  time += 200;
  assert.equal(manager.heartbeat("vision", token), true);
  assert.equal(stopped, 1);
  assert.equal(manager.snapshot().owner, "vision");
  assert.equal(manager.snapshot().activeCode, null);
  assert.equal(manager.submitVision(token, 1), "neutral");
  manager.pause("vision", token, { neutral: true });
  assert.equal(manager.submitVision(token, 1), "started");
  manager.release();
});

test("REAL detiene al perder la autorización o el heartbeat", async () => {
  let ready = true;
  let stops = 0;
  const manager = createInputManager({
    getMode: () => "REAL",
    dispatch: () => assert.fail("Se invocó el visor DEMO"),
    timeoutMs: 30,
    real: {
      ready: () => ready,
      permits: () => true,
      start: () => Promise.resolve(true),
      stop() { stops++; }
    }
  });
  const token = manager.acquire("sensors");
  manager.submit("sensors", token, 1);
  ready = false;
  assert.equal(manager.heartbeat("sensors", token), false);
  assert.equal(stops, 1);
  assert.equal(manager.acquire("sensors"), null);
  ready = true;
  manager.submit("sensors", manager.acquire("sensors"), 1);
  await wait(100);
  assert.equal(manager.snapshot().owner, "manual");
  assert.equal(stops, 2);
});
