const pageHost = globalThis.location?.hostname;

export const DEFAULTS = Object.freeze({
  api: "https://excavadora-iot-backend-bridge.vercel.app",
  ws: "wss://excavadora-iot-backend-bridge.vercel.app/api/ws",
  ai: pageHost === "julioces-m.github.io" ? "https://52.202.106.94/practica-5-3-ai" :
    ["127.0.0.1", "localhost", "[::1]"].includes(pageHost) ? "http://127.0.0.1:8001" : "",
  vehicle: 1,
  company: null,
  provider: "gemini",
});

// La sesión de monitoreo es independiente de la habilitación para movimientos.
export const REMOTE_CONTRACT_VERIFIED = true;
export const MAX_AUDIO_MS = 8000;
export const MAX_AUDIO_BYTES = 2_000_000;
export const STATES = Object.freeze({
  IDLE: "DESARMADO", RECORDING: "GRABANDO", THINKING: "INTERPRETANDO",
  PROPOSAL: "PROPUESTA", CONFIRMED: "CONFIRMADO", ERROR: "ERROR",
});

export function normalize(value) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");
}

const STOP_WORDS = new Set(["detente", "deten", "deten todo", "alto", "stop", "detener",
  "para", "parate", "para todo", "quedate quieta", "cancela todo", "deten el vehiculo"]);

export function voicePhrase(text) {
  return normalize(text).replace(/[^\p{L}\p{N}\s-]/gu, " ").replace(/\s+/g, " ").trim()
    .replace(/^excavadora(?: |$)/, "").replace(/^por favor /, "").replace(/ por favor$/, "");
}

export function isVoiceStop(text) {
  return STOP_WORDS.has(voicePhrase(text));
}

export function isUnsafeInstruction(text) {
  const phrase = voicePhrase(text).replace(/(?:lo )?contrario de (?:la )?(izquierda|derecha)/g, "$1");
  const actions = phrase.match(/\b(avanza|retrocede|gira|sube|baja|abre|cierra|prende|enciende|activa|detente)\b/g);
  return /\b(no|nunca|jamas|tampoco|despues|luego|pero|aunque|o|y|ni|sin|evita|impide|prohibido)\b/u.test(phrase) ||
    (actions?.length ?? 0) > 1 ||
    /\p{L}\s*[,;.]\s*\p{L}/u.test(normalize(text)
      .replace(/^excavadora\s*,/u, "").replace(/,\s*por favor/u, ""));
}

export function localProposal(text, catalog) {
  let phrase = voicePhrase(text);
  const match = / (?:por|durante) (\d{1,5} (?:ms|milisegundos)|medio segundo|(?:1|un) segundo)$/.exec(phrase);
  const duration = match ? (
    match[1] === "medio segundo" ? 500 : /^(1|un) segundo$/.test(match[1]) ? 1000 : Number.parseInt(match[1], 10)
  ) : 500;
  if (match) phrase = phrase.slice(0, match.index);
  if (isUnsafeInstruction(phrase) || /\b(?:por|durante) (?:\d|un\b|medio\b|dos\b|tres\b|diez\b)/.test(phrase) ||
      duration < 500 || duration > 1000) {
    const error = new Error("La instrucción es negativa, ambigua o excede el tiempo permitido.");
    error.unsafe = true;
    throw error;
  }
  phrase = phrase.replace(/(?:lo )?contrario de (?:la )?(izquierda|derecha)/g,
    (_, side) => side === "derecha" ? "izquierda" : "derecha");
  const direction = /^(?:gira|girar|dobla|doblar|voltea) (?:hacia |a )?(?:la )?(izquierda|derecha)$/.exec(phrase);
  const number = direction ? (direction[1] === "izquierda" ? 3 : 4)
    : STOP_WORDS.has(phrase) ? 11 : undefined;
  const command = catalog.find(row => row.codigo === number ||
    [row.nombre.replaceAll("_", " "), ...row.frases].some(p => normalize(p) === phrase));
  if (!command) throw new Error("Escribe una sola instrucción explícita del catálogo.");
  return {valido: true, transcripcion: text, codigo: command.nombre, duracion_ms: duration};
}

