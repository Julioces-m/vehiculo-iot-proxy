import { GESTURES, isNeutralPose } from "./gesture-engine.js";
import { HAND_NAMES, SIDES } from "./hand-observation.js";

export const CATALOG = Object.freeze([
  { id: 1, command: "AVANZAR", side: "Right", gesture: GESTURES.OPEN_PALM, label: "Palma derecha abierta" },
  { id: 2, command: "RETROCEDER", side: "Right", gesture: GESTURES.PINCH, label: "Pinza derecha" },
  { id: 3, command: "IZQUIERDA", side: "Left", gesture: GESTURES.OPEN_PALM, label: "Palma izquierda abierta" },
  { id: 4, command: "DERECHA", side: "Left", gesture: GESTURES.PINCH, label: "Pinza izquierda" },
  { id: 5, command: "SUBIR_BRAZO", side: "Right", gesture: GESTURES.INDEX, tilt: 1, label: "Índice derecho inclinado hacia la derecha de la pantalla" },
  { id: 6, command: "BAJAR_BRAZO", side: "Right", gesture: GESTURES.INDEX, tilt: -1, label: "Índice derecho inclinado hacia la izquierda de la pantalla" },
  { id: 7, command: "ABRIR_PALA", side: "Left", gesture: GESTURES.INDEX, tilt: -1, label: "Índice izquierdo inclinado hacia la izquierda de la pantalla" },
  { id: 8, command: "CERRAR_PALA", side: "Left", gesture: GESTURES.INDEX, tilt: 1, label: "Índice izquierdo inclinado hacia la derecha de la pantalla" },
  { id: 9, command: "LUZ", side: "Right", gesture: GESTURES.V_SIGN, label: "V derecha" },
  { id: 10, command: "SONIDO", side: "Left", gesture: GESTURES.V_SIGN, label: "V izquierda" },
  { id: 11, command: "DETENER", label: "Ambos puños o botón STOP" }
].map(Object.freeze));

export function mapGesturesToCommand(states = {}, catalog = CATALOG) {
  const detected = SIDES.filter(side => states[side]);
  const matches = catalog.filter(({ side, gesture, tilt, command }) =>
    detected.includes(side) && Object.values(GESTURES).includes(gesture) &&
    !isNeutralPose(states[side]) &&
    gesture !== GESTURES.FIST && gesture !== GESTURES.UNKNOWN &&
    command !== "DETENER" && command !== "STOP" && states[side]?.gesture === gesture &&
    (tilt === undefined || states[side]?.tilt === tilt)
  );
  const ambiguityReasons = detected.filter(side => states[side].gesture === GESTURES.UNKNOWN)
    .map(side => "Mano " + HAND_NAMES[side] + ": " + (states[side].reason ?? "Gesto sin clasificar"));
  const candidates = matches.map(({ side, command }) => ({ side, command }));
  if (candidates.length > 1) {
    ambiguityReasons.push("Órdenes simultáneas: " + candidates.map(({ side, command }) =>
      command + " (" + HAND_NAMES[side] + ")").join(" y "));
  }
  const ambiguous = ambiguityReasons.length > 0;
  const match = ambiguous ? null : matches[0];
  return {
    candidateCommand: match?.command ?? null,
    sourceSide: match?.side ?? null,
    trackingValid: detected.length > 0,
    ambiguous,
    ambiguityReasons,
    candidates,
    leftGesture: states.Left?.gesture ?? GESTURES.UNKNOWN,
    rightGesture: states.Right?.gesture ?? GESTURES.UNKNOWN
  };
}

