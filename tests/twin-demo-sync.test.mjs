import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = new EventTarget();

const {
    setTwinMode,
    setTwinConnection,
    setTwinApiAvailable,
    receiveTwinEvent
} = await import("../js/twin-sync.js");

const events = [];

document.addEventListener("twin:remote", event => {
    events.push(event.detail);
});

document.addEventListener("twin:stop", () => {
    events.push({ command: "DETENER" });
});

function setup() {
    setTwinMode("DEMO");
    setTwinConnection(1, "disconnected");
    setTwinApiAvailable(true);
    setTwinConnection(1, "connected");

    receiveTwinEvent({
        tipo_evento: "conexion_inicial",
        vehiculo_id: 1,
        estado: {
            id_vehiculo: 1,
            conectado: 1
        }
    });

    setTwinMode("REAL");
    events.length = 0;
}

function movement(overrides = {}) {
    return {
        tipo_evento: "demo_movimiento",
        vehiculo_id: 1,
        demo_id: 40,
        codigo: 1,
        estado: "ejecutado",
        id_orden: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
        duracion_ms: 2000,
        ...overrides
    };
}

test("Reproduce movimiento confirmado de una demo", () => {
    setup();

    assert.equal(receiveTwinEvent(movement()), true);
    assert.equal(events.at(-1).command, "AVANZAR");
});

test("Rechaza movimiento de demo sin confirmacion", () => {
    setup();

    assert.equal(
        receiveTwinEvent(movement({
            estado: "enviada"
        })),
        false
    );

    assert.equal(events.length, 0);
});

test("Rechaza movimientos de otro vehiculo", () => {
    setup();

    assert.equal(
        receiveTwinEvent(movement({
            vehiculo_id: 2
        })),
        false
    );

    assert.equal(events.length, 0);
});

test("Descarta eventos duplicados", () => {
    setup();

    const event = movement();

    assert.equal(receiveTwinEvent(event), true);
    assert.equal(receiveTwinEvent(event), false);

    assert.equal(events.length, 1);
});

test("Detiene animacion al recibir demo_detener", () => {
    setup();

    receiveTwinEvent(movement());

    receiveTwinEvent({
        tipo_evento: "demo_detener",
        vehiculo_id: 1,
        codigo: 11,
        estado: "ejecutado"
    });

    assert.equal(events.at(-1).command, "DETENER");
});

test("Cancela animacion al finalizar secuencia", () => {
    setup();

    receiveTwinEvent(movement());

    receiveTwinEvent({
        tipo_evento: "demo_fin",
        vehiculo_id: 1
    });

    assert.equal(events.at(-1).command, "DETENER");
});

test("DEMO local ignora movimientos remotos", () => {
    setup();

    setTwinMode("DEMO");
    events.length = 0;

    assert.equal(receiveTwinEvent(movement()), false);
    assert.equal(events.length, 0);
});

test("Perdida de conexion detiene la animacion", () => {
    setup();

    receiveTwinEvent(movement());

    setTwinConnection(1, "disconnected");

    assert.equal(events.at(-1).command, "DETENER");
});

