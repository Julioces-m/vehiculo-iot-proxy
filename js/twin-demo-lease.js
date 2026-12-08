export function createDemoLease({
    renew,
    canContinue,
    onFailure,
    interval = 500
}) {
    let timer;
    let controller;
    let generation = 0;

    function stop() {
        generation++;

        clearTimeout(timer);
        timer = undefined;

        controller?.abort();
        controller = undefined;
    }

    function start() {
        stop();

        const expected = generation;

        async function tick() {
            if (expected !== generation) return;

            if (!canContinue()) {
                stop();
                onFailure("Autorizacion REAL interrumpida");
                return;
            }

            const started = performance.now();

            controller = new AbortController();

            const timeout = setTimeout(
                () => controller?.abort(),
                900
            );

            try {
                const response = await renew(controller.signal);

                if (expected !== generation) return;

                if (response?.status !== "ok") {
                    throw new Error("Renovacion no confirmada");
                }

                if (!canContinue()) {
                    throw new Error("Contexto REAL interrumpido");
                }

                timer = setTimeout(
                    tick,
                    Math.max(
                        0,
                        interval - (performance.now() - started)
                    )
                );

            } catch (error) {
                if (expected !== generation) return;

                stop();

                onFailure(
                    error.message || "Autorizacion perdida"
                );

            } finally {
                clearTimeout(timeout);
            }
        }

        tick();
    }

    return { start, stop };
}
