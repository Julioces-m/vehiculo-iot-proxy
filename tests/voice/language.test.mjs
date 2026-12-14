import { readFile } from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
import { localProposal, isVoiceStop, resolveVoiceInstruction } from "../../assets/js/modalities/voice/config.js";
import { Conversation } from "../../assets/js/modalities/voice/conversation.js";
import { WakeWordManager } from "../../assets/js/modalities/voice/wake-word-manager.js";

const catalog = JSON.parse(await readFile(new URL("../../assets/js/modalities/voice/catalogo.json", import.meta.url)));
test("Reglas locales en español de México cubren todo el catálogo", () => {
  const phrases = [
    "Excavadora, avanza", "Da marcha atrás", "Gira hacia lo contrario de derecha",
    "Gira hacia lo contrario de izquierda", "Levanta el brazo", "Baja el brazo",
    "Abre el cucharón", "Cierra la pala", "Prende las luces", "Activa el sonido", "Cancela todo"
  ];
  phrases.forEach((phrase, i) => {
    assert.equal(localProposal(phrase, catalog).codigo, catalog[i].nombre);
  });
  assert.equal(localProposal("Retrocede un poco", catalog).duracion_ms, 500);
  assert.equal(localProposal("Muévete hacia adelante durante un segundo", catalog).duracion_ms, 1000);
});

test("Reglas locales bloquean negaciones, conflictos y duraciones excesivas", () => {
  for (const phrase of ["No avances", "Evita avanzar", "avanza, retrocede", "gira izquierda o derecha",
    "avanza durante 2000 ms", "avanza retrocede"]) {
    assert.throws(() => localProposal(phrase, catalog), error => error.unsafe);
    assert.equal(isVoiceStop(phrase), false);
  }
  for (const phrase of ["Detente", "Alto", "Para", "Cancela todo", "¡Excavadora, detente por favor!"]) {
    assert.equal(isVoiceStop(phrase), true);
  }
});

test("Las reglas locales omiten la IA y el respaldo rechaza una transcripción cambiada", async () => {
  const local = await resolveVoiceInstruction({text: "Da marcha atrás"}, catalog, assert.fail);
  assert.equal(local.codigo, "RETROCEDER");
  await assert.rejects(resolveVoiceInstruction({text: "No avances"}, catalog, assert.fail), /negativa/);
  await assert.rejects(resolveVoiceInstruction({text: "Maniobra lenta"}, catalog,
    () => ({transcripcion: "avanza", codigo: "AVANZAR"})), /cambió/);
  const unknown = { valido: true, codigo: "AVANZAR", transcripcion: "Desplázate al frente", duracion_ms: 500 };
  assert.deepEqual(await resolveVoiceInstruction({text: unknown.transcripcion}, catalog, () => unknown), unknown);
});

test("Un reconocedor duplicado o abortado no vuelve a entregar una orden", () => {
  const finals = [];
  const recognition = new WakeWordManager({
    Recognition: class { start() {} abort() {} },
    final: text => finals.push(text), interim() {}, report() {}, failed: assert.fail
  });
  recognition.start("local");
  const recognizer = recognition.recognition;
  const result = Object.assign([{transcript: "Excavadora, avanza"}], {isFinal: true});
  const replay = {resultIndex: 0, results: [result, result]};
  recognizer.onresult(replay);
  recognizer.onresult(replay);
  recognition.stop();
  recognizer.onresult(replay);
  assert.deepEqual(finals, ["Excavadora, avanza"]);
});

test("DETENER interrumpe una interpretación pendiente sin activación ni confirmación", async () => {
  let finish;
  let stops = 0;
  const command = { mode: "local", stop() { stops++; return true; }, disarm() {} };
  const conversation = new Conversation({
    propose: () => new Promise(resolve => { finish = resolve; }), command,
    recognition: { pause() {}, resume() {}, stop() {} }, audio: { cancelSegment() {} },
    speech: { cancel() {}, speak() {} }, chat() {}, show() {}, canSuggest: () => true
  });
  conversation.start("Excavadora", true);
  const pending = conversation.receive("Excavadora, instrucción");
  await conversation.receive("Cancela todo");
  assert.equal(stops, 1);
  finish({ proposal: { codigo: "AVANZAR" } });
  await pending;
  assert.equal(conversation.proposal, null);
  conversation.end();
});
