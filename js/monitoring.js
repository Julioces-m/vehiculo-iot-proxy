import { addEvent } from "./ui.js";

function dateLabel(value) {
  if (!value) return "Hora no disponible";
  // FastAPI emite timestamps UTC sin sufijo en los eventos de movimiento.
  const source = typeof value === "string" && !/(Z|[+-]\d{2}:\d{2})$/i.test(value) ? value + "Z" : value;
  const date = new Date(source);
  return Number.isNaN(date.valueOf()) ? "Hora no disponible" : date.toLocaleString("es-MX");
}

export function createMonitoring({ refresh }) {
  const get = id => document.getElementById(id);
  const loggedOrders = new Set();
  get("clear-events").addEventListener("click", clearEvents);
  get("refresh-monitor").addEventListener("click", refresh);

  function clearEvents() {
    loggedOrders.clear();
    const empty = document.createElement("p");
    empty.className = "empty-log";
    empty.textContent = "No hay eventos para esta unidad.";
    get("event-log").replaceChildren(empty);
  }

  function logEvent(event) {
    if (event.tipo_evento === "movimiento_individual") {
      if (loggedOrders.has(event.id_orden)) return;
      if (loggedOrders.size >= 256) loggedOrders.delete(loggedOrders.values().next().value);
      loggedOrders.add(event.id_orden);
    }
    addEvent(event);
  }

  function renderMovements(rows) {
    const latest = rows[0];
    get("confirmed-command").textContent = latest?.comando ?? "Sin confirmación";
    get("confirmed-time").textContent = latest ? dateLabel(latest.timestamp) : "";
    const tableRows = [];
    for (const event of rows) {
      const row = document.createElement("tr");
      row.insertCell().textContent = event.comando;
      row.insertCell().textContent = dateLabel(event.timestamp);
      tableRows.push(row);
    }
    if (!tableRows.length) {
      const row = document.createElement("tr");
      const cell = row.insertCell();
      cell.colSpan = 2;
      cell.textContent = "Aún no hay confirmaciones.";
      tableRows.push(row);
    }
    get("movement-history").replaceChildren(...tableRows);
  }

  function renderStatus(selection, detail, error, loading = false) {
    get("refresh-monitor").disabled = !selection || loading;
    get("monitor-sync").textContent = loading ? "Consultando el estado autorizado por REST…" : error ?? (
      detail?.estado ? "Estado consultado por REST. Las confirmaciones se actualizan por orden." : ""
    );
    const state = detail?.estado;
    let label = "Sin vehículo seleccionado";
    if (selection) {
      if (!state) label = "Estado REST no disponible para esta unidad.";
      else if (typeof state.conectado === "boolean" || [0, 1].includes(state.conectado)) {
        label = state.conectado ? "Conexión registrada en el backend" : "Desconexión registrada en el backend";
      } else label = "Estado consultado. El backend no informó conexión.";
    }
    get("vehicle-status").textContent = label;
  }

  function tick() {
    const now = new Date();
    const clock = get("clock");
    clock.dateTime = now.toISOString();
    clock.textContent = now.toLocaleString("es-MX");
  }

  clearEvents();
  renderMovements([]);
  return { logEvent, clearEvents, renderMovements, renderStatus, tick };
}
