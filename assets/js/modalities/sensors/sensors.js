export const GESTURES = {
  forward: 'Inclinar hacia delante', back: 'Inclinar hacia atrás',
  left: 'Inclinar a la izquierda', right: 'Inclinar a la derecha',
  rotateLeft: 'Girar a la izquierda', rotateRight: 'Girar a la derecha',
  diagonalLeft: 'Inclinar en diagonal izquierda', diagonalRight: 'Inclinar en diagonal derecha',
  shakeSide: 'Sacudir de lado a lado', shakeUp: 'Sacudir arriba y abajo',
};

export const defaults = {
  forward: [1, 'AVANZAR'], back: [2, 'RETROCEDER'], left: [3, 'GIRAR_IZQUIERDA'],
  right: [4, 'GIRAR_DERECHA'], rotateLeft: [7, 'ABRIR_PALA'], rotateRight: [8, 'CERRAR_PALA'],
  diagonalLeft: [5, 'SUBIR_BRAZO'], diagonalRight: [6, 'BAJAR_BRAZO'],
  shakeSide: [9, 'LUZ'], shakeUp: [10, 'SONIDO'],
};

export const wrapAngle = angle => ((angle + 180) % 360 + 360) % 360 - 180;
export const relative = (sample, neutral) => ({
  pitch: wrapAngle(sample.pitch - neutral.pitch),
  roll: wrapAngle(sample.roll - neutral.roll),
  yaw: wrapAngle(sample.yaw - neutral.yaw),
});

export function screenAxes(x, y, angle) {
  const radians = angle * Math.PI / 180;
  return {
    x: x * Math.cos(radians) + y * Math.sin(radians),
    y: y * Math.cos(radians) - x * Math.sin(radians)
  };
}

export function smoothOrientation(previous, sample, alpha = 0.3) {
  if (!previous) return sample;
  const delta = relative(sample, previous);
  if (Object.values(delta).some(value => Math.abs(value) > 55)) return null;
  return {
    pitch: wrapAngle(previous.pitch + delta.pitch * alpha),
    roll: wrapAngle(previous.roll + delta.roll * alpha),
    yaw: wrapAngle(previous.yaw + delta.yaw * alpha),
    time: sample.time
  };
}

export function screenPose(sample, neutral, angle) {
  const {pitch, roll, yaw} = relative(sample, neutral);
  const {x, y} = screenAxes(roll, pitch, angle);
  return { pitch: y, roll: x, yaw };
}

export function calibrate(samples) {
  if (samples.length < 4 || samples.at(-1).time - samples[0].time < 250) return null;
  const reference = samples[0];
  const pose = {};
  for (const key of ['pitch', 'roll', 'yaw']) {
    const offsets = samples.map(sample => wrapAngle(sample[key] - reference[key]));
    if (Math.max(...offsets) - Math.min(...offsets) > 7) return null;
    pose[key] = wrapAngle(reference[key] + offsets.reduce((sum, n) => sum + n, 0) / offsets.length);
  }
  return pose;
}

export function classify({ pitch, roll, yaw }, shake = null, { held = null, sensitivity = 0 } = {}) {
  if ([pitch, roll, yaw].some(value => !Number.isFinite(value))) return null;
  if (Math.abs(pitch) < 10 && Math.abs(roll) < 10 && Math.abs(yaw) < 12) {
    if (shake?.x > 12 && shake.x > shake.y * 1.4 && shake.x > shake.z * 1.4) return 'shakeSide';
    if (shake?.y > 12 && shake.y > shake.x * 1.4 && shake.y > shake.z * 1.4) return 'shakeUp';
    return !shake || Math.max(shake.x, shake.y, shake.z) < 4 ? 'neutral' : null;
  }
  if (shake && Math.max(shake.x, shake.y, shake.z) > 8) return null;
  const yawExit = held === "rotateLeft" || held === "rotateRight" ? 5 : 0;
  const tiltExit = held && !held.startsWith("rotate") ? 4 : 0;
  if (Math.abs(yaw) > 26 + sensitivity - yawExit && Math.abs(pitch) < 13 && Math.abs(roll) < 13) {
    return yaw > 0 ? 'rotateLeft' : 'rotateRight';
  }
  if (Math.abs(yaw) >= 20) return null;
  if (pitch > 20 + sensitivity - tiltExit && Math.abs(roll) > 20 + sensitivity - tiltExit) return roll < 0 ? 'diagonalLeft' : 'diagonalRight';
  if (Math.abs(pitch) > 21 + sensitivity - tiltExit && Math.abs(roll) < 13) return pitch > 0 ? 'forward' : 'back';
  if (Math.abs(roll) > 21 + sensitivity - tiltExit && Math.abs(pitch) < 13) return roll > 0 ? 'right' : 'left';
  return null;
}

export class GestureFilter {
  constructor() { this.reset(); }
  reset() {
    this.candidate = null;
    this.since = 0;
    this.armed = false;
    this.shakeSince = null;
    this.lastShakeId = null;
    this.shakeCount = 0;
    this.shakeDirection = 0;
    this.shakeCandidate = null;
    this.lastShakeAt = -Infinity;
  }
  update(gesture, now, sampleId, direction) {
    if (gesture !== this.candidate) {
      this.candidate = gesture;
      this.since = now;
    }
    if (gesture === 'neutral') {
      if (now - this.since >= 200) this.armed = true;
      return null;
    }
    if (!gesture || !this.armed) return null;
    if (gesture.startsWith('shake')) {
      if (gesture !== this.shakeCandidate || now - this.lastShakeAt > 230) {
        this.shakeSince = now;
        this.lastShakeId = null;
        this.shakeCount = 0;
        this.shakeDirection = 0;
        this.shakeCandidate = gesture;
      }
      if (sampleId === this.lastShakeId) return null;
      this.lastShakeId = sampleId;
      this.lastShakeAt = now;
      if (direction === undefined || (direction && direction !== this.shakeDirection)) {
        this.shakeCount++;
        this.shakeDirection = direction;
      }
      if (this.shakeCount < 2 || now - this.shakeSince < 12) return null;
    } else if (now - this.since < 170) return null;
    this.armed = false;
    return gesture;
  }
}
