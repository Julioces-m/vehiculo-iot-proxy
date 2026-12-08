import test from "node:test";
import assert from "node:assert/strict";
import { CommandController } from "../../assets/js/modalities/vision/command-controller.js";
import { GESTURES } from "../../assets/js/modalities/vision/gesture-engine.js";

test("no activa una orden antes de 250 ms", () => {
  const controller = new CommandController();

  const first = controller.update({
    candidateCommand: "AVANZAR",
    now: 0
  });

  const second = controller.update({
    candidateCommand: "AVANZAR",
    now: 249
  });

  assert.equal(first.type, "IDLE");
  assert.equal(second.type, "IDLE");
  assert.equal(controller.getState().activeCommand, null);
});

test("activa una orden después de 250 ms estables", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });

  const result = controller.update({
    candidateCommand: "AVANZAR",
    now: 250
  });

  assert.equal(result.type, "COMMAND");
  assert.equal(result.command, "AVANZAR");
});

test("reinicia la estabilidad cuando cambia la orden", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "RETROCEDER", now: 200 });

  const result = controller.update({
    candidateCommand: "RETROCEDER",
    now: 449
  });

  assert.notEqual(result.type, "COMMAND");
});

test("un puño genera STOP inmediato", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "AVANZAR", now: 250 });

  const result = controller.update({
    leftGesture: GESTURES.FIST,
    now: 251
  });

  assert.equal(result.type, "STOP");
  assert.equal(result.command, "STOP");
  assert.equal(controller.getState().activeCommand, null);
});

test("el botón STOP tiene prioridad inmediata", () => {
  const controller = new CommandController();

  const result = controller.update({
    candidateCommand: "AVANZAR",
    stopPressed: true,
    now: 0
  });

  assert.equal(result.type, "STOP");
  assert.equal(result.reason, "STOP_BUTTON");
});

test("la pérdida de seguimiento durante 200 ms genera STOP", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "AVANZAR", now: 250 });

  const waiting = controller.update({
    trackingValid: false,
    now: 251
  });

  const stopped = controller.update({
    trackingValid: false,
    now: 451
  });

  assert.equal(waiting.type, "HOLD");
  assert.equal(stopped.type, "STOP");
  assert.equal(stopped.reason, "TRACKING_LOST");
});

test("un gesto ambiguo durante 200 ms genera STOP", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "AVANZAR", now: 250 });

  controller.update({ ambiguous: true, now: 251 });

  const result = controller.update({
    ambiguous: true,
    now: 451
  });

  assert.equal(result.type, "STOP");
  assert.equal(result.reason, "AMBIGUOUS_GESTURE");
});

test("no repite STOP en cada actualización", () => {
  const controller = new CommandController();

  const first = controller.update({
    stopPressed: true,
    now: 0
  });

  const second = controller.update({
    stopPressed: true,
    now: 20
  });

  assert.equal(first.type, "STOP");
  assert.equal(second.type, "IDLE");
});

test("reset limpia el estado interno", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });

  const result = controller.reset();

  assert.equal(result.type, "IDLE");
  assert.equal(controller.getState().activeCommand, null);
  assert.equal(controller.getState().pendingCommand, null);
});

test("la ausencia de una orden activa durante 200 ms genera STOP", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "AVANZAR", now: 250 });

  const waiting = controller.update({
    candidateCommand: null,
    now: 251
  });

  const stopped = controller.update({
    candidateCommand: null,
    now: 451
  });

  assert.equal(waiting.type, "HOLD");
  assert.equal(stopped.type, "STOP");
  assert.equal(stopped.reason, "NO_COMMAND");
});

test("al cambiar de dirección desactiva la orden anterior", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "AVANZAR", now: 250 });

  const changing = controller.update({
    candidateCommand: "RETROCEDER",
    now: 251
  });

  assert.equal(changing.type, "IDLE");
  assert.equal(changing.command, null);
  assert.equal(controller.getState().activeCommand, null);

  const waiting = controller.update({
    candidateCommand: "RETROCEDER",
    now: 500
  });

  assert.equal(waiting.type, "IDLE");

  const activated = controller.update({
    candidateCommand: "RETROCEDER",
    now: 501
  });

  assert.equal(activated.type, "COMMAND");
  assert.equal(activated.command, "RETROCEDER");
});

test("STOP manual bloquea las órdenes hasta reanudar", () => {
  const controller = new CommandController();

  const stopped = controller.manualStop();

  assert.equal(stopped.type, "STOP");
  assert.equal(controller.getState().manualStopLatched, true);

  const blocked = controller.update({
    candidateCommand: "AVANZAR",
    now: 10
  });

  assert.equal(blocked.type, "IDLE");
  assert.equal(blocked.reason, "MANUAL_STOP_LATCHED");

  controller.resume();

  controller.update({
    candidateCommand: "AVANZAR",
    now: 11
  });

  const activated = controller.update({
    candidateCommand: "AVANZAR",
    now: 261
  });

  assert.equal(activated.type, "COMMAND");
  assert.equal(activated.command, "AVANZAR");
});

test("rechaza timestamps que retroceden", () => {
  const controller = new CommandController();

  controller.update({
    candidateCommand: null,
    now: 100
  });

  assert.throws(
    () => controller.update({
      candidateCommand: null,
      now: 99
    }),
    /timestamp no puede retroceder/
  );
});

test("una nueva orden cancela el temporizador de ausencia de orden", () => {
  const controller = new CommandController();

  controller.update({ candidateCommand: "AVANZAR", now: 0 });
  controller.update({ candidateCommand: "AVANZAR", now: 250 });

  controller.update({ candidateCommand: null, now: 251 });
  controller.update({ candidateCommand: null, now: 300 });

  assert.equal(controller.getState().noCommandSince, 251);

  controller.update({
    candidateCommand: "RETROCEDER",
    now: 301
  });

  assert.equal(controller.getState().noCommandSince, null);
  assert.equal(controller.getState().activeCommand, null);
});
