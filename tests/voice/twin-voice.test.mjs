import test from "node:test";
import assert from "node:assert/strict";

import {
  createInputManager
} from "../../assets/js/modalities/input-manager.js";

import {
  TwinVoiceCommand
} from "../../assets/js/modalities/voice/twin-voice-command.js";

function setup(initialMode = "DEMO", real) {
  const calls = [];
  let mode = initialMode;

  const manager = createInputManager({
    getMode: () => mode,
    real,
    dispatch(code) {
      calls.push(code);
      return true;
    }
  });

  const controller = new TwinVoiceCommand({
    manager,

    catalog: () => [
      { codigo: 1, nombre: "AVANZAR" },
      { codigo: 11, nombre: "DETENER" }
    ],

    update() {},
    log() {}
  });

  const propose = () => controller.interpret(async () => ({
    valido: true,
    codigo: "AVANZAR",
    transcripcion: "avanza",
    duracion_ms: 500
  }));

  return {
    calls,
    manager,
    controller,
    propose,
    setMode(value) { mode = value; }
  };
}

test("Voz no mueve sin confirmacion", async () => {
  const env = setup();

  await env.propose();

  assert.deepEqual(env.calls, []);

  env.controller.disarm();
});

test("Confirmacion genera movimiento virtual", async () => {
  const env = setup();

  try {
    await env.propose();

    assert.equal(
      await env.controller.confirm(),
      true
    );

    assert.deepEqual(env.calls, [11, 1]);

    assert.equal(
      env.manager.snapshot().owner,
      "voice"
    );

  } finally {
    env.controller.disarm();
  }
});

test("Voz bloqueada en REAL", async () => {
  const env = setup("REAL");

  await env.propose();

  assert.equal(
    await env.controller.confirm(),
    false
  );

  assert.deepEqual(env.calls, []);
});

test("Voz REAL espera confirmación individual y el resultado del pulso", async () => {
  const calls = [];
  let finish;
  const pulse = new Promise(resolve => { finish = resolve; });
  const env = setup("REAL", {
    ready: () => true,
    permits: () => true,
    start(code, duration) {
      calls.push([code, duration]);
      return pulse;
    },
    stop() {},
    emergencyStop: () => true
  });
  assert.equal(env.controller.setMode("remote"), true);
  await env.propose();
  assert.deepEqual(calls, []);
  const confirmation = env.controller.confirm();
  assert.equal(await env.controller.confirm(), false);
  assert.deepEqual(calls, [[1, 500]]);
  finish(true);
  assert.equal(await confirmation, true);
  assert.equal(env.manager.isBusy(), false);
});

test("STOP libera la modalidad de voz", async () => {
  const env = setup();

  try {
    await env.propose();
    await env.controller.confirm();
    await env.controller.stop();

    assert.deepEqual(env.calls, [11, 1, 11]);

    assert.equal(
      env.manager.snapshot().owner,
      "manual"
    );
  } finally {
    env.controller.disarm();
  }
});

test("No admite confirmacion duplicada", async () => {
  const env = setup();

  try {
    await env.propose();

    assert.equal(
      await env.controller.confirm(),
      true
    );

    assert.equal(
      await env.controller.confirm(),
      false
    );

    assert.equal(
      env.calls.filter(code => code === 1).length,
      1
    );
  } finally {
    env.controller.disarm();
  }
});

test("Una propuesta cancelada no se ejecuta", async () => {
  const env = setup();

  await env.propose();

  env.controller.disarm();

  assert.equal(
    await env.controller.confirm(),
    false
  );

  assert.deepEqual(env.calls, []);
});

test("Finalizar la duracion detiene el gemelo", async () => {
  const env = setup();

  try {
    await env.propose();
    await env.controller.confirm();

    await new Promise(resolve =>
      setTimeout(resolve, 650)
    );

    assert.deepEqual(env.calls, [11, 1, 11]);

    assert.equal(
      env.manager.snapshot().owner,
      "manual"
    );
  } finally {
    env.controller.disarm();
  }
});
