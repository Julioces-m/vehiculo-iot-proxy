export const DEMO_TIMING = Object.freeze({
  activationMs: 180,
  fistMs: 300,
  trackingLossMs: 700,
  renewalMs: 100
});

export function createGestureStability({
  timing = DEMO_TIMING,
  sampleGapMs = Infinity
} = {}) {
  let pending = null;
  let evidence = 0;
  let lastGood = null;
  let lastEvidence = null;
  let lastObserved = null;
  let active = null;
  let fault = null;
  let faultSince = 0;
  let needsNeutral = false;

  function reset() {
    pending = null;
    active = null;
    fault = null;
    needsNeutral = false;
    evidence = 0;
    lastGood = lastEvidence = lastObserved = null;
  }

  function requireNeutral() {
    needsNeutral = true;
    pending = active = lastGood = lastEvidence = null;
    evidence = 0;
  }

  function update({ code, valid, fist, neutral, now, tracked = valid, uncertainCode, conflict = false }) {
    const sampleGap = lastObserved !== null && now - lastObserved >= sampleGapMs;
    lastObserved = now;
    if (!tracked || fist) {
      const reason = fist ? "Puño detectado" : "Seguimiento incierto";

      if (fault === null) {
        faultSince = now;
      }

      if (fist && fault !== reason) {
        faultSince = now;
      }

      fault = reason;
      pending = null;
      evidence = 0;
      lastGood = null;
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
    if (!valid || sampleGap) {
      if (active !== null || conflict) needsNeutral = true;
      active = null;
      if (sampleGap || pending !== uncertainCode || lastEvidence !== null && now - lastEvidence >= sampleGapMs) {
        pending = null;
        evidence = 0;
      }
      lastGood = null;
      if (!valid || !neutral && needsNeutral) return { type: "PAUSE", reason: "Gesto en transición" };
    }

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
      evidence = 0;
      lastGood = null;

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

    if (pending !== code || sampleGap || lastEvidence !== null && now - lastEvidence >= sampleGapMs) {
      pending = code;
      evidence = 0;
      active = null;
    } else if (lastGood !== null) {
      evidence += now - lastGood;
    }
    lastGood = lastEvidence = now;

    if (evidence < timing.activationMs) {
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

  return { update, reset, requireNeutral };
}
