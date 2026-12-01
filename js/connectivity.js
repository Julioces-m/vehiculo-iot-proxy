import { setIndicator } from "./ui.js";

export function createConnectivity(api, onHistoryScope) {
  let timer;
  let request;

  async function check(signal) {
    try {
      const health = await api.health({ signal });
      if (signal.aborted) return;
      const valid = ["ok", "error"].includes(health?.status);
      setIndicator("api-indicator", valid ? "ok" : "pending", valid ? "Disponible" : "Respuesta no reconocida");

      const database = health?.database;
      const ready = health?.status === "ok" && database === "conectado";
      const failed = health?.status === "error" && database === "desconectado";
      setIndicator("db-indicator", ready ? "ok" : failed ? "bad" : "pending",
        ready ? "Conectado" : failed ? "Desconectado" : "Sin verificar");
      onHistoryScope(ready && health.historial_ack === "proceso" ? "proceso" : null);
    } catch {
      if (signal.aborted) return;
      setIndicator("api-indicator", "bad", "Sin respuesta");
      setIndicator("db-indicator", "pending", "Sin verificar");
      onHistoryScope(null);
    }
  }

  const poll = () => {
    request?.abort();
    request = new AbortController();
    check(request.signal);
  };

  function stop() {
    clearInterval(timer);
    request?.abort();
    setIndicator("api-indicator", "pending", "Sin verificar");
    setIndicator("db-indicator", "pending", "Sin verificar");
    setSocket("idle");
  }

  function setDevice(connected) {
    setIndicator("device-indicator", connected === true ? "ok" : connected === false ? "bad" : "pending",
      connected === true ? "Conectado" : connected === false ? "Desconectado" : "Sin verificar");
  }

  function setSocket(status) {
    const labels = {
      idle: "Sin conectar", unavailable: "Sin canal para esta unidad", connecting: "Conectando",
      authenticating: "Autenticando", connected: "Autenticado", disconnected: "Reconectando",
      unauthorized: "Acceso rechazado", error: "Error de conexión"
    };
    setIndicator("ws-indicator", status === "connected" ? "ok" : ["unauthorized", "error"].includes(status) ? "bad" : "pending", labels[status]);
    if (status !== "connected") setDevice();
  }

  return {
    start() {
      stop();
      poll();
      timer = setInterval(poll, 30000);
    },
    stop,
    setDevice,
    setSocket
  };
}
