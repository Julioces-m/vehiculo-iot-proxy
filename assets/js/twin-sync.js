import { LOCAL_COMMANDS } from "./twin-bridge.js";

let mode = "DEMO";
let vehicleId = null;
let connected = false;
let presence = null;
let apiReady = false;
let lastTimestamp = 0;
let lastStopTimestamp = 0;

const seen = new Set();

// TWIN_EXECUTION_GUARD_V1

let authorizedExecution = null;

export function authorizeTwinExecution(id) {
    if (
        mode !== "REAL" ||
        !connected ||
        !apiReady ||
        presence !== true ||
        typeof id !== "string" ||
        !id
    ) {
        return false;
    }

    authorizedExecution = id;

    return true;
}

export function clearTwinExecution() {
    authorizedExecution = null;
    emit("twin:stop");
}


function emit(name, detail = {}) {
    document.dispatchEvent(
        new CustomEvent(name, { detail })
    );
}

export function getTwinMode() {
    return mode;
}

export function getTwinLink() {
    return {
        mode,
        vehicleId,
        connected,
        presence,
        apiReady
    };
}

function notifyLink() {
    emit("twin:link", getTwinLink());

    if (mode === "REAL" &&
        (!connected || presence !== true || !apiReady)) {
        authorizedExecution = null;
        emit("twin:stop");
    }
}

export function setTwinApiAvailable(value) {
    const next = value === true;

    if (apiReady === next) return;

    apiReady = next;
    notifyLink();
}

export function setTwinMode(next) {
    if (!["DEMO", "REAL"].includes(next)) return;
    if (mode === next) return;

    const change = new CustomEvent("twin:before-mode", {
        detail: { previous: mode, next },
        cancelable: true
    });

    if (!document.dispatchEvent(change)) return;

    authorizedExecution = null;
    mode = next;
    lastTimestamp = Date.now();
    lastStopTimestamp = 0;

    emit("twin:mode", { mode });
}

export function setTwinConnection(id, status) {
    const next = status === "connected";
    const changed = vehicleId !== id || connected !== next;

    if (vehicleId !== id) seen.clear();

    vehicleId = id;
    connected = next;

    if (changed || !connected) {
        authorizedExecution = null;
        presence = null;
        lastTimestamp = Date.now();
        lastStopTimestamp = 0;
        notifyLink();
    }
}

function setPresence(value) {
    const next =
        value === true || value === 1 ? true :
        value === false || value === 0 ? false :
        null;

    if (presence === next) return;

    presence = next;
    notifyLink();
}

export function receiveTwinEvent(event) {
    if (!connected) return false;
    if (Number(event?.vehiculo_id) !== vehicleId) return false;

    const type = event.tipo_evento;
    if (typeof type !== "string") return false;

    if (type === "conexion_inicial") {
        if (Number(event.estado?.id_vehiculo) === vehicleId) {
            setPresence(event.estado.conectado);
        }

        // No reproducir el ultimo movimiento registrado.
        return false;
    }

    if (type === "dispositivo_conectado") {
        if (event.conectado === true || event.conectado === 1) {
            setPresence(true);
        }
        return false;
    }

    if (type === "dispositivo_desconectado") {
        setPresence(false);
        return false;
    }

    if (mode !== "REAL") return false;

    if (
        type.startsWith("demo_") &&
        (
            !authorizedExecution ||
            event.execution_id !== authorizedExecution
        )
    ) {
        return false;
    }

    if (
        ["demo_fin", "demo_cancelada", "demo_error"]
        .includes(type)
    ) {
        authorizedExecution = null;
    }

    if (["demo_error", "demo_cancelada", "demo_fin"].includes(type)) {
        emit("twin:stop");
        return false;
    }

    // TWIN_DEMO_WSS_V1

    if (type === "demo_inicio") {
        emit("twin:stop");
        return false;
    }

    if (type === "demo_detener") {
        emit("twin:stop");
        return false;
    }

    if (![
        "movimiento_individual",
        "demo_movimiento"
    ].includes(type)) return false;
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

    if (code !== 11) {
        if (!apiReady || presence !== true) return false;

        if (timestamp <= lastStopTimestamp || timestamp < lastTimestamp ||
            age > 5000 ||
            age < -2000) return false;
    }

    seen.add(event.id_orden);

    if (seen.size > 256) {
        seen.delete(seen.values().next().value);
    }

    lastTimestamp = Math.max(lastTimestamp, timestamp);

    if (code === 11) {
        lastStopTimestamp = Math.max(lastStopTimestamp, timestamp);
        emit("twin:stop");
    }

    emit("twin:remote", {
        command,
        duration: 1000,
        estimated: true,
        eventAge: age
    });

    return true;
}



