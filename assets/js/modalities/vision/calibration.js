import { CONFIG } from "./config.js";
import { HAND_NAMES, SIDES } from "./hand-observation.js";
import { GESTURES } from "./gesture-engine.js";

export function palmVector(landmarks, aspect = 1, mirrored = true) {
  return screenVector(landmarks[0], landmarks[9], aspect, mirrored);
}

export function screenVector(from, to, aspect, mirrored) {
  const x = (to.x - from.x) * aspect * (mirrored ? -1 : 1);
  const y = to.y - from.y;
  const z = ((to.z ?? 0) - (from.z ?? 0)) * aspect;
  const length = Math.hypot(x, y, z);
  const angle = Math.hypot(x, y) > 1e-6 ? Math.atan2(x, -y) * 180 / Math.PI : null;
  return { x, y, z, length, angle };
}

export function tiltFromNeutral(angle, neutral) {
  return ((angle - neutral + 540) % 360) - 180;
}

export function tiltWithHysteresis(delta, previous, config = CONFIG.gesture) {
  if (delta >= config.enterDegrees || (previous === 1 && delta > config.deadZoneDegrees)) return 1;
  if (delta <= -config.enterDegrees || (previous === -1 && delta < -config.deadZoneDegrees)) return -1;
  return 0;
}

export class NeutralCalibration {
  reference = null;
  collecting = false;

  constructor(options = CONFIG.calibration) {
    this.options = options;
    this.reset();
  }

  reset() {
    this.reference = null;
    this.collecting = false;
    this.clearSamples();
    this.feedback = null;
  }

  clearSamples() {
    this.samples = [];
    this.since = null;
    if (this.collecting) this.feedback = "Esperando ambos índices verticales";
  }

  begin() {
    this.reset();
    this.collecting = true;
    this.feedback = "Esperando ambos índices verticales";
  }

  observe(states, now, ambiguous = false) {
    if (!this.collecting) return this.reference;
    const sample = SIDES.map(side => states[side]?.vector?.angle);
    const invalidSide = SIDES.find((side, index) =>
      states[side]?.gesture !== GESTURES.INDEX || !Number.isFinite(sample[index]) ||
      Math.abs(sample[index]) > this.options.maxNeutralDegrees
    );
    if (ambiguous || invalidSide) {
      this.clearSamples();
      const label = HAND_NAMES[invalidSide];
      if (ambiguous) this.feedback = "Captura reiniciada por detección ambigua";
      else if (!states[invalidSide]) this.feedback = "Falta la mano " + label;
      else if (states[invalidSide].gesture !== GESTURES.INDEX) this.feedback = "Falta el índice extendido en la mano " + label;
      else this.feedback = "Palma " + label + " fuera de ±" + this.options.maxNeutralDegrees + "°";
      return null;
    }

    const drifted = this.samples.length && sample.some((angle, index) =>
      Math.abs(angle - this.samples[0][index]) > this.options.maxDriftDegrees
    );
    if (drifted) this.clearSamples();

    this.since ??= now;
    this.samples.push(sample);
    this.feedback = drifted ? "Captura reiniciada por movimiento de la palma" : "Capturando pose neutral";
    if (now - this.since < this.options.durationMs || this.samples.length < this.options.minimumSamples) return null;

    this.reference = Object.fromEntries(SIDES.map((side, index) => [
      side, this.samples.reduce((sum, entry) => sum + entry[index], 0) / this.samples.length
    ]));
    this.collecting = false;
    this.clearSamples();
    this.feedback = "Referencia guardada para ambas manos";
    return this.reference;
  }
}

