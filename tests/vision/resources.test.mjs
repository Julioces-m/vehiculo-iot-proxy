import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";

import {
  CONFIG
} from "../../assets/js/modalities/vision/config.js";

test("Directorio WASM disponible", () => {
  const path = new URL(CONFIG.mediapipe.wasmPath);

  assert.ok(existsSync(path));
  assert.ok(statSync(path).isDirectory());
});

test("Modelo Hand Landmarker disponible", () => {
  const path = new URL(CONFIG.mediapipe.modelPath);

  assert.ok(existsSync(path));
  assert.ok(statSync(path).size > 1000000);
});

test("MediaPipe exporta las clases necesarias", async () => {
  const vision = await import(
    "../../assets/vendor/mediapipe/vision_bundle.mjs"
  );

  assert.equal(typeof vision.FilesetResolver, "function");
  assert.equal(typeof vision.HandLandmarker, "function");
});

test("Archivos WASM de MediaPipe disponibles", () => {
  const files = [
    "vision_wasm_internal.js",
    "vision_wasm_internal.wasm",
    "vision_wasm_module_internal.js",
    "vision_wasm_module_internal.wasm"
  ];

  const directory = CONFIG.mediapipe.wasmPath
    .replace(/\/?$/, "/");

  for (const file of files) {
    assert.ok(
      existsSync(new URL(file, directory)),
      "Recurso faltante: " + file
    );
  }
});
