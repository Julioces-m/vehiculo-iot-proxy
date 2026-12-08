import { LOCAL_COMMANDS, sendLocalCommand } from "./twin-bridge.js";

const TWIN_LOCAL_ONLY = true;

import { CONFIG } from "./config.js";
import { bindJoystick } from "./joystick-input.js";
import { createJoystickMotion } from "./joystick-motion.js";
import { hasPermission, isAdministrator } from "./state.js";

const STOP = 11;
const DIRECTIONS = [1, 2, 3, 4];

function rememberLatch(context, unsafe) {
  const key = `vehiculo-iot-detencion:${CONFIG.API_BASE}:${context.vehicle.id_vehiculo}`;
  try {
    if (unsafe === undefined) return sessionStorage.getItem(key) === "1";
    if (unsafe) sessionStorage.setItem(key, "1");
    else sessionStorage.removeItem(key);
  } catch {
    // El bloqueo en memoria continúa si el navegador impide el almacenamiento.
  }
  return false;
}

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
  let motion;
  const joystickElement = get("joystick");

  const tell = (id, text) => { get(id).textContent = text; };
  const company = () => current?.vehicle.id_empresa;
  const allowed = permission => hasPermission(current?.user, permission, company());

  function commandCatalog() {
    if (TWIN_LOCAL_ONLY) {
        return Object.entries(LOCAL_COMMANDS).map(
            ([codigo, nombre]) => ({
                codigo: Number(codigo),
                nombre,
                activo: 1
            })
        );
    }
    if (!current?.detail || !allowed("vehiculos.controlar")) return [];
    // El panel mantiene el bloqueo conservador de soporte administrativo.
    if (isAdministrator(current.user)
        && (!Object.hasOwn(current.vehicle, "id_empresa") || company() !== null)) return [];
    return (current.detail.comandos ?? []).filter(row => Number(row.activo) === 1);
  }

  function permits(code) {
    return commandCatalog().some(row => Number(row.codigo) === code);
  }

  function joystickAvailable() {
    const state = motion?.snapshot();
    return Boolean(motion && permits(STOP) && DIRECTIONS.some(permits)
      && !order && !demoInProgress && !demoAction && !state.active && !state.latched && !state.stopping && !state.moving);
  }

  const deadZone = Number(CONFIG.JOYSTICK_DEAD_ZONE);
  const joystick = bindJoystick(joystickElement, () => motion, joystickAvailable,
    deadZone >= 0 && deadZone < 1 ? deadZone : 0.22);

  function demoCatalog() {
    if (TWIN_LOCAL_ONLY) return [];
    return (current?.detail?.demos ?? []).filter(row => Number(row.activo ?? row.activa) === 1);
  }

  function canExecuteDemo() {
    return commandCatalog().length > 0 && allowed("demos.ejecutar") && demoCatalog().length > 0;
  }

  function renderControls() {
    const codes = new Set(commandCatalog().map(row => Number(row.codigo)));
    const state = motion?.snapshot();
    const joystickBusy = state?.active || state?.moving || state?.stopping || state?.latched;
    joystickElement.setAttribute("aria-disabled", String(!joystickAvailable() && !state?.active));
    for (const button of buttons) {
      const code = Number(button.dataset.command);
      button.disabled = !codes.has(code) || (code === STOP
        ? Boolean(state?.stopping || order?.code === STOP)
        : Boolean(order || joystickBusy));
    }
    picker.disabled = demoCatalog().length === 0;
    run.disabled = !canExecuteDemo() || !picker.value || Boolean(demoAction || demoInProgress || order || joystickBusy);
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
    const contextChanged = next !== current;
    if (contextChanged) {
      joystick.stop();
      order = null;
      demoAction = null;
      demoInProgress = null;
      demoVersion++;
      for (const id of ["command-requested", "command-accepted", "command-reported"]) tell(id, "—");
      tell("command-feedback", "");
      setDemoStatus("Sin actividad", "", "");
    }
    current = next;
    if (contextChanged) {
      motion = (TWIN_LOCAL_ONLY || next) ? createJoystickMotion({
        initiallyLatched: TWIN_LOCAL_ONLY ? false : rememberLatch(next),
        remember: unsafe => { if (!TWIN_LOCAL_ONLY) rememberLatch(next, unsafe); },
        send: code => sendCommand(next, code),
        permits: code => next === current && permits(code),
        changed(state, status) {
          if (next !== current) return;
          tell("joystick-status", status);
          if (!state.active) joystick.stop();
          renderControls();
        }
      }) : null;
    }
    if (!motion) tell("joystick-status", "Selecciona una unidad autorizada.");
    else if (!permits(STOP) || !DIRECTIONS.some(permits)) {
      joystick.stop();
      tell("joystick-status", "Joystick no disponible. Requiere dirección y DETENER autorizados.");
    } else tell("joystick-status", motion.status());
    const text = notice || (current?.detail
      ? !commandCatalog().length ? "El backend no acredita permiso de control para esta unidad."
        : demoCatalog().length && !canExecuteDemo() ? "La sesión puede consultar las demos. La ejecución requiere permiso." : ""
      : "Selecciona un vehículo autorizado para habilitar los controles.");
    tell("control-access", TWIN_LOCAL_ONLY ? "DEMO local - Sin movimientos fisicos" : text);
    for (const button of buttons) {
      const row = commandCatalog().find(command => Number(command.codigo) === Number(button.dataset.command));
      button.title = row?.nombre ?? (button.dataset.command === "11" ? "DETENER no disponible en el catálogo autorizado" : "");
    }
    renderDemos();
  }

  function sendCommand(context, code) {
    if (TWIN_LOCAL_ONLY) {
        const ok = sendLocalCommand(code);
        tell("command-requested", LOCAL_COMMANDS[code] || "Desconocido");
        tell("command-accepted", ok ? "Simulacion local" : "Rechazado");
        tell("command-reported", "Sin ejecucion fisica");
        tell("command-feedback", ok ? "DEMO local" : "Visor no disponible");

        return Promise.resolve({
            confirmed: ok,
            rejected: !ok,
            timestamp: new Date().toISOString()
        });
    }
    const command = commandCatalog().find(row => Number(row.codigo) === code);
    if (!context || context !== current || !command) return Promise.resolve({ rejected: true });
    const action = { code, result: null };
    order = action;
    renderControls();
    tell("command-requested", command.nombre);
    tell("command-accepted", "Pendiente");
    tell("command-reported", "Sin confirmación");
    tell("command-feedback", "Esperando respuesta de la API.");

    action.promise = transmit();
    return action.promise;

    async function transmit() {
      try {
        // DETENER conserva la unidad original si la interacción termina justo
        // al cambiar de selección o al abandonar la página.
        const response = await api.move(context.vehicle.id_vehiculo, code, context.vehicle.id_empresa,
          code === STOP ? { keepalive: true } : { signal: context.signal });
        const event = response?.data;
        const confirmed = response?.status === "ok" && event?.estado === "ejecutado"
          && event.tipo_evento === "movimiento_individual" && Number(event.codigo) === code
          && Number(event.vehiculo_id) === context.vehicle.id_vehiculo
          && typeof event.id_orden === "string" && event.id_orden.length > 0;
        action.result = { confirmed, timestamp: event?.timestamp };
        if (current === context && confirmed) confirmMovement(event);
        if (order === action && current === context) {
          const accepted = response?.status === "ok";
          tell("command-accepted", accepted ? command.nombre : "Respuesta no reconocida");
          tell("command-reported", confirmed ? event.comando || command.nombre : "Sin confirmación");
          tell("command-feedback", confirmed ? "El dispositivo reportó la ejecución."
            : accepted ? "La API aceptó la orden. Falta confirmación del dispositivo." : "La API no confirmó que aceptó la orden.");
        }
      } catch (error) {
        action.result = {
          interrupted: error.detail?.estado === "interrumpido",
          rejected: [400, 401, 403, 404, 422].includes(error.status)
        };
        if (current === context && !context.signal.aborted) {
          if (order === action) {
            tell("command-accepted", "Sin aceptación confirmada");
            tell("command-feedback", error.message);
          }
          if ([401, 403].includes(error.status)) onDenied(error.status);
        }
      } finally {
        if (order === action) {
          order = null;
          renderControls();
        }
      }
      return action.result;
    }
  }

  function handleButton(button) {
    if (button.disabled) return;
    const code = Number(button.dataset.command);
    if (code === STOP) {
      motion?.emergencyStop(order);
      joystick.stop();
    } else {
      sendCommand(current, code);
    }
  }

  function setDemoStatus(label, style, feedback) {
    const element = get("demo-status");
    element.textContent = label;
    element.closest(".demo-status").className = style ? `demo-status ${style}` : "demo-status";
    tell("demo-feedback", feedback);
  }

  async function changeDemo(action) {
    if (TWIN_LOCAL_ONLY) return;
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
    if (TWIN_LOCAL_ONLY) return;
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

  for (const button of buttons) button.addEventListener("click", () => handleButton(button));
  picker.addEventListener("change", showDescription);
  run.addEventListener("click", () => changeDemo("run"));
  cancel.addEventListener("click", () => changeDemo("cancel"));
  return { setContext, onEvent, interrupt: joystick.stop };
}

