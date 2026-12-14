import { CONFIG } from "./config.js";

const REFRESH_KEY = CONFIG.LOCAL_LAB
    ? "vehiculo_iot_refresh_token_lab43"
    : "vehiculo_iot_refresh_token";
let accessToken;
let accessExpiresAt = 0;
let generation = 0;
let refreshing;

class ApiError extends Error {
  constructor(message, status, detail) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function sendRequest(path, { body, method, headers = {}, signal, includeHeaders = false, keepalive } = {}) {
  const timeout = AbortSignal.timeout(CONFIG.REQUEST_TIMEOUT_MS);
  const response = await fetch(`${CONFIG.API_BASE}${path}`, {
    method,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "omit",
    keepalive,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data?.detail;
    const message = typeof detail === "string" && response.status < 500 ? detail
      : detail && typeof detail === "object" && ["sin_confirmacion", "sin_entrega", "desconectado", "interrumpido"].includes(detail.estado)
        ? detail.orden_enviada ? "Orden enviada. La ejecución quedó sin confirmar." : "No se confirmó el envío de la orden."
        : null;
    throw new ApiError(message || `La API respondió HTTP ${response.status}.`, response.status, detail);
  }
  return includeHeaders ? { data, headers: response.headers } : data;
}

function assertGeneration(expected) {
  if (generation !== expected) throw new DOMException("Sesión anterior", "AbortError");
}

function saveTokens(data) {
  if (!data?.access_token || !data?.refresh_token) {
    throw new Error("La API no devolvió los tokens de sesión.");
  }
  sessionStorage.setItem(REFRESH_KEY, data.refresh_token);
  accessToken = data.access_token;
  const seconds = Number(data.expires_in);
  accessExpiresAt = Number.isFinite(seconds) ? Date.now() + Math.max(0, seconds) * 1000 : 0;
}

function clearSession() {
  generation++;
  accessToken = null;
  accessExpiresAt = 0;
  sessionStorage.removeItem(REFRESH_KEY);
}

async function refreshSession() {
  const expected = generation;
  if (refreshing?.generation !== expected) {
    const token = sessionStorage.getItem(REFRESH_KEY);
    if (!token) throw new ApiError("Debes iniciar sesión.", 401);
    refreshing = {
      generation: expected,
      promise: sendRequest("/api/v1/auth/refresh", {
        method: "POST", body: { refresh_token: token }
      })
    };
  }

  const request = refreshing;
  try {
    const data = await request.promise;
    assertGeneration(expected);
    saveTokens(data);
    return accessToken;
  } catch (error) {
    if (generation === expected && error.status === 401) clearSession();
    throw error;
  } finally {
    if (refreshing === request) refreshing = null;
  }
}

async function request(path, options = {}) {
  const expected = generation;
  const execute = token => {
    if (options.canSend && !options.canSend()) {
      throw new ApiError("El control cambió antes de enviar la orden.", 409, { estado: "envio_cancelado" });
    }
    return sendRequest(path, {
      ...options, headers: { ...options.headers, Authorization: `Bearer ${token}` }
    });
  };
  options.signal?.throwIfAborted();
  const token = accessToken ?? await refreshSession();
  assertGeneration(expected);
  options.signal?.throwIfAborted();

  try {
    return await execute(token);
  } catch (error) {
    if (error.status !== 401) throw error;
    assertGeneration(expected);
    options.signal?.throwIfAborted();
    const next = accessToken && accessToken !== token ? accessToken : await refreshSession();
    assertGeneration(expected);
    options.signal?.throwIfAborted();
    return execute(next);
  }
}

function forCompany(options, companyId) {
  return { ...options, headers: companyId == null ? {} : { "X-Empresa-ID": String(companyId) } };
}

async function login(correo, password) {
  clearSession();
  const expected = generation;
  const result = await sendRequest("/api/v1/auth/login", { method: "POST", body: { correo, password } });
  assertGeneration(expected);
  saveTokens(result);
}

async function logout() {
  const pending = refreshing?.generation === generation ? refreshing.promise : null;
  const previous = sessionStorage.getItem(REFRESH_KEY);
  clearSession();
  const rotated = await pending?.catch(() => null);
  const token = rotated?.refresh_token ?? previous;
  if (token) await sendRequest("/api/v1/auth/logout", { method: "POST", body: { refresh_token: token } });
}

const getCurrentUser = () => request("/api/v1/auth/me");

export const api = {

  adminFinishAssignment: (companyId, assignmentId, options) =>
    request(
      `/api/v1/admin/asignaciones/${assignmentId}/finalizar`,
      forCompany({
        ...options, method: "POST"
      }, companyId)
    ),


  adminCatalog: (companyId, options) =>
    request("/api/v1/admin/catalogo",
      forCompany(options, companyId)),

  adminPublish: (companyId, body, options) =>
    request("/api/v1/admin/catalogo",
      forCompany({
        ...options, method: "PATCH", body
      }, companyId)),

  adminGuests: (companyId, options) =>
    request("/api/v1/admin/invitados",
      forCompany(options, companyId)),

  adminCreateGuest: (companyId, body, options) =>
    request("/api/v1/admin/invitados",
      forCompany({
        ...options, method: "POST", body
      }, companyId)),

  adminRevokeGuest: (companyId, guestId, options) =>
    request(
      `/api/v1/admin/invitados/${guestId}/revocar`,
      forCompany({
        ...options, method: "POST"
      }, companyId)
    ),

  publicCatalog: options =>
    sendRequest("/api/v1/admin/catalogo/publico", options),

  guestAccess: (token, options) =>
    sendRequest("/api/v1/admin/invitados/acceso", {
      ...options,
      headers: { "X-Invitado-Token": token }
    }),


  adminDemos: (companyId, options) =>
    request("/api/v1/admin/demos",
      forCompany(options, companyId)),

  adminDemoDetail: (companyId, demoId, options) =>
    request(`/api/v1/admin/demos/${demoId}`,
      forCompany(options, companyId)),

  adminDemoCommands: (companyId, vehicleId, options) =>
    request(`/api/v1/admin/demos/comandos/${vehicleId}`,
      forCompany(options, companyId)),

  adminSaveDemo: (companyId, body, demoId, options) =>
    request(
      demoId
        ? `/api/v1/admin/demos/${demoId}`
        : "/api/v1/admin/demos",
      forCompany({
        ...options,
        method: demoId ? "PUT" : "POST",
        body
      }, companyId)
    ),


  adminCreateUnit: (companyId, body, options) =>
    request("/api/v1/admin/unidades",
      forCompany({
        ...options, method: "POST", body
      }, companyId)),

  adminSellUnit: (companyId, body, options) =>
    request("/api/v1/admin/asignaciones",
      forCompany({
        ...options, method: "POST", body
      }, companyId)),

  adminUnitPermissions: (companyId, options) =>
    request("/api/v1/admin/permisos-unidad",
      forCompany(options, companyId)),

  adminUpdateUnitPermissions: (companyId, body, options) =>
    request("/api/v1/admin/permisos-unidad",
      forCompany({
        ...options, method: "PATCH", body
      }, companyId)),


  adminModels: (companyId, options) =>
    request("/api/v1/admin/modelos",
      forCompany(options, companyId)),

  adminCapabilities: (companyId, options) =>
    request("/api/v1/admin/capacidades",
      forCompany(options, companyId)),

  adminRoles: (companyId, options) =>
    request("/api/v1/admin/roles",
      forCompany(options, companyId)),

  adminAudit: (companyId, options) =>
    request("/api/v1/admin/auditoria",
      forCompany(options, companyId)),


  adminUpdateUser: (companyId, userId, body, options) =>
    request(
      `/api/v1/admin/usuarios/${userId}`,
      forCompany({
        ...options, method: "PATCH", body
      }, companyId)
    ),

  adminChangeUserPassword: (companyId, userId, body, options) =>
    request(
      `/api/v1/admin/usuarios/${userId}/password`,
      forCompany({
        ...options, method: "PATCH", body
      }, companyId)
    ),

  adminSetUserStatus: (companyId, userId, body, options) =>
    request(
      `/api/v1/admin/usuarios/${userId}/estado`,
      forCompany({
        ...options, method: "PATCH", body
      }, companyId)
    ),


  adminCreateUser: (companyId, body, options) =>
    request(
      "/api/v1/admin/usuarios",
      forCompany({
        ...options,
        method: "POST",
        body
      }, companyId)
    ),


  adminCreateClient: (companyId, body, options) =>
    request(
      "/api/v1/admin/clientes",
      forCompany({
        ...options,
        method: "POST",
        body
      }, companyId)
    ),

  adminUpdateClient: (companyId, clientId, body, options) =>
    request(
      `/api/v1/admin/clientes/${clientId}`,
      forCompany({
        ...options,
        method: "PATCH",
        body
      }, companyId)
    ),


  adminCompanies: options =>
    request("/api/v1/admin/empresas", options),

  adminDashboard: (companyId, options) =>
    request("/api/v1/admin/dashboard", forCompany(options, companyId)),

  adminUsers: (companyId, options) =>
    request("/api/v1/admin/usuarios", forCompany(options, companyId)),

  adminClients: (companyId, options) =>
    request("/api/v1/admin/clientes", forCompany(options, companyId)),

  adminUnits: (companyId, options) =>
    request("/api/v1/admin/unidades", forCompany(options, companyId)),

  adminAssignments: (companyId, options) =>
    request("/api/v1/admin/asignaciones", forCompany(options, companyId)),

  login,
  logout,
  getCurrentUser,
  async restoreSession() {
    if (!sessionStorage.getItem(REFRESH_KEY)) return null;
    await refreshSession();
    return getCurrentUser();
  },
  getWebSocketAccessToken(rejectedToken) {
    return accessToken && accessToken !== rejectedToken && accessExpiresAt > Date.now() + 5000
      ? accessToken : refreshSession();
  },
  health: options => sendRequest("/health", options),
  vehicles: options => request("/api/v1/vehiculos", options),
  vehicle: (vehicleId, options) => request(`/api/v1/vehiculos/${vehicleId}`, options),
  async history(vehicleId, companyId, options) {
    const { data, headers } = await request(`/api/v1/historial/vehiculos/${vehicleId}`, forCompany({
      ...options, includeHeaders: true
    }, companyId));
    if (!["proceso", "persistente"].includes(headers.get("X-Historial-Alcance")) || !Array.isArray(data)) {
      throw new Error("Alcance del historial no verificado.");
    }
    return data;
  },
  move: (vehicleId, command, companyId, options) => request(
    `/api/v1/estado/vehiculos/${vehicleId}/movimiento`, forCompany({
      ...options, method: "POST", body: { comando: command, origen: "Frontend" }
    }, companyId)
  ),
  demoSteps: (demoId, companyId, options) => request(
    `/api/v1/demos/${demoId}/movimientos`,
    forCompany(options, companyId)
  ),

  runDemo: (demoId, companyId, options) => request(
    `/api/v1/demos/${demoId}/ejecutar`, forCompany({ ...options, method: "POST" }, companyId)
  ),
    cancelExecution: (vehicleId, executionId, companyId, options) =>
        request(
            `/api/v1/demos/vehiculo/${vehicleId}/cancelar/${encodeURIComponent(executionId)}`,
            forCompany(
                { ...options, method: "POST" },
                companyId
            )
        ),

    renewDemo: (vehicleId, executionId, companyId, options) => request(
    `/api/v1/demos/vehiculo/${vehicleId}/renovar/${encodeURIComponent(executionId)}`,
    forCompany({
      ...options,
      method: "POST"
    }, companyId)
  ),

  cancelDemo: (vehicleId, companyId, options) => request(
    `/api/v1/demos/vehiculo/${vehicleId}/cancelar`, forCompany({ ...options, method: "POST" }, companyId)
  )
};
