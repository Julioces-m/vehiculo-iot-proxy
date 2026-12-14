import { createInputManager } from "./modalities/input-manager.js?v=gestos-real-v1";
// TWIN_MULTIMODAL_CONTROL_V1

import { runLocalSequence } from "./twin-sequences.js";
import { LOCAL_COMMANDS, sendLocalCommand } from "./twin-bridge.js";

import {
    getTwinMode,
    getTwinLink,
    authorizeTwinExecution,
    clearTwinExecution
} from "./twin-sync.js";

import { createRealSequence } from "./twin-real-sequence.js";

// TWIN_REAL_ARMING_V1

const isDemo = () => getTwinMode() === "DEMO";
const SEQUENCES_ENABLED = true; // Solo excavadora original, con catálogo y armado verificados.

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

export function createControl(api, { confirmMovement, onDenied, log = () => {} }) {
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
  let auxiliaryPulse;
  let safetyPrompt = false;
  let safetyConsent;
  let armFailure = "";
  let verifiedStop;
  let blurred = false;
  let focusTimer;
  let reportedArmState;

  const armPanel = document.createElement("div");
  armPanel.className = "twin-arm-panel";

  const armStatus = document.createElement("p");
  const armButton = document.createElement("button");

  armStatus.id = "real-arm-status";
  armStatus.setAttribute("role", "status");
  armButton.type = "button";
  armButton.setAttribute("aria-describedby", armStatus.id);
  armButton.className = "btn btn-warning";

  armPanel.append(armStatus, armButton);
  get("modalities-panel").querySelector("nav").after(armPanel);

  function safetyBlockReason() {
    if (!current || current.signal?.aborted || !current.user) return "Selecciona un vehículo con una sesión válida.";
    if (!navigator.onLine) return "El navegador está sin conexión.";
    const link = getTwinLink();
    if (!link.apiReady) return "La API no está disponible.";
    if (!link.connected || link.vehicleId !== current.vehicle.id_vehiculo) return "WSS sin autenticar para este vehículo.";
    if (link.presence !== true) return "El dispositivo no está disponible.";
    if (!current.detail || current.detailVerified === false || !motion) return "La API no pudo verificar el vehículo.";
    if (!allowed("vehiculos.monitorear") || !allowed("vehiculos.controlar") ||
        !permits(STOP) || !DIRECTIONS.some(permits)) return "Faltan permisos o comandos activos de control.";
    return "";
  }

  function realBlockReason() {
    return safetyBlockReason() ||
      (blurred || document.hidden || !document.hasFocus() || get("dashboard").hidden ||
        document.querySelector('[data-view="control"]').hidden ? "Vuelve a la pestaña de control." : "");
  }

  const realReady = () => realBlockReason() === "";

  function armBlockReason() {
    return realBlockReason() ||
      (selectedModality !== "manual" && !auxiliaryAvailable() ? "Modalidad no autorizada para esta unidad." : "") ||
      (auxiliaryPulse || sequenceBusy() || motion?.snapshot().stopping ? "Hay una maniobra o detención en curso." : "");
  }

  function renderArm() {
    armPanel.hidden = isDemo();
    if (isDemo()) return;

    const blocked = armBlockReason();
    const issue = (armed ? realBlockReason() : blocked) || armFailure ||
      (motion?.snapshot().latched ? "Detención sin confirmar. Verifica DETENER al reintentar." : "");
    const state = armPending ? "VERIFICANDO" : issue ? "BLOQUEADO" : armed ? "ARMADO" : "DESARMADO";
    if (reportedArmState !== state) {
      log("armado", { previous: reportedArmState, next: state, reason: state === "BLOQUEADO" ? issue : undefined });
      reportedArmState = state;
    }
    armStatus.dataset.state = state;
    armStatus.textContent = safetyPrompt
      ? state + " · Confirma que la zona está despejada, hay un corte físico disponible y la prueba está autorizada y supervisada."
      : state + (state === "BLOQUEADO" ? " · " + issue : "");
    armButton.textContent = armed ? "DESARMAR REAL" : armPending ? "CANCELAR ARMADO"
      : safetyPrompt ? "CONFIRMAR ARMADO" : "ARMAR CONTROL REAL";
    armButton.disabled = !armed && !armPending && Boolean(blocked);
    armButton.className = armed ? "btn btn-danger" : "btn btn-warning";
  }

  function disarm(reason = "Control REAL desarmado", {
    closeAuxiliary = true, forceStop = false, keepConsent = false
  } = {}) {
    const wasLive = armed || armPending;
    if (wasLive) log("desarmado", { previous: armed ? "ARMADO" : "VERIFICANDO", next: "DESARMADO", reason });
    clearTimeout(focusTimer);

    armed = false;
    armPending = false;
    armAttempt++;
    safetyPrompt = false;
    armFailure = "";
    if (!keepConsent) safetyConsent = undefined;

    clearTimeout(pulseTimer);

    let stopping;
    if (!isDemo()) {
      if (realSequence.isRunning()) {
        realSequence.cancel(reason);
        clearTwinExecution();
      }

      if (auxiliaryPulse) {
        stopping = stopAuxiliaryPulse();
      } else if ((wasLive || forceStop) && current && motion && (permits(STOP) || verifiedStop)) {
        const controller = motion;
        stopping = controller.emergencyStop(order).then(() => !controller.snapshot().latched);
      }

      joystick.stop();
      if (closeAuxiliary) releaseAuxiliary(reason);
      tell("command-feedback", reason);
    }

    renderControls();
    return stopping ?? false;
  }

  
  async function armReal() {
    if (isDemo() || armBlockReason() || armed || armPending) return;
    armFailure = "";
    if (!safetyPrompt && !(safetyConsent?.context === current && performance.now() < safetyConsent.expires)) {
      safetyPrompt = true;
      renderArm();
      return;
    }
    if (safetyPrompt) safetyConsent = { context: current, expires: performance.now() + 60_000 };
    safetyPrompt = false;
    const attempt = ++armAttempt;
    const context = current;
    const source = selectedModality;

    armPending = true;
    renderControls();

    try {
      await motion.emergencyStop(order);

      if (attempt !== armAttempt || current !== context || isDemo() || source !== selectedModality) return;
      const state = motion.snapshot();
      if (!realReady() || state.latched || state.stopping) {
        armFailure = realBlockReason() || "DETENER no fue confirmado por el dispositivo.";
        safetyConsent = undefined;
        return;
      }
      armed = true;
    } catch {
      if (attempt === armAttempt) {
        armFailure = "No se pudo verificar DETENER.";
        safetyConsent = undefined;
      }
    } finally {
      if (attempt === armAttempt) {
        armPending = false;
        renderControls();
      }
    }
  }

  const tell = (id, text) => {
    get(id).textContent = text;
    if (id === "command-feedback") get("auxiliary-feedback").textContent = text;
  };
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
    if (selectedModality !== "manual" || inputManager.isBusy()) return false;
    if (!isDemo() && (!armed || !realReady())) return false;
    const state = motion?.snapshot();
    return Boolean(motion && permits(STOP) && DIRECTIONS.some(permits)
      && !order && !sequenceBusy() && !state.active && !state.latched && !state.stopping && !state.moving);
  }

  const deadZone = Number(CONFIG.JOYSTICK_DEAD_ZONE);
  const joystick = bindJoystick(joystickElement, () => motion, joystickAvailable,
    deadZone >= 0 && deadZone < 1 ? deadZone : 0.22);


  // TWIN_LOCAL_SEQUENCES_V1

  let localDemoController = null;

  // TWIN_REAL_SEQUENCE_INTEGRATION_V1

  const realSequence = createRealSequence({
    api,

    canContinue: context => Boolean(
      realSequenceAllowed() &&
      !isDemo() &&
      armed &&
      selectedModality === "manual" &&
      current === context &&
      !context?.signal?.aborted &&
      !document.hidden &&
      realReady() &&
      allowed("demos.ejecutar") &&
      allowed("vehiculos.controlar") &&
      !motion?.snapshot().latched &&
      !motion?.snapshot().stopping
    ),

    authorizeExecution: authorizeTwinExecution,
    clearExecution: clearTwinExecution,

    onStatus(label, feedback) {
      setDemoStatus(
        label,
        realSequence.isRunning() ? "running" : "stopped",
        feedback
      );

      renderControls();
    },

    onUnsafe(reason) {
      if (current) rememberLatch(current, true);

      armed = false;
      armPending = false;
      safetyConsent = undefined;
      armAttempt++;

      clearTimeout(pulseTimer);
      clearTwinExecution();

      joystick.stop();

      if (current && motion && permits(STOP)) {
        motion.emergencyStop(order);
      }

      setDemoStatus(
        "Parada sin confirmar",
        "unconfirmed",
        reason
      );

      renderControls();
    }
  });

  // TWIN_EXCLUSIVE_CONTROL_V2

  let selectedModality = "manual";

  document.addEventListener("modality:selection", event => {
    selectedModality = event.detail.source;
    renderControls();
  });

  const inputManager = createInputManager({
    getMode: getTwinMode,

    dispatch: sendLocalCommand,
    real: {
      ready: () => armed && auxiliaryAvailable(),
      disarm: reason => disarm(reason),
      permits: auxiliaryPermits,
      start: startAuxiliaryPulse,
      stop: stopAuxiliaryPulse,
      emergencyStop: () => disarm("DETENER solicitado. REAL desarmado.", {
        closeAuxiliary: false, forceStop: true
      })
    },

    canAcquire: source => {
      if (selectedModality !== source) return false;
      const state = motion?.snapshot();

      return Boolean(
        motion &&
        !document.hidden &&
        !document.querySelector('[data-view="control"]').hidden &&
        !document.getElementById("dashboard").hidden &&
        !order &&
        !sequenceBusy() &&
        !state.active &&
        !state.moving &&
        !state.stopping &&
        !state.latched
      );
    },

    onChange(state) {
      renderControls();

      document.dispatchEvent(
        new CustomEvent("modality:state", {
          detail: state
        })
      );
    }
  });

  function auxiliaryPermits(code) {
    return commandCatalog().some(row =>
      Number(row.codigo) === code && row.nombre === LOCAL_COMMANDS[code]);
  }

  function auxiliaryAuthorized() {
    return (
      Number(current?.vehicle?.id_vehiculo) === 1 &&
      company() === null &&
      auxiliaryPermits(STOP) &&
      DIRECTIONS.some(auxiliaryPermits)
    );
  }

  function auxiliaryAvailable() {
    return isDemo() || (auxiliaryAuthorized() && realReady());
  }

  function startAuxiliaryPulse(code, duration = 500, onProgress) {
    const state = motion?.snapshot();
    let blocked;
    if (!Number.isInteger(duration) || duration < 500 || duration > 1000) blocked = "Duración no autorizada.";
    else if (!armed || !auxiliaryAvailable() || !auxiliaryPermits(code) || !state) blocked = "Control REAL no disponible.";
    else if (state.latched) blocked = "DETENER sin confirmar. Rearmado requerido.";
    else if (state.stopping || order?.code === STOP || auxiliaryPulse?.stopping) blocked = "DETENER pendiente.";
    else if (auxiliaryPulse || order || sequenceBusy() || state.active || state.moving) blocked = "Otra maniobra está en curso.";
    if (blocked) {
      onProgress?.("blocked", blocked);
      return null;
    }

    const pulse = { controller: motion, onProgress };
    const completion = new Promise(resolve => { pulse.finish = resolve; });
    auxiliaryPulse = pulse;
    const acknowledgement = sendCommand(current, code, true, () => onProgress?.("sent"));
    pulse.order = order;
    pulse.timer = setTimeout(stopAuxiliaryPulse, duration);
    acknowledgement.then(result => {
      onProgress?.(result.confirmed ? "confirmed" : result.rejected ? "rejected" : "unconfirmed");
      if (!result.confirmed && auxiliaryPulse === pulse) stopAuxiliaryPulse();
    });
    return completion;
  }

  function stopAuxiliaryPulse() {
    const pulse = auxiliaryPulse;
    if (!pulse) return false;
    if (pulse.stopping) return pulse.stopping;
    clearTimeout(pulse.timer);
    pulse.onProgress?.("stopping");
    pulse.stopping = pulse.controller.emergencyStop(pulse.order).then(async () => {
      const acknowledged = await pulse.order?.promise;
      const stopped = !pulse.controller.snapshot().latched;
      pulse.onProgress?.(stopped ? "stopped" : "unsafe");
      if (auxiliaryPulse === pulse) auxiliaryPulse = null;
      if (motion === pulse.controller && (!acknowledged?.confirmed || !stopped) && armed) {
        armed = false;
        safetyConsent = undefined;
        releaseAuxiliary("Movimiento o detención sin confirmar. Rearmado requerido.");
      }
      pulse.finish(Boolean(acknowledged?.confirmed && stopped));
      renderControls();
      return stopped;
    });
    return pulse.stopping;
  }

  function releaseAuxiliary(reason) {
    if (inputManager.isBusy()) {
      inputManager.release(reason);
    }

    document.dispatchEvent(
      new CustomEvent("modality:interrupt", {
        detail: { reason }
      })
    );
  }

  function sequenceBusy() {
    return Boolean(
      localDemoController ||
      realSequence.isRunning() ||
      demoAction ||
      demoInProgress
    );
  }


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

  function realSequenceAllowed() {
    if (!SEQUENCES_ENABLED || Number(current?.vehicle?.id_vehiculo) !== 1 || company() !== null) return false;
    if (!allowed("demos.ejecutar") || !allowed("vehiculos.controlar")) return false;
    const catalog = commandCatalog();
    return Object.entries(LOCAL_COMMANDS).every(([code, name]) =>
      catalog.some(row => Number(row.codigo) === Number(code) && row.nombre === name));
  }

  function demoCatalog() {
    if (!isDemo() && !realSequenceAllowed()) return [];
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
        : Boolean(order || joystickBusy || auxiliaryPulse || sequenceBusy() || inputManager.isBusy() || selectedModality !== "manual"));
    }
    picker.disabled =
      demoCatalog().length === 0 || sequenceBusy();
    run.disabled = !canExecuteDemo() || !picker.value || Boolean(sequenceBusy() || order || joystickBusy || inputManager.isBusy() || selectedModality !== "manual")
      || (!isDemo() && (!armed || !realReady()));
    cancel.disabled = isDemo()
      ? !localDemoController
      : !realSequence.isRunning();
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
    tell("demo-description", !isDemo() && !realSequenceAllowed()
      ? "Secuencias REAL restringidas a la excavadora original con catálogo y permisos verificados."
      : demo?.descripcion || (demoCatalog().length ? "Selecciona una secuencia disponible." : "No hay secuencias activas autorizadas para esta unidad."));
    renderControls();
  }

  function setContext(next, notice, force = false) {
    const contextChanged = force || next !== current;

    if (contextChanged) {
      safetyConsent = undefined;
      safetyPrompt = false;
      armFailure = "";
      if (armed || armPending) disarm("Cambio de contexto. Control desarmado.");
      else releaseAuxiliary("Cambio de contexto");
      cancelLocalDemo();

      if (realSequence.isRunning()) {
        realSequence.cancel("Cambio de contexto");
      }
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
      verifiedStop = undefined;
      const generation = ++motionGeneration;
      motion = (isDemo() || next) ? createJoystickMotion({
        initiallyLatched: isDemo() ? false : rememberLatch(next),
        remember: unsafe => { if (!isDemo()) rememberLatch(next, unsafe); },
        send: code => generation === motionGeneration
          ? sendCommand(next, code)
          : Promise.resolve({ rejected: true }),
        permits: code => generation === motionGeneration && next === current && permits(code) &&
          (isDemo() || code === STOP || (armed && realReady())),
        changed(state, status) {
          if (next !== current || generation !== motionGeneration) return;
          tell("joystick-status", status);
          if (!state.active) joystick.stop();
          renderControls();
        }
      }) : null;
    }
    if (!isDemo() && permits(STOP)) {
      verifiedStop = commandCatalog().find(row => Number(row.codigo) === STOP);
    }
    if (!isDemo() && (armed || armPending) &&
        ((safetyBlockReason() || (selectedModality !== "manual" && !auxiliaryAuthorized())) ||
         (inputManager.snapshot().activeCode !== null && !auxiliaryPermits(inputManager.snapshot().activeCode)))) {
      disarm(safetyBlockReason() || "Autorización del comando perdida.");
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
    document.dispatchEvent(new Event("modality:availability"));
  }

  function sendCommand(context, code, auxiliary = false, onSent) {
    if (code !== STOP && (sequenceBusy() ||
        (!auxiliary && (inputManager.isBusy() || selectedModality !== "manual")))) {
      return Promise.resolve({ rejected: true });
    }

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

    const command = commandCatalog().find(row => Number(row.codigo) === code)
      ?? (code === STOP ? verifiedStop : undefined);
    if (!context || context !== current || !command) return Promise.resolve({ rejected: true });
    const action = { code, result: null };
    order = action;
    renderControls();
    tell("command-requested", command.nombre);
    tell("command-accepted", "Pendiente");
    tell("command-reported", "Sin confirmación");
    tell("command-feedback", "Esperando respuesta de la API.");

    log("orden REST", { code, auxiliary });
    action.promise = transmit();

    clearTimeout(pulseTimer);

    if (code !== STOP && !auxiliary) {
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
          code === STOP ? { keepalive: true } : {
            signal: context.signal,
            canSend: () => {
              const permitted = order === action && context === current && !isDemo() && armed &&
                realReady() && (auxiliary ? auxiliaryAvailable() && auxiliaryPermits(code) : permits(code));
              if (permitted) onSent?.();
              return permitted;
            }
          });
        const event = response?.data;
        const confirmed = response?.status === "ok" && event?.estado === "ejecutado"
          && event.tipo_evento === "movimiento_individual" && Number(event.codigo) === code
          && Number(event.vehiculo_id) === context.vehicle.id_vehiculo
          && typeof event.id_orden === "string" && event.id_orden.length > 0;
        action.result = { confirmed, timestamp: event?.timestamp };
        log("ACK REST", { code, confirmed });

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
          tell("command-feedback", confirmed ? "Confirmado por el dispositivo · " + command.nombre
            : accepted ? "La API aceptó la orden. Falta confirmación del dispositivo." : "La API no confirmó que aceptó la orden.");
        }
      } catch (error) {
        log("ACK REST", { code, confirmed: false, http: error.status });
        action.result = {
          interrupted: error.detail?.estado === "interrumpido",
          rejected: [400, 401, 403, 404, 422].includes(error.status) || error.detail?.estado === "envio_cancelado"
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
    const code = Number(button.dataset.command);
    if (code === STOP && !isDemo()) {
      if (!button.disabled) disarm("DETENER solicitado. REAL desarmado.", { forceStop: true });
      return;
    }
    if (code === STOP) {
      releaseAuxiliary("DETENER manual");
      cancelLocalDemo();
    } else if (selectedModality !== "manual" || inputManager.isBusy()) {
      return;
    }
    if (button.disabled) return;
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

    if (action === "cancel") {
      await realSequence.cancel();
      return;
    }

    if (!realSequenceAllowed() ||
        !armed ||
        !realReady() ||
        !canExecuteDemo() ||
        run.disabled ||
        sequenceBusy()) return;

    const context = current;

    const demo = demoCatalog().find(
      row => String(row.id_demo) === picker.value
    );

    if (!context || !demo) return;

    await realSequence.start(
      context,
      Number(demo.id_demo)
    );

    renderControls();
  }


  function onEvent(event) {
    if (isDemo()) return;

    realSequence.onEvent(event);

    renderControls();
  }


  for (const button of buttons) button.addEventListener("click", () => handleButton(button));
  picker.addEventListener("change", showDescription);
  run.addEventListener("click", () => changeDemo("run"));
  cancel.addEventListener("click", () => changeDemo("cancel"));
  armButton.addEventListener("click", () => {
    if (armed || armPending) disarm(undefined, { keepConsent: armed });
    else armReal();
  });
  armButton.addEventListener("keydown", event => {
    if (event.key !== "Escape" || !safetyPrompt) return;
    safetyPrompt = false;
    renderArm();
  });

  function refreshAvailability() {
    const issue = safetyBlockReason() || (selectedModality !== "manual" && !auxiliaryAuthorized()
      ? "Modalidad auxiliar no autorizada para esta unidad." : "");
    if (issue) {
      safetyConsent = undefined;
      safetyPrompt = false;
      if (!isDemo() && (armed || armPending)) disarm(issue);
    }
    renderControls();
    document.dispatchEvent(new Event("modality:availability"));
  }
  document.addEventListener("twin:link", refreshAvailability);
  window.addEventListener("focus", () => {
    blurred = false;
    clearTimeout(focusTimer);
    refreshAvailability();
  });
  window.addEventListener("offline", () => { if (!isDemo()) interruptAll("El navegador está sin conexión."); });

  document.addEventListener("twin:before-mode", event => {
    releaseAuxiliary("Cambio de modo DEMO/REAL");
    if (localDemoController) {
      event.preventDefault();
      cancelLocalDemo();
      return;
    }
    if (!isDemo() &&
        (armed || armPending || order || auxiliaryPulse || motion?.snapshot().stopping)) {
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

  function interruptAll(reason = "Interacción de control interrumpida.") {
    cancelLocalDemo();
    if (!isDemo()) disarm(reason);
    else {
      releaseAuxiliary(reason);
      joystick.stop();
    }
  }

  window.addEventListener("blur", () => {
    blurred = true;
    clearTimeout(focusTimer);
    const position = motion?.snapshot();
    const moving = order || auxiliaryPulse || sequenceBusy() || position?.active || position?.moving || position?.stopping;
    if (!isDemo() && (moving || armPending)) {
      interruptAll("Pérdida de foco durante una maniobra o verificación.");
      return;
    }
    releaseAuxiliary("Pérdida temporal de foco.");
    joystick.stop();
    renderControls();
    if (!isDemo() && armed) {
      focusTimer = setTimeout(() => {
        if (blurred && armed) interruptAll("La pestaña de control perdió el foco.");
      }, 600);
    }
  });
  window.addEventListener("pagehide", () => interruptAll("Página suspendida."));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) interruptAll("Pestaña en segundo plano.");
    else {
      blurred = !document.hasFocus();
      refreshAvailability();
    }
  });

  return {
    setContext,
    onEvent,
    interrupt: interruptAll,
    auxiliaryAvailable,
    refreshAvailability,
    changeModality() {
      if (isDemo()) get("stop-button").click();
      else if (armed || armPending || safetyPrompt) disarm("Cambio de modalidad. Rearmado manual requerido.", {
        closeAuxiliary: false
      });
    },
    inputManager
  };
}
