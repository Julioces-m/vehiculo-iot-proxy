import { CONFIG } from "./config.js";
import { GESTURES, isNeutralPose } from "./gesture-engine.js";
import { HAND_NAMES, SIDES } from "./hand-observation.js";

const FINGERS = { index: "Índice", middle: "Medio", ring: "Anular", pinky: "Meñique" };
const FINGER_STATES = { extended: "extendido", curled: "flexionado", uncertain: "incierto" };
const GESTURE_LABELS = {
  OPEN_PALM: "Palma abierta", PINCH: "Pinza", INDEX: "Índice extendido",
  V_SIGN: "V", FIST: "Puño", UNKNOWN: "Sin clasificar"
};

const number = (value, decimals = 1) => Number.isFinite(value) ? value.toFixed(decimals) : "—";
const angle = value => Number.isFinite(value) ? number(value) + "°" : "—";

function handLines({ side, rawSide, score, points, outsideFrame, issue, state }, index, decision) {
  const eligible = issue === null;
  const commands = eligible
    ? decision?.candidates.filter(candidate => candidate.side === side).map(candidate => candidate.command) ?? []
    : [];
  const candidate = eligible && state?.gesture === GESTURES.FIST ? "DETENER (vía preventiva)"
    : commands.join(" / ") || "—";
  const lines = [
    "Detección " + (index + 1) + " · mano " + (HAND_NAMES[side] ?? "incierta"),
    "Lateralidad del modelo: " + (rawSide ?? "—") + " · confianza " + number(score, 3),
    "Puntos de imagen: " + points + " · fuera de cuadro: " + (outsideFrame ?? "—") +
      " · geometría: " + (state?.geometrySource ?? "—"),
    "Gesto: " + (isNeutralPose(state) ? "Neutral" : GESTURE_LABELS[state?.gesture] ?? "—"),
    "Candidato de la mano: " + candidate
  ];
  if (issue) lines.push("Motivo de descarte: " + issue);
  if (!state) return lines;

  lines.push(
    "Motivo de la pose: " + state.reason,
    "Dirección del índice 5–8: " + angle(state.indexAngle) +
      " · eje de palma 0–9: " + angle(state.vector?.angle) + " · zona: " + (state.tilt ?? "sin referencia")
  );
  const geometry = state.geometry;
  if (!geometry.valid) return lines;
  const ratio = geometry.thumbIndexRatio;
  const limit = state.gesture === GESTURES.PINCH ? CONFIG.gesture.pinchExit : CONFIG.gesture.pinchEnter;
  lines.push("Distancia pulgar–índice (4–8 / 0–9): " + number(ratio, 3),
    "Pulgar: " + (ratio <= limit ? "en rango de proximidad" : "fuera de rango de proximidad") +
      " · MCP/IP " + angle(geometry.thumb.angle) + " / " + angle(geometry.thumb.distalAngle));
  for (const [name, { state: fingerState, angle: angleAtPip, distalAngle }] of Object.entries(geometry.fingers)) {
    lines.push(FINGERS[name] + ": " + FINGER_STATES[fingerState] +
      " · PIP/DIP " + angle(angleAtPip) + " / " + angle(distalAngle));
  }
  return lines;
}

export function describeGestureDiagnostics({ observation, session, calibration, running }) {
  const decision = observation ? session.lastDecision : null;
  const observations = observation?.observations ?? [];
  const reference = calibration.reference;
  const lastStop = session.lastStop;
  const labels = [
    "Modo " + session.controlMode + " · " + session.mode + " · cámara " + (running ? "activa" : "cerrada"),
    "Vista: " + (CONFIG.camera.mirroredPreview ? "espejo" : "directa") + " · inferencia con imagen sin espejo",
    "Umbral de lateralidad: " + CONFIG.mediapipe.handednessConfidence,
    "Calibración: " + (reference ? "lista" : calibration.collecting ? "en curso" : "pendiente") +
      (calibration.feedback ? " · " + calibration.feedback : ""),
    "Referencia 0–9: izquierda " + angle(reference?.Left) + " · derecha " + angle(reference?.Right),
    "Muestras de calibración: " + (calibration.collecting ? calibration.samples.length : "—"),
    "Fotograma anterior: " + (Number.isFinite(decision?.frameGapMs) ? number(decision.frameGapMs, 0) + " ms" : "—"),
    ""
  ];
  for (const [index, hand] of observations.entries()) {
    labels.push(...handLines(hand, index, decision), "");
  }
  for (const side of SIDES) {
    if (!observations.some(hand => hand.side === side && !hand.issue)) {
      labels.push("Mano " + HAND_NAMES[side] + ": sin detección aceptada");
    }
  }
  labels.push(
    "",
    "Seguimiento: " + (decision?.tracking ?? "Sin fotograma para evaluar"),
    "Candidato global: " + (decision?.command ?? "—"),
    "Estabilidad: " + (session.armed || decision?.stabilityMs ? number(decision?.stabilityMs ?? 0, 0) + " / " +
      CONFIG.safety.activationMs + " ms" : "sin evaluación armada"),
    "Tiempo de señal inválida: " + number(decision?.invalidMs ?? 0, 0) + " / " + CONFIG.safety.safetyTimeoutMs + " ms",
    "Motivo de ambigüedad: " + (decision?.ambiguity.join(" · ") || "—"),
    "Decisión del controlador: " + (decision?.result ?? "—"),
    "Último STOP: " + (lastStop ? lastStop.reason + (lastStop.detail ? " · " + lastStop.detail : "") : "—")
  );
  const signature = JSON.stringify([
    running, session.mode, calibration.collecting, Boolean(reference),
    observations.map(({ side, issue, state }) => [side, issue, state?.gesture, state?.tilt]),
    decision?.command, decision?.ambiguity, decision?.result, lastStop
  ]);
  return { text: labels.join("\n"), signature, activeIssue: Boolean(decision?.ambiguity.length), lastStop };
}

export class GestureDiagnosticHistory {
  recent = [];
  current = null;
  incident = null;
  lastStop = null;
  #ignoredStop = null;

  record(snapshot) {
    if (this.current && this.current.signature !== snapshot.signature) {
      this.recent.push(this.current);
      if (this.recent.length > 5) this.recent.shift();
    }
    if (snapshot.activeIssue && snapshot.signature !== this.current?.signature) this.incident = snapshot;
    if (snapshot.lastStop && snapshot.lastStop !== this.#ignoredStop &&
        snapshot.lastStop !== this.lastStop?.lastStop) this.lastStop = snapshot;
    this.current = snapshot;
  }

  clear(lastStop = null) {
    this.#ignoredStop = lastStop;
    this.recent = [];
    this.incident = null;
    this.lastStop = null;
    this.current = null;
  }

  exportText() {
    const sections = [];
    if (this.current) sections.push("FOTOGRAMA ACTUAL\n" + this.current.text);
    if (this.lastStop && this.lastStop !== this.current) sections.push("CONTEXTO DEL ÚLTIMO STOP\n" + this.lastStop.text);
    if (this.incident && this.incident !== this.current && this.incident !== this.lastStop) {
      sections.push("ÚLTIMA TRANSICIÓN CON INCIDENCIA\n" + this.incident.text);
    }
    for (const [index, entry] of this.recent.entries()) {
      if (entry === this.incident || entry === this.lastStop) continue;
      sections.push("TRANSICIÓN RECIENTE " + (index + 1) + "\n" + entry.text);
    }
    return sections.join("\n\n");
  }
}

