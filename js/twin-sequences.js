import { LOCAL_COMMANDS, sendLocalCommand } from "./twin-bridge.js";

const STOP = 11;
const REFRESH_MS = 250;

function validateSteps(rows) {
    if (!Array.isArray(rows) || rows.length === 0) {
        throw new Error("La secuencia no contiene pasos");
    }

    const steps = rows.map(row => ({
        codigo: Number(row.codigo),
        orden: Number(row.orden),
        duracion: Number(row.duracion_ms),
        pausa: Number(row.pausa_ms)
    }));

    for (const step of steps) {
        if (
            !LOCAL_COMMANDS[step.codigo] ||
            !Number.isSafeInteger(step.orden) ||
            step.orden <= 0 ||
            !Number.isSafeInteger(step.duracion) ||
            step.duracion <= 0 ||
            !Number.isSafeInteger(step.pausa) ||
            step.pausa < 0
        ) {
            throw new Error("La secuencia contiene pasos invalidos");
        }
    }

    if (new Set(steps.map(s => s.orden)).size !== steps.length) {
        throw new Error("La secuencia contiene posiciones repetidas");
    }

    return steps.sort((a, b) => a.orden - b.orden);
}

function wait(ms, signal) {
    return new Promise((resolve, reject) => {
        signal.throwIfAborted();

        const timer = setTimeout(() => {
            signal.removeEventListener("abort", abort);
            resolve();
        }, ms);

        function abort() {
            clearTimeout(timer);
            signal.removeEventListener("abort", abort);
            reject(new DOMException("Secuencia cancelada", "AbortError"));
        }

        signal.addEventListener("abort", abort, { once: true });
    });
}

export async function runLocalSequence(
    rows,
    { signal, onStep, canContinue }
) {
    const steps = validateSteps(rows);

    function check() {
        signal.throwIfAborted();

        if (!canContinue()) {
            throw new Error("Contexto de simulacion interrumpido");
        }
    }

    try {
        for (let i = 0; i < steps.length; i++) {
            check();

            const step = steps[i];

            onStep?.({
                index: i + 1,
                total: steps.length,
                ...step,
                nombre: LOCAL_COMMANDS[step.codigo]
            });

            if (!sendLocalCommand(step.codigo)) {
                throw new Error("Visor 3D no disponible");
            }

            const end = performance.now() + step.duracion;

            while (performance.now() < end) {
                check();

                await wait(
                    Math.min(
                        REFRESH_MS,
                        Math.max(0, end - performance.now())
                    ),
                    signal
                );

                check();

                if (
                    performance.now() < end &&
                    step.codigo >= 1 &&
                    step.codigo <= 8
                ) {
                    if (!sendLocalCommand(step.codigo)) {
                        throw new Error("Renovacion virtual rechazada");
                    }
                }
            }

            check();

            sendLocalCommand(STOP);

            await wait(step.pausa, signal);
        }
    } finally {
        sendLocalCommand(STOP);
    }
}
