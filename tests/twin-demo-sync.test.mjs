import test from "node:test";
import assert from "node:assert/strict";

globalThis.document = new EventTarget();

const {
    setTwinMode,
    setTwinConnection,
    setTwinApiAvailable,
    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent
} = await import("../assets/js/twin-sync.js");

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

    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent({
        tipo_evento: "conexion_inicial",
        vehiculo_id: 1,
        estado: {
            id_vehiculo: 1,
            conectado: 1
        }
    });

    setTwinMode("REAL");
    authorizeTwinExecution("test-execution");
    events.length = 0;
}

function movement(overrides = {}) {
    return {
        tipo_evento: "demo_movimiento",
        vehiculo_id: 1,
        demo_id: 40,
        execution_id: "test-execution",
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

test("DETENER confirmado bloquea movimientos retrasados incluso con el mismo timestamp", () => {
    setup();
    const stop = movement({ tipo_evento: "movimiento_individual", codigo: 11 });
    assert.equal(receiveTwinEvent(stop), true);
    assert.equal(receiveTwinEvent(movement({
        tipo_evento: "movimiento_individual",
        timestamp: stop.timestamp
    })), false);
    assert.ok(events.every(event => event.command === "DETENER"));
});

test("Detiene animacion al recibir demo_detener", () => {
    setup();

    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent(movement());

    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent({
        tipo_evento: "demo_detener",
        execution_id: "test-execution",
        vehiculo_id: 1,
        codigo: 11,
        estado: "ejecutado"
    });

    assert.equal(events.at(-1).command, "DETENER");
});

test("Cancela animacion al finalizar secuencia", () => {
    setup();

    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent(movement());

    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent({
        tipo_evento: "demo_fin",
        execution_id: "test-execution",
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

    authorizeTwinExecution,
    clearTwinExecution,
    receiveTwinEvent(movement());

    setTwinConnection(1, "disconnected");

    assert.equal(events.at(-1).command, "DETENER");
});



test("Rechaza movimientos de una ejecucion anterior", () => {
    setup();

    assert.equal(
        receiveTwinEvent(movement({
            execution_id: "old-execution"
        })),
        false
    );

    assert.equal(events.length, 0);
});

test("Rechaza movimientos despues de finalizar", () => {
    setup();

    receiveTwinEvent(movement());

    receiveTwinEvent({
        tipo_evento: "demo_fin",
        vehiculo_id: 1,
        execution_id: "test-execution"
    });

    const count = events.length;

    assert.equal(receTwinLate(), false);

    assert.equal(events.length, count);

    function receTwinLate() {
        return receiveTwinEvent(movement());
    }
});

test("Cancelar invalida movimientos posteriores", () => {
    setup();

    receiveTwinEvent(movement());

    clearTwinExecution();

    const count = events.length;

    assert.equal(receiveTwinEvent(movement()), false);

    assert.equal(events.length, count);
});

test("Una finalizacion antigua no interrumpe la ejecucion vigente", () => {
    setup();

    receiveTwinEvent(movement());

    const count = events.length;

    receiveTwinEvent({
        tipo_evento: "demo_fin",
        vehiculo_id: 1,
        execution_id: "old-execution"
    });

    assert.equal(events.length, count);
    assert.equal(receiveTwinEvent(movement()), true);
});


