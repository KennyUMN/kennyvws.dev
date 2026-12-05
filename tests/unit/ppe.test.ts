import { expect, test } from "vitest";
import { assessFrame, classifyWorker, overlapRatio } from "@/lib/ppe/compliance";
import { decodeCandidates, decodeYolo, filterDetections, iou, nms, type Box, type Detection } from "@/lib/ppe/decode";
import { letterbox, toCHW } from "@/lib/ppe/preprocess";
import { parseManifest, ppeDemo, ruleClasses } from "@/data/ppeDemo";

const det = (name: string, box: Box, conf = 0.9, cls = 0): Detection => ({ cls, name, conf, box });
const rules = ppeDemo.rules.merged;
const person = det("person", [0, 0, 100, 300]);

test("letterbox centres a wide image with Ultralytics rounding", () => {
  const lb = letterbox(1280, 720, 512);
  expect(lb.scale).toBeCloseTo(0.4);
  expect([lb.width, lb.height, lb.padX, lb.padY]).toEqual([512, 288, 0, 112]);
  expect(() => letterbox(0, 10, 512)).toThrow();
});

test("toCHW splits RGBA into normalised planes and drops alpha", () => {
  const out = toCHW(new Uint8ClampedArray([255, 0, 51, 7, 0, 255, 102, 7, 0, 0, 0, 7, 255, 255, 255, 7]), 2);
  expect(Array.from(out.slice(0, 4))).toEqual([1, 0, 0, 1]);
  expect(Array.from(out.slice(4, 8))).toEqual([0, 1, 0, 1]);
  expect(out[8]).toBeCloseTo(0.2);
});

test("NMS keeps overlapping boxes of different classes", () => {
  const a = det("helmet", [0, 0, 10, 10], 0.9, 1);
  const b = det("helmet", [1, 1, 10, 10], 0.8, 1);
  const c = det("head", [1, 1, 10, 10], 0.7, 2);
  expect(iou(a.box, b.box)).toBeGreaterThan(0.5);
  expect(nms([b, c, a], 0.5)).toEqual([a, c]);
});

test("decodeYolo reads the [1, 4 + classes, anchors] head and maps boxes back to the source", () => {
  const lb = letterbox(1024, 512, 512); // scale 0.5, padY 128
  const anchors = 2;
  const names = ["person", "helmet"];
  // Columns are anchors. Anchor 0 is a confident helmet, anchor 1 falls under the threshold.
  const rows = [
    [100, 10],
    [228, 10],
    [40, 4],
    [20, 4],
    [0.1, 0.2],
    [0.8, 0.1],
  ];
  const out = new Float32Array(rows.flat());
  const dets = decodeYolo(out, [1, 6, anchors], { names, letterbox: lb, source: { width: 1024, height: 512 }, conf: 0.35, iou: 0.5 });
  expect(dets).toHaveLength(1);
  expect(dets[0]).toMatchObject({ name: "helmet", cls: 1 });
  expect(dets[0].conf).toBeCloseTo(0.8);
  expect(dets[0].box).toEqual([160, 180, 240, 220]);
});

test("decodeYolo refuses an output that does not match the class list", () => {
  expect(() => decodeYolo(new Float32Array(10), [1, 5, 2], { names: ["a", "b"], letterbox: letterbox(1, 1, 32), source: { width: 1, height: 1 }, conf: 0.5, iou: 0.5 })).toThrow();
});

test("re-filtering cached candidates matches running decodeYolo at every confidence stop", () => {
  const lb = letterbox(1024, 512, 512);
  const names = ["person", "helmet", "safety-vest"];
  const rows = [
    [100, 102, 260, 400],
    [228, 229, 200, 300],
    [40, 40, 120, 80],
    [20, 20, 240, 120],
    [0.05, 0.12, 0.78, 0.22],
    [0.82, 0.61, 0.08, 0.14],
    [0.04, 0.09, 0.05, 0.44],
  ];
  const out = new Float32Array(rows.flat());
  const base = { names, letterbox: lb, source: { width: 1024, height: 512 } };
  const candidates = decodeCandidates(out, [1, 7, 4], { ...base, conf: ppeDemo.confRange.min });
  for (const conf of [0.15, 0.35, 0.5, 0.75, 0.85]) {
    expect(filterDetections(candidates, conf, ppeDemo.nms)).toEqual(
      decodeYolo(out, [1, 7, 4], { ...base, conf, iou: ppeDemo.nms }),
    );
  }
});

