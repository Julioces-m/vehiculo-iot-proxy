export const DEMO_TIMING = Object.freeze({
  activationMs: 180,
  fistMs: 300,
  trackingLossMs: 700,
  renewalMs: 100
});

export function createGestureStability({
  timing = DEMO_TIMING
} = {}) {
  let pending = null;
  let pendingSince = 0;
  let active = null;
  let fault = null;
  let faultSince = 0;
  let needsNeutral = false;

  function reset() {
    pending = null;
    active = null;
    fault = null;
    needsNeutral = false;
  }

  function update({ code, valid, fist, neutral, now }) {
    if (!valid || fist) {
      const reason = fist ? "Puño detectado" : "Seguimiento incierto";

      if (fault === null) {
        faultSince = now;
      }

      if (fist && fault !== reason) {
        faultSince = now;
      }

      fault = reason;
      pending = null;
      active = null;
      needsNeutral = true;

      const limit = fist
        ? timing.fistMs
        : timing.trackingLossMs;

      return {
        type: now - faultSince >= limit
          ? "DISARM"
          : "PAUSE",
        reason
      };
    }

    fault = null;

    if (needsNeutral) {
      if (neutral) needsNeutral = false;

      return {
        type: "PAUSE",
        reason: needsNeutral
          ? "Vuelve a neutral"
          : "Neutral recuperado"
      };
    }

    if (!code || neutral) {
      pending = null;
      active = null;

      return {
        type: "PAUSE",
        reason: "Posicion neutral"
      };
    }

    if (active === code) {
      return {
        type: "HOLD",
        code
      };
    }

    if (pending !== code) {
      pending = code;
      pendingSince = now;
      active = null;
    }

    if (now - pendingSince < timing.activationMs) {
      return {
        type: "PAUSE",
        reason: "Estabilizando gesto"
      };
    }

    active = code;

    return {
      type: "COMMAND",
      code
    };
  }

  return { update, reset };
}
