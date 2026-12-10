import { createDemoLease } from "./twin-demo-lease.js";

export function createRealSequence({
    api,
    canContinue,
    onStatus,
    authorizeExecution = () => true,
    clearExecution = () => {},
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
        clearExecution();

        onStatus("Detencion solicitada", reason);

        if (run.stopPromise) {
            return run.stopPromise;
        }

        run.stopPromise = (async () => {
            try {
                // TWIN_SCOPED_CANCEL_CLIENT_V1
                if (!run.executionId) {
                    return;
                }

                const response = await api.cancelExecution(
                    run.vehicleId,
                    run.executionId,
                    run.companyId,
                    { keepalive: true }
                );

                if (
                    response?.status !== "cancelacion_solicitada" ||
                    response.execution_id !== run.executionId
                ) {
                    throw new Error(
                        "Cancelacion no acreditada"
                    );
                }

                if (active !== run) return;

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
                run.companyId,
                { canSend: () => valid(run) }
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

            // TWIN_SEQUENCE_INTEGRATION_V1

            if (!authorizeExecution(run.executionId)) {
                throw new Error(
                    "No se pudo autorizar la sincronizacion WSS"
                );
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
            if (error.detail?.estado === "envio_cancelado") {
                active = null;
                onStatus("Inicio cancelado", error.message);
                return false;
            }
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
        clearExecution();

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
