import { CONFIG } from "./config.js";

export class CameraController {
  stream = null;
  animationId = null;
  running = false;

  constructor(video) {
    this.video = video;
  }

  async start(onFrame, onError) {
    if (this.running) return;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("La cámara requiere HTTPS o localhost.");

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: "user",
        width: { ideal: CONFIG.camera.width },
        height: { ideal: CONFIG.camera.height }
      }
    });
    this.video.srcObject = this.stream;
    const fail = error => {
      this.stop();
      onError(error);
    };
    try {
      await this.video.play();
      if (this.stream.getVideoTracks().some(track => track.readyState === "ended")) {
        throw new Error("La cámara dejó de entregar video.");
      }
    } catch (error) {
      this.stop();
      throw error;
    }

    this.running = true;
    for (const track of this.stream.getVideoTracks()) {
      track.addEventListener("ended", () => {
        if (this.running && this.stream?.getTracks().includes(track)) {
          fail(new Error("Se perdió el acceso a la cámara."));
        }
      }, { once: true });
    }

    let lastVideoTime = -1;
    let lastInferenceTime = -Infinity;
    const frameInterval = 1000 / CONFIG.camera.targetFps;
    const loop = now => {
      if (!this.running) return;
      if (this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          this.video.currentTime !== lastVideoTime && now - lastInferenceTime >= frameInterval) {
        lastVideoTime = this.video.currentTime;
        lastInferenceTime = now;
        try {
          onFrame(this.video, performance.now());
        } catch (error) {
          fail(error);
          return;
        }
      }
      if (this.running) this.animationId = requestAnimationFrame(loop);
    };
    this.animationId = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.animationId);
    this.animationId = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
  }
}

