import { CONFIG } from "./config.js";

const FIRST_FRAME_MS = 4000;
const FRAME_TIMEOUT_MS = 200;
const READY_EVENTS = ["loadedmetadata", "loadeddata", "canplay", "resize"];

export class CameraController {
  stream = null;
  running = false;
  session = null;

  constructor(video, { firstFrameMs = FIRST_FRAME_MS } = {}) {
    this.video = video;
    this.firstFrameMs = firstFrameMs;
    const nativeFrames = typeof video.requestVideoFrameCallback === "function";
    this.requestFrame = callback => nativeFrames
      ? video.requestVideoFrameCallback(callback) : requestAnimationFrame(callback);
    this.cancelFrame = id => nativeFrames ? video.cancelVideoFrameCallback(id) : cancelAnimationFrame(id);
  }

  hasFrame() {
    return this.video.readyState >= 2 && this.video.videoWidth > 0 && this.video.videoHeight > 0;
  }

  waitForFrame(signal, afterMediaTime) {
    return new Promise((resolve, reject) => {
      const video = this.video;
      const listeners = new AbortController();
      let frameId;
      let played = false;
      let presented = false;
      const finish = error => {
        if (listeners.signal.aborted) return;
        listeners.abort();
        signal.removeEventListener("abort", cancel);
        clearTimeout(timer);
        if (frameId !== undefined) this.cancelFrame(frameId);
        if (error) reject(error);
        else resolve();
      };
      const check = () => {
        if (played && presented && this.hasFrame()) finish();
      };
      const observe = (_, frame) => {
        frameId = undefined;
        const mediaTime = frame?.mediaTime ?? video.currentTime;
        presented = this.hasFrame() && (afterMediaTime === undefined || mediaTime !== afterMediaTime);
        check();
        if (!listeners.signal.aborted) frameId = this.requestFrame(observe);
      };
      const cancel = () => finish(signal.reason);
      const timer = setTimeout(() => finish(new DOMException(
        "No llegó un fotograma válido de la cámara.", "TimeoutError"
      )), this.firstFrameMs);
      if (signal.aborted) return cancel();
      signal.addEventListener("abort", cancel, { once: true });
      for (const event of READY_EVENTS) video.addEventListener(event, check, { signal: listeners.signal });
      video.addEventListener("error", () => finish(new Error("El navegador no pudo preparar el video.")),
        { signal: listeners.signal });
      frameId = this.requestFrame(observe);
      Promise.resolve().then(() => {
        signal.throwIfAborted();
        return video.play();
      }).then(() => {
        played = true;
        check();
      }, finish);
    });
  }

  async start(onFrame, onError, { prepare = async () => {}, onRecover = () => {}, onReady = () => {} } = {}) {
    if (this.session) return false;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("La cámara requiere HTTPS o localhost.");

    const session = this.session = new AbortController();
    const { signal } = session;
    const fail = error => {
      if (signal.aborted) return;
      this.stop();
      onError(error);
    };
    const resume = () => {
      signal.throwIfAborted();
      this.running = true;
      this.startLoop(onFrame, stalled, signal);
      onReady();
    };
    let recovered = false;
    const recover = async afterMediaTime => {
      if (recovered) throw new Error("La cámara dejó de entregar fotogramas.");
      recovered = true;
      this.stopLoop();
      onRecover();
      await this.waitForFrame(signal, afterMediaTime);
    };
    const stalled = (error, mediaTime) => {
      if (error) return fail(error);
      recover(mediaTime).then(resume).catch(fail);
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: "user", width: { ideal: CONFIG.camera.width }, height: { ideal: CONFIG.camera.height } }
      });
      if (signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }
      this.stream = stream;
      const tracks = stream.getVideoTracks();
      if (!tracks.length || tracks.some(track => track.readyState === "ended")) {
        throw new Error("La cámara dejó de entregar video.");
      }
      for (const track of tracks) {
        track.addEventListener("ended", () => fail(new Error("Se perdió el acceso a la cámara.")), { signal });
      }
      this.video.srcObject = stream;
      try {
        await this.waitForFrame(signal);
      } catch (error) {
        if (signal.aborted || !["TimeoutError", "AbortError"].includes(error.name)) throw error;
        await recover();
      }
      signal.throwIfAborted();
      await prepare();
      resume();
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      this.stop();
      throw error;
    }
  }

  startLoop(onFrame, stalled, signal) {
    let lastVideoTime = -1;
    let lastFrame = performance.now();
    let nextInference = 0;
    const watchdog = () => {
      if (signal.aborted || !this.running) return;
      const remaining = FRAME_TIMEOUT_MS - (performance.now() - lastFrame);
      if (remaining > 0) this.watchdog = setTimeout(watchdog, remaining);
      else stalled(null, lastVideoTime);
    };
    this.watchdog = setTimeout(watchdog, FRAME_TIMEOUT_MS);
    const loop = (now, frame) => {
      if (signal.aborted || !this.running) return;
      const videoTime = frame?.mediaTime ?? this.video.currentTime;
      if (this.hasFrame() && Number.isFinite(videoTime) && videoTime !== lastVideoTime) {
        lastVideoTime = videoTime;
        lastFrame = performance.now();
        if (now >= nextInference) {
          try {
            onFrame(this.video, lastFrame);
            nextInference = now + Math.max(1000 / CONFIG.camera.targetFps,
              Math.min(90, 2 * (performance.now() - lastFrame)));
          } catch (error) {
            this.stopLoop();
            stalled(error);
            return;
          }
        }
      }
      if (!signal.aborted && this.running) this.frameId = this.requestFrame(loop);
    };
    this.frameId = this.requestFrame(loop);
  }

  stopLoop() {
    this.running = false;
    clearTimeout(this.watchdog);
    if (this.frameId !== undefined) this.cancelFrame(this.frameId);
    this.frameId = undefined;
  }

  stop() {
    this.session?.abort();
    this.session = null;
    this.stopLoop();
    const stream = this.stream;
    this.stream = null;
    if (!stream) return;
    stream.getTracks().forEach(track => track.stop());
    if (this.video.srcObject === stream) {
      this.video.pause();
      this.video.srcObject = null;
    }
  }
}
