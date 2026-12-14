import { CONFIG } from "./config.js";

export class CameraController {
  stream = null;
  running = false;
  starting = false;
  generation = 0;

  constructor(video) {
    this.video = video;
  }

  async start(onFrame, onError) {
    if (this.running || this.starting) return false;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("La cámara requiere HTTPS o localhost.");

    const generation = ++this.generation;
    this.starting = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: CONFIG.camera.width },
          height: { ideal: CONFIG.camera.height }
        }
      });
      if (generation !== this.generation) {
        stream.getTracks().forEach(track => track.stop());
        return false;
      }

      this.stream = stream;
      this.video.srcObject = stream;
      await this.video.play();
      if (generation !== this.generation) return false;
      const tracks = stream.getVideoTracks();
      if (!tracks.length || tracks.some(track => track.readyState === "ended")) {
        throw new Error("La cámara dejó de entregar video.");
      }

      const fail = error => {
        if (generation !== this.generation) return;
        this.stop();
        onError(error);
      };
      this.trackEnded = () => fail(new Error("Se perdió el acceso a la cámara."));
      tracks.forEach(track => track.addEventListener("ended", this.trackEnded));
      this.running = true;
      this.startLoop(onFrame, fail, generation);
      return true;
    } catch (error) {
      if (generation !== this.generation) return false;
      this.stop();
      throw error;
    } finally {
      if (generation === this.generation) this.starting = false;
    }
  }

  startLoop(onFrame, fail, generation) {
    const video = this.video;
    const videoFrames = typeof video.requestVideoFrameCallback === "function";
    const schedule = callback => videoFrames ? video.requestVideoFrameCallback(callback) : requestAnimationFrame(callback);
    this.cancelFrame = id => videoFrames ? video.cancelVideoFrameCallback(id) : cancelAnimationFrame(id);
    let lastVideoTime = -1;
    let nextInference = 0;
    const loop = (now, frame) => {
      if (generation !== this.generation || !this.running) return;
      const videoTime = frame?.mediaTime ?? video.currentTime;
      if (video.readyState >= 2 && videoTime !== lastVideoTime && now >= nextInference) {
        lastVideoTime = videoTime;
        try {
          const started = performance.now();
          onFrame(video, started);
          nextInference = now + Math.max(1000 / CONFIG.camera.targetFps,
            Math.min(90, 2 * (performance.now() - started)));
        } catch (error) {
          fail(error);
          return;
        }
      }
      if (generation === this.generation && this.running) this.frameId = schedule(loop);
    };
    this.frameId = schedule(loop);
  }

  stop() {
    this.generation++;
    this.starting = false;
    this.running = false;
    if (this.frameId !== undefined) this.cancelFrame(this.frameId);
    this.frameId = undefined;
    const stream = this.stream;
    this.stream = null;
    if (!stream) return;
    stream.getVideoTracks().forEach(track => track.removeEventListener("ended", this.trackEnded));
    stream.getTracks().forEach(track => track.stop());
    if (this.video.srcObject === stream) {
      this.video.pause();
      this.video.srcObject = null;
    }
  }
}
