export function setIndicator(id, state, label) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.toggle("ok", state === "ok");
  el.classList.toggle("bad", state === "bad");
  el.querySelector("b").textContent = label;
}
export function toast(message, type = "ok") {
  const region = document.getElementById("toast-region");
  const node = document.createElement("div");
  node.className = `toast ${type === "error" ? "error" : ""}`;
  node.textContent = message;
  region.append(node);
  setTimeout(() => node.remove(), 4000);
}
export function addEvent(payload) {
  const log = document.getElementById("event-log");
  const labels = {
    autenticacion_exitosa: "Panel autenticado", conexion_inicial: "Estado inicial recibido",
    dispositivo_conectado: "Dispositivo conectado", dispositivo_desconectado: "Dispositivo desconectado",
    movimiento_individual: "Movimiento individual", demo_inicio: "Inicio de demo",
    demo_movimiento: "Paso de demo", demo_detener: "Detención de demo",
    demo_cancelada: "Demo cancelada", demo_fin: "Demo finalizada", demo_error: "Error de demo"
  };
  if (!Object.hasOwn(labels, payload?.tipo_evento)) return;
  log.querySelector(".empty-log")?.remove();
  const item = document.createElement("div");
  item.className = "event-item";
  const time = document.createElement("span");
  time.className = "event-time";
  time.textContent = new Date().toLocaleTimeString("es-MX", { hour12: false });
  const body = document.createElement("div");
  body.className = "event-body";
  const title = document.createElement("strong");
  title.textContent = labels[payload.tipo_evento];
  const detail = document.createElement("p");
  detail.textContent = typeof payload.comando === "string" ? payload.comando : "";
  body.append(title);
  if (detail.textContent) body.append(detail);
  item.append(time, body);
  log.prepend(item);
  if (log.childElementCount > 50) log.lastElementChild.remove();
}
