import { hasPermission, isAdministrator } from "./state.js";

export function createControl(api, { confirmMovement, onDenied }) {
  const get = id => document.getElementById(id);
  const buttons = [...document.querySelectorAll("[data-command]")];
  const picker = get("demo-select");
  const run = get("run-demo");
  const cancel = get("cancel-demo");
  let current;
  let order;
  let demoAction;
  let demoInProgress;
  let demoVersion = 0;

  const tell = (id, text) => { get(id).textContent = text; };
  const company = () => current?.vehicle.id_empresa;
  const allowed = permission => hasPermission(current?.user, permission, company());

  function commandCatalog() {
    if (!current?.detail || !allowed("vehiculos.controlar")) return [];
    // La API de movimiento aún no acredita control explícito del administrador
    // en una unidad asignada. La interfaz conserva el bloqueo por defecto.
    if (isAdministrator(current.user)
        && (!Object.hasOwn(current.vehicle, "id_empresa") || company() !== null)) return [];
    return (current.detail.comandos ?? []).filter(row => Number(row.activo) === 1);
  }

  function demoCatalog() {
    return (current?.detail?.demos ?? []).filter(row => Number(row.activo ?? row.activa) === 1);
  }

  function canExecuteDemo() {
    return commandCatalog().length > 0 && allowed("demos.ejecutar") && demoCatalog().length > 0;
  }

  function renderControls() {
    const codes = new Set(commandCatalog().map(row => Number(row.codigo)));
    for (const button of buttons) {
      const code = Number(button.dataset.command);
      button.disabled = !codes.has(code) || Boolean(order && (code !== 11 || order.code === 11));
    }
    picker.disabled = demoCatalog().length === 0;
    run.disabled = !canExecuteDemo() || !picker.value || Boolean(demoAction || demoInProgress);
    cancel.disabled = !canExecuteDemo() || demoAction === "cancel";
  }

  function renderDemos() {
    const selected = picker.value;
    const demos = demoCatalog();
    picker.replaceChildren(...(demos.length
      ? demos.map(demo => new Option(demo.nombre, String(demo.id_demo)))
      : [new Option("Sin secuencias disponibles", "")]));
    if (demos.some(demo => String(demo.id_demo) === selected)) picker.value = selected;
    showDescription();
  }

  function showDescription() {
    const demo = demoCatalog().find(row => String(row.id_demo) === picker.value);
    tell("demo-description", demo?.descripcion || "Selecciona una secuencia disponible.");
    renderControls();
  }

  function setContext(next, notice) {
    if (!next || next.signal !== current?.signal) {
      order = null;
      demoAction = null;
      demoInProgress = null;
      demoVersion++;
      for (const id of ["command-requested", "command-accepted", "command-reported"]) tell(id, "—");
      tell("command-feedback", "");
      setDemoStatus("Sin actividad", "", "");
    }
    current = next;
    const text = notice || (current?.detail
      ? !commandCatalog().length ? "El backend no acredita permiso de control para esta unidad."
        : demoCatalog().length && !canExecuteDemo() ? "La sesión puede consultar las demos. La ejecución requiere permiso." : ""
      : "Selecciona un vehículo autorizado para habilitar los controles.");
    tell("control-access", text);
    for (const button of buttons) {
      const row = commandCatalog().find(command => Number(command.codigo) === Number(button.dataset.command));
      button.title = row?.nombre ?? (button.dataset.command === "11" ? "DETENER no disponible en el catálogo autorizado" : "");
    }
    renderDemos();
  }

  async function send(button) {
    const context = current;
    const code = Number(button.dataset.command);
    const command = commandCatalog().find(row => Number(row.codigo) === code);
    if (!context || !command || button.disabled) return;
    const action = { code };
    order = action;
    renderControls();
    tell("command-requested", command.nombre);
    tell("command-accepted", "Pendiente");
    tell("command-reported", "Sin confirmación");
    tell("command-feedback", "Esperando respuesta de la API.");
    try {
      const response = await api.move(context.vehicle.id_vehiculo, code, company(), { signal: context.signal });
      if (context.signal.aborted) return;
      const event = response?.data;
      const confirmed = Number(event?.codigo) === code && confirmMovement(event);
      if (order !== action) return;
      const accepted = response?.status === "ok";
      tell("command-accepted", accepted ? command.nombre : "Respuesta no reconocida");
      tell("command-reported", confirmed ? event.comando : "Sin confirmación");
      tell("command-feedback", confirmed ? "El dispositivo reportó la ejecución."
        : accepted ? "La API aceptó la orden. Falta confirmación del dispositivo." : "La API no confirmó que aceptó la orden.");
    } catch (error) {
      if (context.signal.aborted) return;
      if ([401, 403].includes(error.status)) onDenied(error.status);
      if (order !== action) return;
      tell("command-accepted", "Sin aceptación confirmada");
      tell("command-feedback", error.message);
    } finally {
      if (order === action) {
        order = null;
        renderControls();
      }
    }
  }

  function setDemoStatus(label, style, feedback) {
    const element = get("demo-status");
    element.textContent = label;
    element.closest(".demo-status").className = style ? `demo-status ${style}` : "demo-status";
    tell("demo-feedback", feedback);
  }

  async function changeDemo(action) {
    const context = current;
    const demo = demoCatalog().find(row => String(row.id_demo) === picker.value);
    if (!context || !canExecuteDemo() || (action === "run" && (!demo || run.disabled))
        || (action === "cancel" && cancel.disabled)) return;

    const previousDemo = demoInProgress;
    const expected = demoVersion;
    if (action === "run") demoInProgress = Number(demo.id_demo);
    demoAction = action;
    renderControls();
    setDemoStatus(action === "run" ? "Ejecución solicitada" : "Cancelación solicitada", "running", "Esperando respuesta de la API.");
    try {
      const response = action === "run"
        ? await api.runDemo(demo.id_demo, company(), { signal: context.signal })
        : await api.cancelDemo(context.vehicle.id_vehiculo, company(), { signal: context.signal });
      if (context.signal.aborted || demoVersion !== expected || demoAction !== action) return;
      const accepted = action === "run" ? response?.status === "en_proceso"
        : ["cancelacion_solicitada", "cancelada"].includes(response?.status);
      setDemoStatus(accepted ? action === "run" ? "Solicitud aceptada" : "Cancelación solicitada"
        : "Respuesta no reconocida", "running",
        accepted ? "Esperando eventos del dispositivo." : "La API no confirmó que aceptó la solicitud.");
      if (!accepted && action === "run") demoInProgress = previousDemo;
    } catch (error) {
      if (context.signal.aborted) return;
      if ([401, 403].includes(error.status)) onDenied(error.status);
      if (demoVersion === expected && demoAction === action) {
        demoInProgress = previousDemo;
        setDemoStatus("Solicitud sin confirmar", "unconfirmed", error.message);
      }
    } finally {
      if (!context.signal.aborted && demoAction === action) {
        demoAction = null;
        renderControls();
      }
    }
  }

  function onEvent(event) {
    if (!current || Number(event?.vehiculo_id) !== current.vehicle.id_vehiculo) return;
    const type = event.tipo_evento;
    if (!["demo_inicio", "demo_movimiento", "demo_detener", "demo_cancelada", "demo_fin", "demo_error"].includes(type)) return;
    const id = Number(event.demo_id);
    if (!Number.isSafeInteger(id) || id <= 0 || (demoInProgress != null && id !== demoInProgress)) return;
    if (id !== demoInProgress && !demoCatalog().some(row => Number(row.id_demo) === id)) return;
    if (type === "demo_detener" && event.estado === "enviada") {
      if (id === demoInProgress) {
        demoVersion++;
        setDemoStatus("Orden DETENER enviada", "running", "Esperando confirmación del dispositivo.");
      }
      return;
    }

    demoVersion++;
    if (type === "demo_inicio" || type === "demo_movimiento") {
      demoInProgress = id;
      const description = type === "demo_inicio" ? "Inicio reportado por el servidor."
        : `Paso ${event.orden ?? "—"}: ${event.comando ?? "Movimiento"}`;
      setDemoStatus(type === "demo_inicio" ? "En ejecución" : "Paso reportado", "running", description);
    } else {
      const stopped = type === "demo_detener"
        ? Number(event.codigo) === 11 && event.estado === "ejecutado"
        : event.parada_confirmada === true;
      const label = { demo_detener: "Detención", demo_cancelada: "Cancelada", demo_fin: "Finalizada", demo_error: "Error de demo" }[type];
      setDemoStatus(label, stopped ? "stopped" : "unconfirmed",
        stopped ? "Parada confirmada por el dispositivo." : "Parada sin confirmar.");
      if (type !== "demo_detener") demoInProgress = null;
    }
    renderControls();
  }

  for (const button of buttons) button.addEventListener("click", () => send(button));
  picker.addEventListener("change", showDescription);
  run.addEventListener("click", () => changeDemo("run"));
  cancel.addEventListener("click", () => changeDemo("cancel"));
  return { setContext, onEvent };
}
