import { createDemoLease } from "./twin-demo-lease.js";

export function createRealSequence({
    api,
    canContinue,
    onStatus,
    onUnsafe
}) {
    let active = null;

    function isRunning() {
        return active !== null;
    }

    function valid(run) {
        return active === run &&
            !run.cancelled &&
            canContinue(run.context);
    }

    async function stop(run, reason) {
        if (!run) return;

        run.cancelled = true;
        run.lease?.stop();

        onStatus("Detencion solicitada", reason);

        if (run.stopPromise) {
            return run.stopPromise;
        }

        run.stopPromise = (async () => {
            try {
                await api.cancelDemo(
                    run.vehicleId,
                    run.companyId,
                    { keepalive: true }
                );

                onStatus(
                    "Cancelacion solicitada",
                    "Esperando confirmacion WSS de DETENER."
                );

            } catch (error) {
                onStatus(
                    "Detencion sin confirmar",
                    error.message
                );

                onUnsafe(
                    "No se pudo confirmar la cancelacion."
                );
            }
        })();

        return run.stopPromise;
    }

    async function start(context, demoId) {
        if (active || !canContinue(context)) {
            return false;
        }

        const run = {
            context,
            demoId: Number(demoId),
            vehicleId: context.vehicle.id_vehiculo,
            companyId: context.vehicle.id_empresa,
            executionId: null,
            cancelled: false,
            lease: null,
            stopPromise: null
        };

        active = run;

        onStatus(
            "Inicio solicitado",
            "Esperando autorizacion del servidor."
        );

        try {
            const response = await api.runDemo(
                run.demoId,
                run.companyId
            );

            if (
                response?.status !== "en_proceso" ||
                Number(response.vehiculo_id) !== run.vehicleId ||
                typeof response.execution_id !== "string" ||
                !response.execution_id
            ) {
                throw new Error(
                    "Respuesta de ejecucion no valida"
                );
            }

            run.executionId = response.execution_id;

            if (!valid(run)) {
                // Una cancelacion anterior al inicio puede
                // haber llegado antes que la solicitud.
                run.stopPromise = null;

                await stop(
                    run,
                    "Contexto interrumpido durante el inicio."
                );

                return false;
            }

            run.lease = createDemoLease({
                interval: 500,

                canContinue: () => valid(run),

                renew: signal => api.renewDemo(
                    run.vehicleId,
                    run.executionId,
                    run.companyId,
                    { signal }
                ),

                onFailure: reason => {
                    stop(run, reason);
                    onUnsafe(reason);
                }
            });

            run.lease.start();

            onStatus(
                "En ejecucion",
                "Autorizacion temporal activa."
            );

            return true;

        } catch (error) {
            await stop(run, error.message);

            onUnsafe(error.message);

            return false;
        }
    }

    function cancel(reason = "Cancelacion manual") {
        return stop(active, reason);
    }

    function onEvent(event) {
        const run = active;

        if (!run || !run.executionId) return false;

        if (
            Number(event?.vehiculo_id) !== run.vehicleId ||
            Number(event?.demo_id) !== run.demoId ||
            event.execution_id !== run.executionId
        ) {
            return false;
        }

        if (
            ![
                "demo_fin",
                "demo_cancelada",
                "demo_error"
            ].includes(event.tipo_evento)
        ) {
            return false;
        }

        run.lease?.stop();

        if (event.parada_confirmada !== true) {
            onUnsafe("Parada fisica no confirmada.");
            return false;
        }

        active = null;

        onStatus(
            "Secuencia detenida",
            "STOP confirmado por el dispositivo."
        );

        return true;
    }

    return {
        start,
        cancel,
        onEvent,
        isRunning
    };
}
