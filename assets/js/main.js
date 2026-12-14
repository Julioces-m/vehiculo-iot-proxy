import { bindModalityPanel } from "./modalities/modality-panel.js?v=control-movil-v1";
// TWIN_MODALITY_PANEL_V1

import { getTwinLink, receiveTwinEvent, setTwinConnection } from "./twin-sync.js";
import { api } from "./api.js?v=control-movil-v1";
import { bindAuthentication } from "./authentication.js";
import { createAdministration } from "./administration.js";
import { createConnectivity } from "./connectivity.js";
import { createControl } from "./control.js?v=control-movil-v1";
import { createMonitoring } from "./monitoring.js";
import { startNavigation } from "./navigation.js";
import { checkedVehicles, hasPermission, preferredVehicle, rememberMovement, rememberVehicle } from "./state.js";
import { VehicleSocket } from "./websocket.js?v=control-movil-v1";
import { bindControlDiagnostics } from "./control-diagnostics.js";

const get = id => document.getElementById(id);
const pickers = [...document.querySelectorAll("[data-vehicle-picker]")];
const connectivity = createConnectivity(api, updateHistoryScope);
const renderAdministration = createAdministration(api);
const monitor = createMonitoring({ refresh: () => reconcile() });
const log = bindControlDiagnostics();
const control = createControl(api, { confirmMovement, onDenied, log });

// TWIN_VOICE_CONTEXT_V1
const modalities = bindModalityPanel(
  control.inputManager,
  {
    auxiliaryAvailable: control.auxiliaryAvailable,
    changeModality: control.changeModality,
    log,
    getVoiceContext: () => {
      if (
        !session ||
        !selection?.detail ||
        selection.signal.aborted ||
        route !== "control"
      ) return null;

      const context = selection;

      return {
        identity: context,
        vehicle: context.vehicle.id_vehiculo,
        company: context.vehicle.id_empresa,

        async getToken() {
          if (
            context !== selection ||
            context.signal.aborted ||
            !session
          ) {
            throw new Error("Contexto de sesion invalido");
          }

          const token =
            await api.getWebSocketAccessToken();

          if (
            context !== selection ||
            context.signal.aborted ||
            !session
          ) {
            throw new Error("La sesion cambio");
          }

          return token;
        }
      };
    }
  }
);
let route;
let adminSection;
let session;
let selection;
let socket;
let clockTimer;
let auditTimer;
let vehicleLoading = false;
let historyScope = null;
let lastLink = {};
document.addEventListener("twin:link", () => {
  const { connected, presence, apiReady } = getTwinLink();
  if (connected !== lastLink.connected || presence !== lastLink.presence || apiReady !== lastLink.apiReady) {
    log("enlace", { authenticated: connected, device: presence ?? "sin verificar", api: apiReady });
    lastLink = { connected, presence, apiReady };
  }
});


function confirmMovement(event) {
  if (!selection || Number(event?.vehiculo_id) !== selection.vehicle.id_vehiculo) return false;
  const confirmed = event.tipo_evento === "movimiento_individual" && event.estado === "ejecutado"
    && typeof event.id_orden === "string" && event.id_orden !== "" && typeof event.comando === "string";
  if (confirmed) {
    selection.movements = rememberMovement(selection.movements, event, selection.seen);
    monitor.renderMovements(selection.movements);
  }
  return confirmed;
}

function renderPickers(loading = false) {
  for (const picker of pickers) {
    picker.replaceChildren(new Option(loading ? "Consultando vehículos…" : "Selecciona un vehículo", ""));
    for (const vehicle of session?.vehicles ?? []) {
      picker.add(new Option(vehicle.nombre || `Vehículo ${vehicle.id_vehiculo}`, String(vehicle.id_vehiculo)));
    }
    picker.value = selection ? String(selection.vehicle.id_vehiculo) : "";
    picker.disabled = loading || !session?.vehicles.length;
  }
}

function renderAdminView() {
  if (route === "administracion") {
    renderAdministration(session?.user, adminSection);
  }
}

function disconnectSocket(status = "idle") {
  socket?.disconnect();
  socket = null;
  connectivity.setSocket(status);
  setTwinConnection(selection?.vehicle.id_vehiculo ?? null, status);
}

