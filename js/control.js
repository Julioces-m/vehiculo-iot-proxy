import { runLocalSequence } from "./twin-sequences.js";
import { LOCAL_COMMANDS, sendLocalCommand } from "./twin-bridge.js";

import { getTwinMode, getTwinLink } from "./twin-sync.js";

// TWIN_REAL_ARMING_V1

const isDemo = () => getTwinMode() === "DEMO";
const SEQUENCES_ENABLED = false;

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

  let armed = false;
  let armPending = false;
  let armAttempt = 0;
  let pulseTimer;
  let motionGeneration = 0;

  const armPanel = document.createElement("div");
  armPanel.className = "twin-arm-panel";

  const armStatus = document.createElement("p");
  const armButton = document.createElement("button");

  armButton.type = "button";
  armButton.className = "btn btn-warning";

  armPanel.append(armStatus, armButton);
  joystickElement.before(armPanel);

  function realReady() {
    const link = getTwinLink();
    // DIAGNOSTICO_REAL_54
    console.table({
        modo: getTwinMode(),
        apiDisponible: link.apiReady,
        wssAutenticado: link.connected,
        dispositivoConectado: link.presence,
        vehiculoWSS: link.vehicleId,
        vehiculoSeleccionado: current?.vehicle?.id_vehiculo,
        contextoDisponible: Boolean(current),
        detalleDisponible: Boolean(current?.detail),
        controladorDisponible: Boolean(motion),
        permisoSTOP: permits(STOP),
        permisoDireccion: DIRECTIONS.some(permits)
    });


    return Boolean(
      current &&
      current.detail &&
      motion &&
      link.apiReady &&
      link.connected &&
      link.presence === true &&
      link.vehicleId === current.vehicle.id_vehiculo &&
      permits(STOP) &&
      DIRECTIONS.some(permits)
    );
  }

  function renderArm() {
    armPanel.hidden = isDemo();

    if (isDemo()) return;

    armButton.textContent = armed
      ? "DESARMAR REAL"
      : armPending
      ? "CANCELAR ARMADO"
      : "ARMAR CONTROL REAL";

    armButton.disabled =
      !armed && !armPending && !realReady();

    armButton.className = armed
      ? "btn btn-danger"
      : "btn btn-warning";

    armStatus.textContent = armed
      ? "REAL ARMADO - Movimientos autorizados"
      : armPending
      ? "Verificando parada del dispositivo..."
      : realReady()
      ? "REAL DESARMADO - Listo para verificar STOP"
      : "REAL BLOQUEADO - Comprueba API, WSS y dispositivo";
  }

  function disarm(reason = "Control REAL desarmado") {

    console.warn("[DESARME54]", {
        motivo: reason,
        conexion: getTwinLink(),
        armado: armed,
        pendiente: armPending,
        joystick: motion?.snapshot(),
        hora: new Date().toISOString()
    });
    const wasLive = armed || armPending;

    armed = false;
    armPending = false;
    armAttempt++;

    clearTimeout(pulseTimer);

    if (wasLive && !isDemo()) {
      joystick.stop();

      if (current && motion && permits(STOP)) {
        motion.emergencyStop(order);
      }

      document.dispatchEvent(new CustomEvent("twin:stop"));

      tell("command-feedback", reason);
    }

    renderControls();
  }

  
  function confirmRealSafety() {
    return new Promise(resolve => {
      const dialog = document.createElement("dialog");

      dialog.style.cssText =
        "background:#202428;color:white;" +
        "border:1px solid #eab308;border-radius:14px;" +
        "padding:25px;max-width:460px;width:90%;";

      dialog.innerHTML = `
        <h4>Autorizar control REAL</h4>

        <p>Comprueba las condiciones de seguridad:</p>

        <label>
          <input type="checkbox" data-safety>
          Zona de movimiento despejada.
        </label>

        <br><br>

        <label>
          <input type="checkbox" data-safety>
          Corte fisico de alimentacion disponible.
        </label>

        <br><br>

        <label>
          <input type="checkbox" data-safety>
          Prueba autorizada y supervisada.
        </label>

        <br><br>

        <button type="button" class="btn btn-warning"
          data-accept disabled>
          CONFIRMAR ARMADO
        </button>

        <button type="button" class="btn btn-secondary"
          data-cancel>
          CANCELAR
        </button>
      `;

      document.body.append(dialog);

      const checks = [...dialog.querySelectorAll("[data-safety]")];
      const accept = dialog.querySelector("[data-accept]");

      function finish(value) {
        dialog.remove();
        resolve(value);
      }

      for (const check of checks) {
        check.addEventListener("change", () => {
          accept.disabled = !checks.every(c => c.checked);
        });
      }

      accept.onclick = () => {
        finish(checks.every(c => c.checked));
      };

      dialog.querySelector("[data-cancel]").onclick =
        () => finish(false);

      dialog.addEventListener("cancel", event => {
        event.preventDefault();
        finish(false);
      });

      dialog.showModal();
    });
  }

  async function armReal() {
    if (isDemo() || !realReady() || armed || armPending) return;

    const accepted = await confirmRealSafety();

    if (!accepted || !realReady() || isDemo()) return;

    const attempt = ++armAttempt;
    const context = current;

    armPending = true;
    renderControls();

    try {
      await motion.emergencyStop(order);

      if (attempt !== armAttempt ||
          current !== context ||
          isDemo()) return;

      const state = motion.snapshot();

      if (!realReady() || state.latched || state.stopping) {
        tell("command-feedback",
          "No se pudo confirmar una parada segura.");
        return;
      }

      armed = true;

      tell("command-feedback",
        "REAL armado. Movimientos breves autorizados.");
    } catch {
      tell("command-feedback",
        "No fue posible armar el control REAL.");
    } finally {
      if (attempt === armAttempt) {
        armPending = false;
        renderControls();
      }
    }
  }

  const tell = (id, text) => { get(id).textContent = text; };
  const company = () => current?.vehicle.id_empresa;
  const allowed = permission => hasPermission(current?.user, permission, company());

  function commandCatalog() {
    if (isDemo()) {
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
    if (!isDemo() && (!armed || !realReady())) return false;
    const state = motion?.snapshot();
    return Boolean(motion && permits(STOP) && DIRECTIONS.some(permits)
      && !order && !demoInProgress && !demoAction && !state.active && !state.latched && !state.stopping && !state.moving);
  }

  const deadZone = Number(CONFIG.JOYSTICK_DEAD_ZONE);
  const joystick = bindJoystick(joystickElement, () => motion, joystickAvailable,
    deadZone >= 0 && deadZone < 1 ? deadZone : 0.22);


  // TWIN_LOCAL_SEQUENCES_V1

  let localDemoController = null;

  function cancelLocalDemo() {
    if (!localDemoController) return;

    localDemoController.abort();
    sendLocalCommand(STOP);
  }

  async function executeLocalDemo() {
    if (!isDemo() || !current || run.disabled ||
        localDemoController) return;

    const demo = demoCatalog().find(
      row => String(row.id_demo) === picker.value
    );

    if (!demo) return;

    const context = current;
    const controller = new AbortController();

    localDemoController = controller;
    demoInProgress = Number(demo.id_demo);
    demoAction = "local";

    renderControls();

    setDemoStatus(
      "Consultando pasos",
      "running",
      "Obteniendo secuencia original de RDS."
    );

    try {
      const steps = await api.demoSteps(
        demo.id_demo,
        company(),
        { signal: controller.signal }
      );

      controller.signal.throwIfAborted();

      await runLocalSequence(steps, {
        signal: controller.signal,

        canContinue: () =>
          isDemo() &&
          current === context &&
          !controller.signal.aborted,

        onStep(step) {
          setDemoStatus(
            `Paso ${step.index}/${step.total}`,
            "running",
            `${step.nombre} - ${step.duracion} ms`
          );
        }
      });

      setDemoStatus(
        "Finalizada",
        "stopped",
        "Secuencia virtual completada."
      );

    } catch (error) {
      const cancelled = controller.signal.aborted;

      setDemoStatus(
        cancelled ? "Cancelada" : "Error",
        cancelled ? "stopped" : "unconfirmed",
        cancelled
          ? "Simulacion detenida."
          : error.message
      );

    } finally {
      if (localDemoController === controller) {
        localDemoController = null;
        demoInProgress = null;
        demoAction = null;
        renderControls();
      }
    }
  }

  function demoCatalog() {
    if (!isDemo() && !SEQUENCES_ENABLED) return [];
    return (current?.detail?.demos ?? []).filter(row => Number(row.activo ?? row.activa) === 1);
  }

  function canExecuteDemo() {
    if (isDemo()) {
      return Boolean(current && allowed("demos.ver") &&
        demoCatalog().length > 0);
    }

    return commandCatalog().length > 0 &&
      allowed("demos.ejecutar") &&
      demoCatalog().length > 0;
  }

  function renderControls() {
    const codes = new Set(commandCatalog().map(row => Number(row.codigo)));
    const state = motion?.snapshot();
    const joystickBusy = state?.active || state?.moving || state?.stopping || state?.latched;
    joystickElement.setAttribute("aria-disabled", String(!joystickAvailable() && !state?.active));
    for (const button of buttons) {
      const code = Number(button.dataset.command);
      button.disabled = !codes.has(code)
        || (!isDemo() && code !== STOP && (!armed || !realReady()))
        || (code === STOP
        ? Boolean(state?.stopping || order?.code === STOP)
        : Boolean(order || joystickBusy));
    }
    picker.disabled = demoCatalog().length === 0;
    run.disabled = !canExecuteDemo() || !picker.value || Boolean(demoAction || demoInProgress || order || joystickBusy);
    cancel.disabled = isDemo()
      ? !localDemoController
      : !canExecuteDemo() || demoAction === "cancel";
    renderArm();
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

  function setContext(next, notice, force = false) {
    const contextChanged = force || next !== current;

    if (contextChanged) cancelLocalDemo();

    if (contextChanged && (armed || armPending)) {
      disarm("Cambio de contexto. Control desarmado.");
    }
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
      const generation = ++motionGeneration;
      motion = (isDemo() || next) ? createJoystickMotion({
        initiallyLatched: isDemo() ? false : rememberLatch(next),
        remember: unsafe => { if (!isDemo()) rememberLatch(next, unsafe); },
        send: code => generation === motionGeneration
          ? sendCommand(next, code)
          : Promise.resolve({ rejected: true }),
        permits: code => generation === motionGeneration
          && next === current && permits(code),
        changed(state, status) {
          if (next !== current || generation !== motionGeneration) return;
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
    tell("control-access", isDemo() ? "DEMO local - Sin movimientos fisicos" : text);
    for (const button of buttons) {
      const row = commandCatalog().find(command => Number(command.codigo) === Number(button.dataset.command));
      button.title = row?.nombre ?? (button.dataset.command === "11" ? "DETENER no disponible en el catálogo autorizado" : "");
    }
    renderDemos();
  }

  function sendCommand(context, code) {

    console.info("[ENVIO54]", {
        codigo: code,
        modo: getTwinMode(),
        armado: armed,
        joystick: motion?.snapshot(),
        hora: new Date().toISOString()
    });
    if (isDemo()) {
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
    if (!isDemo() && code !== STOP && (!armed || !realReady())) {
      return Promise.resolve({ rejected: true });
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

    clearTimeout(pulseTimer);

    if (code !== STOP) {
      pulseTimer = setTimeout(() => {
        if (current === context && !isDemo()) {
          motion?.emergencyStop(order);
          joystick.stop();
        }
      }, 1000);
    }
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

        console.info("[ACK54]", {
            codigo: code,
            confirmado: confirmed,
            estado: event?.estado,
            orden: event?.id_orden,
            timestamp: event?.timestamp
        });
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
    if (Number(button.dataset.command) === STOP) {
      cancelLocalDemo();
    }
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
    if (isDemo()) {
      if (action === "cancel") cancelLocalDemo();
      else if (action === "run") await executeLocalDemo();
      return;
    }
    if (!SEQUENCES_ENABLED) return;
    if (isDemo()) return;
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
    if (isDemo()) return;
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
  armButton.addEventListener("click", () => {
    if (armed || armPending) disarm();
    else armReal();
  });

  document.addEventListener("twin:link", () => {
    if ((armed || armPending) && !realReady()) {
      disarm("Conexion perdida. Rearmado manual requerido.");
    } else {
      renderControls();
    }
  });

  document.addEventListener("twin:before-mode", event => {
    if (localDemoController) {
      event.preventDefault();
      cancelLocalDemo();
      return;
    }
    if (!isDemo() &&
        (armed || armPending || order || motion?.snapshot().stopping)) {
      event.preventDefault();

      disarm("Deteniendo REAL. Espera confirmacion y vuelve a seleccionar DEMO.");
      return;
    }

    joystick.stop();

    if (isDemo()) sendLocalCommand(STOP);
  });

  document.addEventListener("twin:mode", () => {
    armed = false;
    armPending = false;
    armAttempt++;

    setContext(current, "", true);
  });

  function interruptAll() {
    cancelLocalDemo();
    joystick.stop();

    if (!isDemo()) {
      disarm("Interaccion interrumpida. REAL desarmado.");
    }
  }

  window.addEventListener("blur", interruptAll);
  window.addEventListener("pagehide", interruptAll);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) interruptAll();
  });

  return {
    setContext,
    onEvent,
    interrupt: interruptAll
  };
}








