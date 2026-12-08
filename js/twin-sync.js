import { LOCAL_COMMANDS } from "./twin-bridge.js";

let mode = "DEMO";
let vehicleId = null;
let connected = false;
let lastTimestamp = 0;

const seen = new Set();

export function getTwinMode() {
    return mode;
}

export function setTwinMode(next) {
    if (!["DEMO", "REAL"].includes(next)) return;

    mode = next;

    document.dispatchEvent(new CustomEvent("twin:mode", {
        detail: { mode }
    }));
}

export function setTwinConnection(id, status) {
    const next = status === "connected";

    if (vehicleId !== id || connected !== next) {
        seen.clear();
        lastTimestamp = Date.now();

        document.dispatchEvent(new CustomEvent("twin:stop"));
    }

    vehicleId = id;
    connected = next;
}

export function receiveTwinEvent(event) {
    if (mode !== "REAL" || !connected) return false;
    if (Number(event?.vehiculo_id) !== vehicleId) return false;

    if ([
        "dispositivo_desconectado",
        "demo_error",
        "demo_cancelada",
        "demo_fin"
    ].includes(event.tipo_evento)) {
        document.dispatchEvent(new CustomEvent("twin:stop"));
        return false;
    }

    if (event.tipo_evento !== "movimiento_individual") {
        return false;
    }

    if (event.estado !== "ejecutado") return false;

    const code = Number(event.codigo);
    const command = LOCAL_COMMANDS[code];

    if (!command) return false;

    if (typeof event.id_orden !== "string" ||
        !event.id_orden) return false;

    if (seen.has(event.id_orden)) return false;

    let rawTimestamp = event.timestamp;

    if (typeof rawTimestamp !== "string") return false;

    if (!/(Z|[+-]\d{2}:\d{2})$/i.test(rawTimestamp)) {
        rawTimestamp += "Z";
    }

    const timestamp = Date.parse(rawTimestamp);

    if (!Number.isFinite(timestamp)) return false;

    const age = Date.now() - timestamp;

    if (code !== 11 &&
        (timestamp < lastTimestamp || age > 5000 || age < -2000)) {
        return false;
    }

    seen.add(event.id_orden);

    if (seen.size > 256) {
        seen.delete(seen.values().next().value);
    }

    lastTimestamp = Math.max(lastTimestamp, timestamp);

    document.dispatchEvent(new CustomEvent("twin:remote", {
        detail: {
            command,
            duration: 500,
            estimated: true,
            eventAge: age
        }
    }));

    return true;
}
