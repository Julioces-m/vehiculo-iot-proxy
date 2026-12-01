const KEY_CODES = {
  ArrowUp: 1, ArrowDown: 2, ArrowLeft: 3, ArrowRight: 4
};

export function joystickPosition(x, y, deadZone) {
  const length = Math.hypot(x, y);
  const scale = Math.max(1, length);
  let code;
  if (length > deadZone) {
    code = Math.abs(x) > Math.abs(y) ? (x < 0 ? 3 : 4) : (y < 0 ? 1 : 2);
  }
  return { x: x / scale, y: y / scale, code };
}

export function bindJoystick(element, getMotion, canStart, deadZone) {
  let gesture;
  element.style.setProperty("--joy-dead-zone", `${deadZone * 100}%`);

  function draw(x = 0, y = 0) {
    element.style.setProperty("--joy-x", `${x * 100}%`);
    element.style.setProperty("--joy-y", `${y * 100}%`);
  }

  function stop() {
    const ended = gesture;
    gesture = null;
    ended?.motion.interrupt();
    draw();
    if (ended?.pointerId != null && element.hasPointerCapture(ended.pointerId)) {
      element.releasePointerCapture(ended.pointerId);
    }
  }

  function aim(event) {
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      stop();
      return;
    }
    const x = 2 * (event.clientX - rect.left) / rect.width - 1;
    const y = 2 * (event.clientY - rect.top) / rect.height - 1;
    const position = joystickPosition(x, y, deadZone);
    draw(position.x, position.y);
    gesture.motion.aim(position.code);
  }

  element.addEventListener("pointerdown", event => {
    if (gesture || !event.isPrimary || event.button !== 0 || !canStart()) return;
    const motion = getMotion();
    if (!motion?.begin()) return;
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      motion.interrupt();
      return;
    }
    gesture = { pointerId: event.pointerId, motion };
    element.focus({ preventScroll: true });
    aim(event);
    event.preventDefault();
  });

  element.addEventListener("pointermove", event => {
    if (gesture?.pointerId !== event.pointerId) return;
    aim(event);
  });

  for (const name of ["pointerup", "pointercancel", "lostpointercapture"]) {
    element.addEventListener(name, event => {
      if (gesture?.pointerId === event.pointerId) stop();
    });
  }

  element.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      stop();
      return;
    }
    const code = KEY_CODES[event.key];
    if (!code || gesture?.pointerId != null) return;
    event.preventDefault();
    if (event.repeat) return;
    if (!gesture) {
      const motion = getMotion();
      if (!canStart() || !motion?.begin()) return;
      gesture = { motion };
    }
    gesture.key = event.key;
    draw(code === 3 ? -1 : code === 4 ? 1 : 0, code === 1 ? -1 : code === 2 ? 1 : 0);
    gesture.motion.aim(code);
  });

  element.addEventListener("keyup", event => {
    if (gesture?.key !== event.key) return;
    event.preventDefault();
    stop();
  });

  element.addEventListener("blur", stop);
  window.addEventListener("blur", stop);
  window.addEventListener("pagehide", stop);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") stop();
  });

  return { stop };
}
