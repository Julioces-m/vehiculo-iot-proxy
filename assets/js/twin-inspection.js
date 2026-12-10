import * as T from "three";

const VIEWS = Object.freeze({
  perspectiva: {
    label: "Perspectiva",
    direction: [1, .7, 1.2]
  },
  frontal: {
    label: "Frontal",
    direction: [1, 0, 0]
  },
  posterior: {
    label: "Posterior",
    direction: [-1, 0, 0]
  },
  izquierda: {
    label: "Lateral izquierda",
    direction: [0, 0, -1]
  },
  derecha: {
    label: "Lateral derecha",
    direction: [0, 0, 1]
  },
  superior: {
    label: "Superior",
    direction: [0, 1, 0]
  },
  inferior: {
    label: "Inferior",
    direction: [0, -1, 0]
  }
});

export function createTwinInspection({
  host,
  camera,
  orbit,
  renderer,
  twin,
  floor,
  grid
}) {
  const panel = document.createElement("div");

  panel.className = "twin-inspection";

  panel.innerHTML = `
    <strong>Inspeccion del modelo 3D</strong>

    <div class="twin-view-buttons"></div>

    <div class="twin-metrics">
      <div>
        <small>Rendimiento</small>
        <strong id="twin-fps">-- FPS</strong>
      </div>
      <div>
        <small>Triangulos</small>
        <strong id="twin-triangles">--</strong>
      </div>
      <div>
        <small>Renderizados</small>
        <strong id="twin-drawcalls">--</strong>
      </div>
    </div>

    <p id="twin-view-label">Perspectiva</p>
  `;

  host.after(panel);

  const buttons = panel.querySelector(
    ".twin-view-buttons"
  );

  const fpsLabel = panel.querySelector("#twin-fps");
  const triangles = panel.querySelector("#twin-triangles");
  const drawcalls = panel.querySelector("#twin-drawcalls");
  const viewLabel = panel.querySelector("#twin-view-label");

  let frames = 0;
  let lastReport = performance.now();

  function select(name) {
    const view = VIEWS[name];

    if (!view) return;

    twin.root.updateMatrixWorld(true);

    const bounds = new T.Box3().setFromObject(twin.root);

    const center = bounds.getCenter(new T.Vector3());
    const size = bounds.getSize(new T.Vector3());

    const radius = Math.max(
      size.length() / 2,
      .025
    );

    const vertical = T.MathUtils.degToRad(camera.fov);

    const horizontal = 2 * Math.atan(
      Math.tan(vertical / 2) * camera.aspect
    );

    const distance =
      radius /
      Math.sin(Math.min(vertical, horizontal) / 2) *
      1.15;

    const direction = new T.Vector3(
      ...view.direction
    );

    // Evita singularidades de OrbitControls.
    if (name === "superior") direction.x = .0001;
    if (name === "inferior") direction.x = .0001;

    direction.normalize();

    direction.applyQuaternion(
      twin.root.quaternion
    );

    orbit.target.copy(center);

    camera.position.copy(center).addScaledVector(
      direction,
      distance
    );

    orbit.update();

    floor.visible = name !== "inferior";
    grid.visible = name !== "inferior";

    viewLabel.textContent = view.label;

    for (const button of buttons.children) {
      const active = button.dataset.view === name;

      button.className = active
        ? "btn btn-warning btn-sm"
        : "btn btn-outline-secondary btn-sm";

      button.setAttribute(
        "aria-pressed",
        String(active)
      );
    }
  }

  for (const [name, view] of Object.entries(VIEWS)) {
    const button = document.createElement("button");

    button.type = "button";
    button.dataset.view = name;
    button.textContent = view.label;
    button.className = "btn btn-outline-secondary btn-sm";

    button.addEventListener(
      "click",
      () => select(name)
    );

    buttons.append(button);
  }

  function report(now) {
    frames++;

    const elapsed = now - lastReport;

    if (elapsed < 1000) return;

    const fps = Math.round(frames * 1000 / elapsed);

    fpsLabel.textContent = fps + " FPS";

    triangles.textContent =
      renderer.info.render.triangles.toLocaleString();

    drawcalls.textContent =
      renderer.info.render.calls.toLocaleString();

    frames = 0;
    lastReport = now;
  }

  function resetMetrics() {
    frames = 0;
    lastReport = performance.now();
    fpsLabel.textContent = "-- FPS";
  }

  document.addEventListener(
    "visibilitychange",
    resetMetrics
  );

  return {
    select,
    report,
    resetMetrics
  };
}
