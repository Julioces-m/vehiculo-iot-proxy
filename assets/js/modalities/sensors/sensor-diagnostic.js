import {
  calibrate,
  classify,
  relative,
  defaults
} from "./sensors.js";

const get = id => document.getElementById(id);

let history = [];
let orientation = null;
let motion = null;
let neutral = null;

function validMotion(value) {
  return value &&
    [value.x, value.y, value.z].every(Number.isFinite);
}

function onOrientation(event) {
  if (![event.alpha, event.beta, event.gamma]
      .every(Number.isFinite)) return;

  const time = performance.now();

  orientation = {
    yaw: event.alpha,
    pitch: event.beta,
    roll: event.gamma,
    time
  };

  history.push(orientation);

  history = history.filter(
    item => time - item.time < 500
  ).slice(-60);
}

function onMotion(event) {
  const value = event.acceleration;

  if (!validMotion(value)) return;

  motion = {
    x: Math.abs(value.x),
    y: Math.abs(value.y),
    z: Math.abs(value.z),
    time: performance.now()
  };
}

async function permission(type) {
  if (!type) return "unsupported";

  try {
    return typeof type.requestPermission === "function"
      ? await type.requestPermission()
      : "granted";
  } catch {
    return "denied";
  }
}

get("start").onclick = async () => {
  if (!window.isSecureContext) {
    alert("Se requiere HTTPS");
    return;
  }

  const [o, m] = await Promise.all([
    permission(window.DeviceOrientationEvent),
    permission(window.DeviceMotionEvent)
  ]);

  if (o === "granted") {
    window.addEventListener(
      "deviceorientation", onOrientation
    );
  }

  if (m === "granted") {
    window.addEventListener(
      "devicemotion", onMotion
    );
  }

  alert("Orientacion: " + o +
        "\nMovimiento: " + m);
};

get("calibrate").onclick = () => {
  const now = performance.now();

  neutral = calibrate(
    history.filter(item => now - item.time < 500)
  );

  alert(neutral
    ? "Calibracion correcta"
    : "Manten el telefono quieto e intenta nuevamente");
};

setInterval(() => {
  const now = performance.now();

  if (!orientation || now - orientation.time > 200) {
    get("readings").textContent = "Sin orientacion reciente";
    get("command").textContent = "DETENER";
    return;
  }

  const pose = neutral
    ? relative(orientation, neutral)
    : orientation;

  const acceleration =
    motion && now - motion.time < 200
      ? motion
      : null;

  const gesture = neutral
    ? classify(pose, acceleration)
    : null;

  get("readings").textContent = JSON.stringify({
    alpha: pose.yaw.toFixed(1),
    beta: pose.pitch.toFixed(1),
    gamma: pose.roll.toFixed(1),
    aceleracion: acceleration,
    calibrado: Boolean(neutral),
    gesto: gesture
  }, null, 2);

  get("command").textContent =
    defaults[gesture]?.[1] ?? "DETENER";

}, 100);
