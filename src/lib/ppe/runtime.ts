import type { PpeManifest } from "@/data/ppeDemo";
import { decodeCandidates, filterDetections, type Detection } from "./decode";
import { letterbox, PAD_GREY, toCHW } from "./preprocess";

export interface DetectorRun {
  detections: Detection[];
  candidates: Detection[];
  ms: number;
}

export interface Detector {
  backend: "webgpu" | "wasm";
  run(image: ImageBitmap): Promise<DetectorRun>;
}

interface Thresholds {
  conf: number;
  iou: number;
  minConf?: number;
}

/** Draws the image into a grey square the way Ultralytics letterboxes it, and returns the pixels. */
function rasterize(image: ImageBitmap, size: number) {
  const lb = letterbox(image.width, image.height, size);
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("PPE detector: no 2D canvas context");
  ctx.fillStyle = `rgb(${PAD_GREY}, ${PAD_GREY}, ${PAD_GREY})`;
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(image, lb.padX, lb.padY, lb.width, lb.height);
  return { lb, pixels: ctx.getImageData(0, 0, size, size).data };
}

/** Loads ONNX Runtime only when called, so the page never pays for it until someone asks for the model. */
export async function createDetector(manifest: PpeManifest, thresholds: Thresholds): Promise<Detector> {
  const ort = await import("onnxruntime-web/webgpu");
  const open = (backend: Detector["backend"]) =>
    ort.InferenceSession.create(manifest.model, { executionProviders: [backend], graphOptimizationLevel: "all" });
  // One provider per attempt, so the label says which backend actually runs the model.
  let backend: Detector["backend"] = "gpu" in navigator ? "webgpu" : "wasm";
  const session = await open(backend).catch(() => {
    if (backend === "wasm") throw new Error("PPE detector: the wasm backend failed to load the model");
    backend = "wasm";
    return open(backend);
  });
  const size = manifest.imgsz;
  // The first run compiles shaders; doing it while loading keeps the reported time steady-state.
  await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", new Float32Array(3 * size * size), [1, 3, size, size]) });

  return {
    backend,
    async run(image) {
      const start = performance.now();
      const { lb, pixels } = rasterize(image, size);
      const input = new ort.Tensor("float32", toCHW(pixels, size), [1, 3, size, size]);
      const result = await session.run({ [session.inputNames[0]]: input });
      const output = result[session.outputNames[0]];
      if (output.type !== "float32") throw new Error(`PPE detector: expected a float32 head, got ${output.type}`);
      const floor = Math.min(thresholds.conf, thresholds.minConf ?? thresholds.conf);
      const candidates = decodeCandidates(output.data as Float32Array, output.dims, {
        names: manifest.names,
        letterbox: lb,
        source: { width: image.width, height: image.height },
        conf: floor,
      });
      const detections = filterDetections(candidates, thresholds.conf, thresholds.iou);
      return { detections, candidates, ms: performance.now() - start };
    },
  };
}