function startSocket(context) {
  if (context.detail?.estado == null || !hasPermission(context.user, "vehiculos.monitorear", context.vehicle.id_empresa)) {
    disconnectSocket();
    return;
  }
  if (socket) return;

  let previous = "idle";
  const client = new VehicleSocket({
    vehicleId: context.vehicle.id_vehiculo,
    getAccessToken: rejected => api.getWebSocketAccessToken(rejected),
    onStatus(status, details) {
      if (selection !== context || socket !== client) return;
      if (previous === "connected" && status !== "connected") {
        context.detailVerified = false;
        context.verificationEpoch = (context.verificationEpoch ?? 0) + 1;
      }
      log("WSS", { previous, next: status, code: details?.code, reason: details?.reason });
      previous = status;
      connectivity.setSocket(status);
      setTwinConnection(context.vehicle.id_vehiculo, status);
      if (status === "connected") reconcile();
    },
    onMessage(event) {
      if (selection !== context || socket !== client || !context.detail) return;
      // TWIN_INITIAL_PRESENCE
      if (event.tipo_evento === "conexion_inicial"
          && Number(event.estado?.id_vehiculo) === context.vehicle.id_vehiculo) {

          const presence = event.estado.conectado;

          if (presence === 1 || presence === true) {
              connectivity.setDevice(true);
          } else if (presence === 0 || presence === false) {
              connectivity.setDevice(false);
          } else {
              connectivity.setDevice();
          }
      }

      if (event.tipo_evento === "dispositivo_conectado" && event.conectado === true) connectivity.setDevice(true);
      if (event.tipo_evento === "dispositivo_desconectado" && event.conectado === false) connectivity.setDevice(false);
      receiveTwinEvent(event);
      const confirmed = confirmMovement(event);
      if (confirmed) log("ACK WSS", { code: Number(event.codigo), confirmed: true });
      control.onEvent(event);
      if (event.tipo_evento !== "movimiento_individual" || confirmed) monitor.logEvent(event);
    }
  });
  socket = client;
  void client.connect();
}

function updateHistoryScope(scope) {
  if (historyScope === scope) return;
  historyScope = scope;
  if (selection?.detail) loadHistory(selection);
}

async function loadHistory(context) {
  const label = get("history-scope");
  label.textContent = "Hasta diez confirmaciones de esta sesión. Historial persistente pendiente.";
  if (!["proceso", "persistente"].includes(historyScope) || context.detail?.estado == null || context.historyPending) return;
  context.historyPending = true;
  try {
    const rows = await api.history(context.vehicle.id_vehiculo, context.vehicle.id_empresa, { signal: context.signal });
    if (context !== selection || !["proceso", "persistente"].includes(historyScope)) return;
    for (const event of rows) confirmMovement(event);
    label.textContent = historyScope === "persistente" ? "Historial persistente en MySQL: ultimos diez movimientos confirmados." : "Historial del proceso actual del servidor.";
  } catch (error) {
    if (context === selection && error.status === 401) onDenied(401);
  } finally {
    context.historyPending = false;
  }
}

function renderSelection(message = "") {
  renderPickers(vehicleLoading);
  monitor.clearEvents();
  monitor.renderMovements([]);
  get("history-scope").textContent = "Hasta diez confirmaciones de esta sesión. Historial persistente pendiente.";
  monitor.renderStatus(selection, null, message);
  control.setContext(selection, message);
}

function selectVehicle(id, message = "") {
  const vehicle = session?.vehicles.find(row => row.id_vehiculo === id);
  if (vehicle && selection?.vehicle.id_vehiculo === id) return;
  control.interrupt("Cambió el contexto de la unidad.");
  modalities.suspend("Cambió el contexto de la unidad.");
  selection?.controller.abort();
  disconnectSocket();
  selection = null;
  if (vehicle) {
    const controller = new AbortController();
    selection = {
      vehicle, controller, signal: controller.signal, user: session.user,
      detail: null, movements: [], seen: new Set(), request: null
    };
  }
  rememberVehicle(session?.user, null);
  renderSelection(message);
  if (selection) reconcile();
}

function onDenied(status) {
  if (status === 401) {
    authentication.endSession("Tu sesión expiró. Inicia sesión nuevamente.");
  } else if (selection && session) {
    session.vehicles = session.vehicles.filter(row => row.id_vehiculo !== selection.vehicle.id_vehiculo);
    selectVehicle(null, "El servidor rechazó el acceso a la unidad.");
    renderAdminView();
  }
}

