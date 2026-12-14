export function bindControlDiagnostics() {
  const details = document.getElementById("control-diagnostics");
  const output = document.getElementById("control-diagnostic-output");
  const copy = document.getElementById("control-diagnostic-copy");
  const entries = [];
  let modality = "manual";

  const render = () => { output.value = entries.join("\n"); };
  function log(event, fields = {}) {
    const values = Object.entries(fields).filter(([, value]) => value != null);
    entries.push(JSON.stringify({ at: new Date().toISOString(), modality, event, ...Object.fromEntries(values) }));
    if (entries.length > 120) entries.shift();
    if (details.open) render();
  }

  details.addEventListener("toggle", render);
  copy.addEventListener("click", async () => {
    render();
    try {
      await navigator.clipboard.writeText(output.value);
      copy.textContent = "Copiado";
    } catch {
      output.focus();
      output.select();
    }
  });
  document.addEventListener("modality:selection", event => {
    const next = event.detail.source;
    if (next === modality) return;
    const previous = modality;
    modality = next;
    log("modalidad", { previous, next });
  });
  document.addEventListener("visibilitychange", () => log("visibilidad", { state: document.visibilityState }));
  window.addEventListener("pagehide", event => log("pagehide", { persisted: event.persisted }));
  window.addEventListener("error", event => log("error-js", { name: errorName(event.error), line: event.lineno }));
  window.addEventListener("unhandledrejection", event => log("promesa-rechazada", { name: errorName(event.reason) }));
  log("página", { navigation: performance.getEntriesByType("navigation")[0]?.type, discarded: document.wasDiscarded === true });
  return log;
}

export function errorName(error) {
  const name = error?.name;
  return ["Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError", "AbortError",
    "TimeoutError", "NotAllowedError", "NotFoundError", "NotReadableError", "OverconstrainedError",
    "InvalidStateError", "OperationError", "SecurityError"].includes(name) ? name : "Error";
}

export function safeCloseReason(reason) {
  if (typeof reason !== "string" || !reason) return undefined;
  const known = /^(?:Panel desconectado|Confirmación de panel incorrecta|Tiempo de autenticación agotado|Error al enviar autenticación|Error de transporte|Policy Violation|[Aa]uthentication (?:failed|required)|[Uu]nauthorized|[Tt]oken (?:expired|invalid)|[Ss]esion expirada|[Ss]esión expirada|[Ss]ervicio no disponible|[Tt]imeout)$/u;
  return known.test(reason) ? reason : "El servidor informó un motivo no reconocido.";
}
