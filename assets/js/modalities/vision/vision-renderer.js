import { previewX } from "./hand-observation.js";

const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],
  [0,17]
];

export class VisionRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
  }

  clear() {
    this.ctx?.clearRect(
      0, 0,
      this.canvas.width,
      this.canvas.height
    );
  }

  draw(video, hands) {
    const width = video.videoWidth;
    const height = video.videoHeight;

    if (!width || !height || !this.ctx) return;

    if (this.canvas.width !== width)
      this.canvas.width = width;

    if (this.canvas.height !== height)
      this.canvas.height = height;

    this.clear();

    for (const hand of hands) {
      if (hand.landmarks?.length !== 21) continue;

      const color = hand.handedness === "Left"
        ? "#22c55e"
        : hand.handedness === "Right"
        ? "#38bdf8"
        : "#eab308";

      const points = hand.landmarks.map(point => ({
        x: previewX(point.x, true) * width,
        y: point.y * height
      }));

      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = 3;

      for (const [a,b] of CONNECTIONS) {
        this.ctx.beginPath();
        this.ctx.moveTo(points[a].x, points[a].y);
        this.ctx.lineTo(points[b].x, points[b].y);
        this.ctx.stroke();
      }

      this.ctx.fillStyle = color;

      for (const point of points) {
        this.ctx.beginPath();
        this.ctx.arc(point.x, point.y, 4, 0, Math.PI * 2);
        this.ctx.fill();
      }
    }
  }
}
