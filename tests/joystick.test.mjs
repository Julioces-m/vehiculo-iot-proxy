import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { joystickPosition } from "../assets/js/joystick-input.js";
import { createJoystickMotion } from "../assets/js/joystick-motion.js";

function fixture({ initiallyLatched, codes = new Set([1, 2, 4, 11]) } = {}) {
  const commands = [];
  const remembered = [];
  const messages = [];
  const motor = createJoystickMotion({
    initiallyLatched,
    permits: code => codes.has(code),
    changed: (_, message) => messages.push(message),
    remember: value => remembered.push(value),
    send(code) {
      return new Promise(resolve => commands.push({ code, resolve }));
    }
  });
  const ack = (index, timestamp) => commands[index].resolve({ confirmed: true, timestamp });
  return { motor, commands, codes, remembered, messages, ack, calls: () => commands.map(row => row.code) };
}

test("Zona muerta configurable, ejes, diagonales y recorrido acotado", () => {
  assert.equal(joystickPosition(.15, .15, .22).code, undefined);
  assert.equal(joystickPosition(.15, .15, .19).code, 2);
  assert.equal(joystickPosition(0, -.6, .22).code, 1);
  assert.equal(joystickPosition(-.6, .2, .22).code, 3);
  assert.deepEqual(joystickPosition(2, 0, .22), { x: 1, y: 0, code: 4 });
});

test("No duplica una dirección y emite un único DETENER en neutral y liberación", async () => {
  const rig = fixture();
  const { motor, calls, ack, remembered } = rig;
  assert.ok(motor.begin());
  motor.aim(undefined);
  assert.deepEqual(calls(), []);
  motor.aim(1);
  motor.aim(1);
  motor.aim(1);
  assert.deepEqual(calls(), [1]);
  ack(0);
  await setImmediate();
  motor.aim(1);
  motor.aim(undefined);
  motor.interrupt();
  motor.interrupt();
  assert.deepEqual(calls(), [1, 11]);
  ack(1);
  await setImmediate();
  assert.equal(motor.snapshot().latched, false);
  assert.deepEqual(remembered, [true, true, false]);
});

test("El giro espera DETENER y toma únicamente la última dirección durante una orden pendiente", async () => {
  const { motor, commands, calls, ack } = fixture();
  motor.begin();
  motor.aim(1);
  motor.aim(2);
  motor.aim(4);
  motor.aim(4);
  assert.deepEqual(calls(), [1, 11]);
  ack(1, "2026-12-01T10:00:02Z");
  await setImmediate();
  assert.deepEqual(calls(), [1, 11]);
  commands[0].resolve({ interrupted: true });
  await setImmediate();
  assert.deepEqual(calls(), [1, 11, 4]);
  ack(2, "2026-12-01T10:00:02.5Z");
  motor.interrupt();
  ack(3, "2026-12-01T10:00:03Z");
  await setImmediate();
  assert.deepEqual(calls(), [1, 11, 4, 11]);
});

test("Una confirmación tardía de movimiento tras DETENER deja el mando enclavado", async () => {
  const { motor, calls, ack } = fixture();
  motor.begin();
  motor.aim(1);
  motor.aim(4);
  ack(1, "2026-12-01T10:00:01Z");
  ack(0, "2026-12-01T10:00:02Z");
  await setImmediate();
  assert.equal(motor.begin(), false);
  assert.deepEqual(calls(), [1, 11]);
  const rearm = motor.emergencyStop();
  ack(2);
  await rearm;
  assert.ok(motor.begin());
  assert.deepEqual(calls(), [1, 11, 11]);
});

test("Un error de conexión dispara una sola parada y requiere rearme explícito", async () => {
  const { motor, commands, calls, remembered, ack } = fixture();
  motor.begin();
  motor.aim(1);
  commands[0].resolve({});
  await setImmediate();
  assert.deepEqual(calls(), [1, 11]);
  commands[1].resolve({});
  await setImmediate();
  assert.equal(remembered.at(-1), true);
  assert.equal(motor.snapshot().latched, true);
  assert.equal(motor.begin(), false);
  motor.interrupt();
  assert.deepEqual(calls(), [1, 11]);
  const rearm = motor.emergencyStop();
  ack(2);
  await rearm;
  assert.equal(remembered.at(-1), false);
  assert.ok(motor.begin());
  assert.deepEqual(calls(), [1, 11, 11]);
});

test("Un permiso ausente no envía la dirección o impide iniciar sin DETENER", () => {
  const { motor, codes, calls } = fixture();
  assert.ok(motor.begin());
  motor.aim(3);
  assert.deepEqual(calls(), []);
  motor.interrupt();
  codes.delete(11);
  assert.equal(motor.begin(), false);
  assert.deepEqual(calls(), []);
});

test("Cancelar mientras se espera parada invalida cualquier nueva dirección", async () => {
  const { motor, commands, calls, ack } = fixture();
  motor.begin();
  motor.aim(1);
  motor.aim(4);
  motor.interrupt();
  motor.aim(2);
  commands[0].resolve({ interrupted: true });
  ack(1);
  await setImmediate();
  assert.deepEqual(calls(), [1, 11]);
  assert.equal(motor.snapshot().latched, false);
  assert.ok(motor.begin());
  assert.deepEqual(calls(), [1, 11]);
});
