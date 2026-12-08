import test from "node:test";
import assert from "node:assert/strict";

import { createRealSequence } from "../assets/js/twin-real-sequence.js";

const context = {
    vehicle: {
        id_vehiculo: 1,
        id_empresa: null
    }
};

const wait = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

function fixture() {
    const calls = [];
    const unsafe = [];
    const status = [];

    const api = {
        async runDemo(id) {
            calls.push(["run", id]);

            return {
                status: "en_proceso",
                vehiculo_id: 1,
                execution_id: "test-execution"
            };
        },

        async renewDemo(vehicle, execution) {
            calls.push(["renew", vehicle, execution]);
            return { status: "ok" };
        },

        async cancelExecution(vehicle, execution, company, options) {
            calls.push(["cancel", vehicle, execution, company, options]);

            return {
                status: "cancelacion_solicitada",
                execution_id: execution
            };
        }
    };

    let allowed = true;

    const sequence = createRealSequence({
        api,

        canContinue: () => allowed,

        onStatus: (...args) => status.push(args),

        onUnsafe: reason => unsafe.push(reason)
    });

    return {
        api,
        calls,
        unsafe,
        status,
        sequence,
        deny: () => { allowed = false; }
    };
}

function finish(overrides = {}) {
    return {
        tipo_evento: "demo_fin",
        vehiculo_id: 1,
        demo_id: 40,
        execution_id: "test-execution",
        parada_confirmada: true,
        ...overrides
    };
}

test("No inicia sin autorizacion REAL", async () => {
    const f = fixture();

    f.deny();

    assert.equal(
        await f.sequence.start(context, 40),
        false
    );

    assert.equal(f.calls.length, 0);
});

test("Inicia y renueva una ejecucion autorizada", async () => {
    const f = fixture();

    try {
        assert.equal(
            await f.sequence.start(context, 40),
            true
        );

        assert.equal(f.sequence.isRunning(), true);

        await wait(20);

        assert.ok(
            f.calls.some(call => call[0] === "renew")
        );

    } finally {
        await f.sequence.cancel();
        f.sequence.onEvent(finish());
    }
});

test("No permite dos secuencias simultaneas", async () => {
    const f = fixture();

    try {
        await f.sequence.start(context, 40);

        assert.equal(
            await f.sequence.start(context, 41),
            false
        );

        assert.equal(
            f.calls.filter(c => c[0] === "run").length,
            1
        );

    } finally {
        await f.sequence.cancel();
        f.sequence.onEvent(finish());
    }
});

test("Ignora finalizacion de otra ejecucion", async () => {
    const f = fixture();

    try {
        await f.sequence.start(context, 40);

        assert.equal(
            f.sequence.onEvent(finish({
                execution_id: "old-execution"
            })),
            false
        );

        assert.equal(f.sequence.isRunning(), true);

    } finally {
        await f.sequence.cancel();
        f.sequence.onEvent(finish());
    }
});

test("STOP confirmado libera la secuencia", async () => {
    const f = fixture();

    await f.sequence.start(context, 40);

    assert.equal(
        f.sequence.onEvent(finish()),
        true
    );

    assert.equal(f.sequence.isRunning(), false);
});

test("Parada incierta mantiene bloqueo", async () => {
    const f = fixture();

    await f.sequence.start(context, 40);

    assert.equal(
        f.sequence.onEvent(finish({
            parada_confirmada: false
        })),
        false
    );

    assert.equal(f.sequence.isRunning(), true);
    assert.equal(f.unsafe.length, 1);

    f.sequence.onEvent(finish());
});

test("Cancelar detiene las renovaciones", async () => {
    const f = fixture();

    await f.sequence.start(context, 40);

    await f.sequence.cancel();

    const renewals = f.calls.filter(
        c => c[0] === "renew"
    ).length;

    await wait(600);

    assert.equal(
        f.calls.filter(c => c[0] === "renew").length,
        renewals
    );

    assert.equal(
        f.calls.filter(c => c[0] === "cancel").length,
        1
    );

    f.sequence.onEvent(finish());
});

test("Cancelar durante el inicio no activa renovaciones", async () => {
    const f = fixture();

    let resolveStart;

    f.api.runDemo = () => new Promise(resolve => {
        resolveStart = resolve;
    });

    const pending = f.sequence.start(context, 40);

    await f.sequence.cancel();

    resolveStart({
        status: "en_proceso",
        vehiculo_id: 1,
        execution_id: "test-execution"
    });

    assert.equal(await pending, false);

    assert.equal(
        f.calls.filter(c => c[0] === "renew").length,
        0
    );

    f.sequence.onEvent(finish());
});


test("Cancelacion utiliza el identificador exacto", async () => {
    const f = fixture();

    await f.sequence.start(context, 40);
    await f.sequence.cancel();

    const calls = f.calls.filter(c => c[0] === "cancel");

    assert.equal(calls.length, 1);
    assert.equal(calls[0][1], 1);
    assert.equal(calls[0][2], "test-execution");
    assert.equal(calls[0][3], null);
    assert.equal(calls[0][4].keepalive, true);

    f.sequence.onEvent(finish());
});


test("Cancelar durante inicio espera identificador", async () => {
    const f = fixture();

    let resolveStart;

    f.api.runDemo = () => new Promise(resolve => {
        resolveStart = resolve;
    });

    const pending = f.sequence.start(context, 40);

    await f.sequence.cancel();

    assert.equal(
        f.calls.filter(c => c[0] === "cancel").length,
        0
    );

    resolveStart({
        status: "en_proceso",
        vehiculo_id: 1,
        execution_id: "test-execution"
    });

    assert.equal(await pending, false);

    const calls = f.calls.filter(c => c[0] === "cancel");

    assert.equal(calls.length, 1);
    assert.equal(calls[0][2], "test-execution");

    assert.equal(
        f.calls.filter(c => c[0] === "renew").length,
        0
    );

    f.sequence.onEvent(finish());
});


test("Fallo de cancelacion mantiene bloqueo", async () => {
    const f = fixture();

    f.api.cancelExecution = async () => {
        throw new Error("Conexion perdida");
    };

    await f.sequence.start(context, 40);
    await f.sequence.cancel();

    assert.equal(f.sequence.isRunning(), true);
    assert.equal(f.unsafe.length, 1);

    assert.equal(
        await f.sequence.start(context, 41),
        false
    );

    f.sequence.onEvent(finish());
});


test("Respuesta de cancelacion con otro ID es rechazada", async () => {
    const f = fixture();

    f.api.cancelExecution = async () => ({
        status: "cancelacion_solicitada",
        execution_id: "old-execution"
    });

    await f.sequence.start(context, 40);
    await f.sequence.cancel();

    assert.equal(f.unsafe.length, 1);
    assert.equal(f.sequence.isRunning(), true);

    f.sequence.onEvent(finish());
});


test("Cancelaciones repetidas no duplican solicitudes", async () => {
    const f = fixture();

    await f.sequence.start(context, 40);

    await Promise.all([
        f.sequence.cancel(),
        f.sequence.cancel(),
        f.sequence.cancel()
    ]);

    assert.equal(
        f.calls.filter(c => c[0] === "cancel").length,
        1
    );

    f.sequence.onEvent(finish());
});

