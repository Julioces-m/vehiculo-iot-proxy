import test from "node:test";
import assert from "node:assert/strict";

import { createDemoLease } from "../assets/js/twin-demo-lease.js";

const wait = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

test("Renueva autorizacion sin solicitudes simultaneas", async () => {
    let calls = 0;
    let pending = 0;
    let maximum = 0;
    let failures = 0;

    const lease = createDemoLease({
        interval: 10,

        canContinue: () => true,

        async renew() {
            calls++;
            pending++;

            maximum = Math.max(maximum, pending);

            await wait(15);

            pending--;

            return { status: "ok" };
        },

        onFailure() {
            failures++;
        }
    });

    try {
        lease.start();

        await wait(100);

        assert.ok(calls >= 2);
        assert.equal(maximum, 1);
        assert.equal(failures, 0);

    } finally {
        lease.stop();
    }
});

test("Fallo de renovacion impide reintentos", async () => {
    let calls = 0;
    let failures = 0;

    const lease = createDemoLease({
        interval: 10,

        canContinue: () => true,

        async renew() {
            calls++;
            throw new Error("Sin conexion");
        },

        onFailure() {
            failures++;
        }
    });

    try {
        lease.start();

        await wait(80);

        assert.equal(calls, 1);
        assert.equal(failures, 1);

    } finally {
        lease.stop();
    }
});

test("Contexto invalido no permite renovar", async () => {
    let calls = 0;
    let failures = 0;

    const lease = createDemoLease({
        interval: 10,

        canContinue: () => false,

        async renew() {
            calls++;
            return { status: "ok" };
        },

        onFailure() {
            failures++;
        }
    });

    try {
        lease.start();

        await wait(30);

        assert.equal(calls, 0);
        assert.equal(failures, 1);

    } finally {
        lease.stop();
    }
});

test("Cancelar invalida respuestas pendientes", async () => {
    let calls = 0;
    let failures = 0;

    const lease = createDemoLease({
        interval: 10,

        canContinue: () => true,

        async renew() {
            calls++;
            await wait(30);

            return { status: "ok" };
        },

        onFailure() {
            failures++;
        }
    });

    lease.start();
    lease.stop();

    await wait(80);

    assert.equal(calls, 1);
    assert.equal(failures, 0);
});