test("overlap ratio measures how much of the small box the person covers", () => {
  expect(overlapRatio([0, 0, 10, 10], [5, 0, 100, 100])).toBeCloseTo(0.5);
  expect(iou([0, 0, 10, 10], [5, 0, 100, 100])).toBeLessThan(0.01);
});

test("a worker with a helmet and vest inside their box is compliant", () => {
  const w = classifyWorker(person, [det("helmet", [20, 0, 60, 30]), det("safety-vest", [10, 80, 90, 180])], rules, 0.5);
  expect(w.compliant).toBe(true);
  expect(w.status.map((s) => s.state)).toEqual(["ok", "ok"]);
});

test("a bare head is a violation even when a helmet is also matched, as in detect.py", () => {
  const w = classifyWorker(person, [det("helmet", [20, 0, 60, 30]), det("head", [20, 0, 60, 30]), det("safety-vest", [10, 80, 90, 180])], rules, 0.5);
  expect(w.compliant).toBe(false);
  expect(w.status[0].state).toBe("violation");
});

test("SH17 labels every head, so with its rules a helmeted head is still compliant", () => {
  const w = classifyWorker(person, [det("helmet", [20, 0, 60, 30]), det("head", [20, 0, 60, 30]), det("safety-vest", [10, 80, 90, 180])], ppeDemo.rules.sh17, 0.5);
  expect(w.compliant).toBe(true);
});

test("gear on someone else, or less than half inside, counts as missing", () => {
  const w = classifyWorker(person, [det("helmet", [80, 0, 140, 30]), det("safety-vest", [500, 80, 590, 180])], rules, 0.5);
  expect(w.status.map((s) => s.state)).toEqual(["missing", "missing"]);
});

test("assessFrame judges each person and treats everything else as gear", () => {
  const other = det("person", [400, 0, 500, 300]);
  const workers = assessFrame([person, other, det("helmet", [420, 0, 460, 30]), det("safety-vest", [410, 80, 490, 180])], rules, 0.5);
  expect(workers.map((w) => w.compliant)).toEqual([false, true]);
});

test("the demo restates detect.py's thresholds", () => {
  expect([ppeDemo.conf, ppeDemo.nms, ppeDemo.overlap]).toEqual([0.35, 0.5, 0.5]);
});

test("the manifest is validated before use, including the classes its label set's rules read", () => {
  const good = { model: "/models/ppe/model.onnx", imgsz: 512, names: ["person", "helmet", "safety-vest"], checkpoint: "Phase 2 best.pt", labelSet: "sh17" };
  expect(parseManifest(good)).toEqual(good);
  const bads = [null, { ...good, model: "https://evil.example/x.onnx" }, { ...good, model: "/models/../x.onnx" }, { ...good, imgsz: 0 }, { ...good, names: [] }, { ...good, checkpoint: "" }, { ...good, labelSet: "coco" }, { ...good, labelSet: "merged" }];
  for (const bad of bads) {
    expect(() => parseManifest(bad)).toThrow();
  }
});

test("the demo is only published with a valid model manifest that names the classes its rules use", async () => {
  if (!ppeDemo.published) return;
  const { readFile, stat } = await import("node:fs/promises");
  const manifest = parseManifest(JSON.parse(await readFile(new URL(`../../public${ppeDemo.manifest}`, import.meta.url), "utf8")));
  for (const name of ruleClasses(manifest.labelSet)) expect(manifest.names).toContain(name);
  // The file is cached as immutable, so its name must be the hash of what it holds.
  const { createHash } = await import("node:crypto");
  const bytes = await readFile(new URL(`../../public${manifest.model}`, import.meta.url));
  const digest = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  expect(manifest.model).toBe(`/models/ppe/model-${digest}.onnx`);
  expect((await stat(new URL(`../../public${manifest.model}`, import.meta.url))).size).toBeGreaterThan(0);
});

test("every sample photo and thumbnail is shipped", async () => {
  const { stat } = await import("node:fs/promises");
  for (const s of ppeDemo.samples) {
    for (const path of [s.src, s.thumb]) expect((await stat(new URL(`../../public${path}`, import.meta.url))).size).toBeGreaterThan(0);
  }
});