const REMOTE_EVIDENCE = [
  ["AVANZAR", /\b(?:avanza|desplaza(?:te)?|mueve(?:te)?|conduce)\b.*\b(?:adelante|al frente|hacia el frente)\b/],
  ["RETROCEDER", /\b(?:retrocede|desplaza(?:te)?|mueve(?:te)?|conduce)\b.*\b(?:atras|reversa)\b/],
  ["GIRAR_IZQUIERDA", /\b(?:gira|dobla|voltea|rota)\b.*\bizquierda\b/],
  ["GIRAR_DERECHA", /\b(?:gira|dobla|voltea|rota)\b.*\bderecha\b/],
  ["SUBIR_BRAZO", /\b(?:sube|eleva|levanta|alza)\b.*\bbrazo\b/],
  ["BAJAR_BRAZO", /\b(?:baja|desciende)\b.*\bbrazo\b/],
  ["ABRIR_PALA", /\b(?:abre|separa)\b.*\b(?:pala|cucharon)\b/],
  ["CERRAR_PALA", /\b(?:cierra)\b.*\b(?:pala|cucharon)\b/],
  ["LUZ", /\b(?:enciende|prende|activa)\b.*\b(?:luz|luces)\b/],
  ["SONIDO", /\b(?:activa|toca|enciende)\b.*\b(?:sonido|bocina)\b/]
];

export async function resolveVoiceInstruction(input, catalog, fallback) {
  if (input.text) {
    try {
      return localProposal(input.text, catalog);
    } catch (error) {
      if (error.unsafe) throw error;
    }
  }
  let expected;
  if (input.remote) {
    const phrase = voicePhrase(input.text ?? "");
    const evidence = REMOTE_EVIDENCE.filter(([, pattern]) => pattern.test(phrase));
    if (/\b(?:contrario|opuesto|excepto)\b/.test(phrase) ||
        evidence.length !== 1 || !catalog.some(row => row.nombre === evidence[0][0])) {
      throw new Error("Usa una instrucción inequívoca del catálogo REAL.");
    }
    expected = evidence[0][0];
  }
  const result = await fallback();
  const text = input.text ?? result?.transcripcion;
  if (typeof text !== "string" || isUnsafeInstruction(text) ||
      (input.text && voicePhrase(text) !== voicePhrase(result?.transcripcion ?? ""))) {
    throw new Error("La transcripción es ambigua o cambió durante la interpretación.");
  }
  try {
    return localProposal(text, catalog);
  } catch (error) {
    if (error.unsafe) throw error;
  }
  if (expected && (result?.valido !== true || result.codigo !== expected ||
      !Number.isInteger(result.duracion_ms) || result.duracion_ms < 500 || result.duracion_ms > 1000)) {
    throw new Error("La sugerencia de IA no coincide con la instrucción REAL.");
  }
  return expected ? { ...result, duracion_ms: 500 } : result;
}

export function activeCatalog(rows, base, vehicle) {
  if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== "object")) throw new Error("Catálogo API inválido.");
  return base.filter(command => {
    const matches = rows.filter(row => row.codigo === command.codigo);
    return matches.length === 1 && [1, true].includes(matches[0].activo) &&
      (matches[0].id_vehiculo === undefined || matches[0].id_vehiculo === vehicle);
  }).map(command => ({...command, etiqueta: rows.find(row => row.codigo === command.codigo).nombre}));
}

export function trustedURL(raw, kind) {
  const url = new URL(raw);
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  const validScheme = kind === "ws" ? url.protocol === "wss:" :
    url.protocol === "https:" || (kind === "ai" && loopback && url.protocol === "http:");
  if (!validScheme || url.username || url.password || url.hash ||
      (kind !== "ws" && url.search) || (kind === "api" && url.pathname !== "/") ||
      (kind === "ai" && globalThis.location?.protocol === "https:" && loopback)) {
    throw new Error("Indica una URL válida y de confianza para el servicio.");
  }
  return kind === "ws" ? url.href : kind === "ai" ? url.origin + url.pathname.replace(/\/+$/, "") : url.origin;
}
