import { setTwinApiAvailable } from "./twin-sync.js";
import { setIndicator } from "./ui.js";

export function createConnectivity(api, onHistoryScope) {

  let timer;
  let request;

  function indicator(id, state, label) {
    try {
      if (!document.getElementById(id)) {
        console.warn("[INDICADOR NO ENCONTRADO]", id);
        return;
      }

      setIndicator(id, state, label);

    } catch (error) {
      console.warn("[ERROR INDICADOR]", id, error.message);
    }
  }

  function historyScope(scope) {
    try {
      onHistoryScope(scope);
    } catch (error) {
      console.warn("[ERROR HISTORIAL]", error.message);
    }
  }

  async function check(signal) {

    let health;

    try {

      console.info("[HEALTH 5.4] Consultando API...");

      health = await api.health({ signal });

      if (signal.aborted) return;

    } catch (error) {

      if (signal.aborted) return;

      setTwinApiAvailable(false);

      console.error("[HEALTH 5.4] Error:", error.message);

      indicator("api-indicator", "bad", "Sin respuesta");
      indicator("db-indicator", "pending", "Sin verificar");

      historyScope(null);

      return;
    }

    const valid = ["ok", "error"].includes(health?.status);

    const ready =
      health?.status === "ok" &&
      health?.database === "conectado";

    const failed =
      health?.status === "error" &&
      health?.database === "desconectado";

    // Registrar la conectividad antes de actualizar la interfaz.

    setTwinApiAvailable(ready);

    console.table({
      origen: "HEALTH 5.4",
      status: health?.status,
      database: health?.database,
      apiDisponible: ready
    });

    indicator(
      "api-indicator",
      valid ? "ok" : "pending",
      valid ? "Disponible" : "Respuesta no reconocida"
    );

    indicator(
      "db-indicator",
      ready ? "ok" : failed ? "bad" : "pending",
      ready ? "Conectado" :
      failed ? "Desconectado" : "Sin verificar"
    );

    historyScope(
      ready && health.historial_ack === "proceso"
        ? "proceso"
        : null
    );
  }

  function poll() {

    request?.abort();

    request = new AbortController();

    check(request.signal);
  }

  function stop() {

    clearInterval(timer);

    request?.abort();

    setTwinApiAvailable(false);

    indicator("api-indicator", "pending", "Sin verificar");
    indicator("db-indicator", "pending", "Sin verificar");

    setSocket("idle");
  }

  function setDevice(connected) {

    indicator(
      "device-indicator",
      connected === true ? "ok" :
      connected === false ? "bad" : "pending",

      connected === true ? "Conectado" :
      connected === false ? "Desconectado" : "Sin verificar"
    );
  }

  function setSocket(status) {

    const labels = {
      idle: "Sin conectar",
      unavailable: "Sin canal para esta unidad",
      connecting: "Conectando",
      authenticating: "Autenticando",
      connected: "Autenticado",
      disconnected: "Reconectando",
      unauthorized: "Acceso rechazado",
      error: "Error de conexion"
    };

    indicator(
      "ws-indicator",
      status === "connected" ? "ok" :
      ["unauthorized", "error"].includes(status)
        ? "bad"
        : "pending",

      labels[status]
    );

    if (status !== "connected") setDevice();
  }

  return {

    start() {

      stop();

      poll();

      timer = setInterval(poll, 15000);

      console.info("[HEALTH 5.4] Supervisor iniciado");
    },

    stop,
    setDevice,
    setSocket
  };
}
