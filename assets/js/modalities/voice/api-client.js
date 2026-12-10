export class RequestError extends Error {
  constructor(status, detail) {
    super({
      401: "Sesión requerida, vencida o inválida.",
      403: "La cuenta no tiene permiso para esta operación.",
      429: "Se alcanzó un límite de solicitudes.",
      503: "Servicio o dispositivo no disponible.",
      504: "Se agotó el tiempo de espera. La ejecución puede ser incierta.",
    }[status] || "La solicitud devolvió HTTP " + status + ".");
    if (detail?.error?.mensaje && typeof detail.error.mensaje === "string") this.message = detail.error.mensaje;
    this.status = status;
  }
}

export async function requestJSON(url, options = {}, timeout = 12000, onStatus = () => {}) {
  const ownSignal = AbortSignal.timeout(timeout);
  const signal = options.signal ? AbortSignal.any([ownSignal, options.signal]) : ownSignal;
  let response;
  try {
    response = await fetch(url, {...options, signal, redirect: "error", cache: "no-store"});
    onStatus(response.status);
    const content = await response.json().catch(error => {
      if (!response.ok) return null;
      if (signal.aborted) throw error;
      throw new Error("El servicio devolvió un JSON inválido.");
    });
    if (!response.ok) throw new RequestError(response.status, content);
    return content;
  } catch (error) {
    if (ownSignal.aborted) throw new RequestError(504);
    throw error;
  }
}