async function reconcile() {
  const context = selection;
  if (!context || context.request) return;
  const verificationEpoch = context.verificationEpoch;
  const request = api.vehicle(context.vehicle.id_vehiculo, { signal: context.signal });
  context.request = request;
  monitor.renderStatus(context, context.detail, "", true);
  try {
    const detail = await request;
    if (selection !== context || verificationEpoch !== context.verificationEpoch) return;
    if (Number(detail?.id_vehiculo) !== context.vehicle.id_vehiculo) {
      throw new Error("La API devolvió un detalle que no coincide con la unidad seleccionada.");
    }
    if (Object.hasOwn(detail, "id_empresa") && detail.id_empresa !== context.vehicle.id_empresa) {
      onDenied(403);
      return;
    }
    context.detail = detail;
    context.detailVerified = true;
    rememberVehicle(context.user, context.vehicle.id_vehiculo);
    monitor.renderStatus(context, detail);
    control.setContext(context);
    startSocket(context);
    loadHistory(context);
  } catch (error) {
    if (selection !== context || context.signal.aborted || verificationEpoch !== context.verificationEpoch) return;
    if ([401, 403, 404].includes(error.status)) {
      onDenied(error.status);
      return;
    }
    context.detailVerified = false;
    const message = error.message || "No fue posible verificar el acceso a esta unidad.";
    monitor.renderStatus(context, null, message);
    control.setContext(context, message);
  } finally {
    context.request = null;
    if (selection === context && verificationEpoch !== context.verificationEpoch && socket?.authenticated) {
      queueMicrotask(reconcile);
    }
  }
}

async function loadVehicles(context) {
  try {
    context.vehicles = checkedVehicles(await api.vehicles({ signal: context.signal }));
    if (session !== context) return;
    context.vehiclesLoaded = true;
    vehicleLoading = false;
    const first = preferredVehicle(context.user, context.vehicles);
    const empty = context.vehicles.length === 0 ? "La sesión no tiene vehículos activos disponibles." : "";
    selectVehicle(first, empty);
    renderAdminView();
  } catch (error) {
    if (session !== context) return;
    vehicleLoading = false;
    if (error.status === 401) {
      onDenied(401);
      return;
    }
    renderSelection(error.message || "No se pudo consultar la lista autorizada de vehículos.");
  }
}

function signedIn(user) {
  const controller = new AbortController();
  session = { user, vehicles: [], controller, signal: controller.signal };
  get("user-name").textContent = [user.nombre, user.apellidos].filter(Boolean).join(" ") || user.correo || "Usuario";
  get("user-role").textContent = (user.roles ?? []).join(" · ") || "Sin rol informado";
  get("login-screen").hidden = true;
  get("dashboard").hidden = false;
  vehicleLoading = true;
  renderSelection("Consultando vehículos autorizados…");
  renderAdminView();
  connectivity.start();
  monitor.tick();
  clockTimer = setInterval(monitor.tick, 1000);
  auditTimer = setInterval(reconcile, 30000);
  loadVehicles(session);
}

function signedOut() {
  rememberVehicle(session?.user, null);
  session?.controller.abort();
  session = null;
  historyScope = null;
  vehicleLoading = false;
  selectVehicle(null);
  connectivity.stop();
  clearInterval(clockTimer);
  clearInterval(auditTimer);
  renderAdministration.clear();
  get("user-name").textContent = "";
  get("user-role").textContent = "";
  get("dashboard").hidden = true;
  get("login-screen").hidden = false;
}

for (const picker of pickers) {
  picker.addEventListener("change", () => selectVehicle(Number(picker.value)));
}

startNavigation((nextRoute, section) => {
  if (route === "control" && nextRoute !== route) {
    control.interrupt("Salida de la ruta de control.");
    modalities.suspend("Salida de la ruta de control.");
  }
  if (nextRoute !== route) log("ruta", { previous: route, next: nextRoute });
  if (route === "administracion" && nextRoute !== route) {
    renderAdministration.clear();
  }
  const enteredMonitoring = route !== nextRoute && nextRoute === "monitoreo";
  route = nextRoute;
  adminSection = section;
  control.refreshAvailability();
  renderAdminView();
  if (enteredMonitoring) reconcile();
});

const authentication = bindAuthentication(api, { signedIn, signedOut });
authentication.restore();
