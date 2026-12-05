import type { Letterbox } from "./preprocess";

/** xyxy in source image pixels. */
export type Box = [number, number, number, number];

export interface Detection {
  cls: number;
  name: string;
  conf: number;
  box: Box;
}

export function iou(a: Box, b: Box): number {
  const iw = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const ih = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = iw * ih;
  const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return union > 0 ? inter / union : 0;
}

/** Greedy per-class NMS, as Ultralytics runs it by default (not class-agnostic). */
export function nms(dets: Detection[], iouThreshold: number): Detection[] {
  const kept: Detection[] = [];
  for (const d of [...dets].sort((a, b) => b.conf - a.conf)) {
    if (!kept.some((k) => k.cls === d.cls && iou(k.box, d.box) > iouThreshold)) kept.push(d);
  }
  return kept;
}

function toSource(cx: number, cy: number, w: number, h: number, lb: Letterbox, srcW: number, srcH: number): Box {
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max);
  return [
    clamp((cx - w / 2 - lb.padX) / lb.scale, srcW),
    clamp((cy - h / 2 - lb.padY) / lb.scale, srcH),
    clamp((cx + w / 2 - lb.padX) / lb.scale, srcW),
    clamp((cy + h / 2 - lb.padY) / lb.scale, srcH),
  ];
}

export interface CandidateOptions {
  names: readonly string[];
  letterbox: Letterbox;
  source: { width: number; height: number };
  conf: number;
}

interface DecodeOptions extends CandidateOptions {
  iou: number;
}

/**
 * Extracts raw YOLOv8/v9 anchor boxes of shape [1, 4 + classes, anchors] above `opts.conf`
 * before NMS so callers can re-threshold in pure JS without re-running ONNX inference.
 */
export function decodeCandidates(output: Float32Array, dims: readonly number[], opts: CandidateOptions): Detection[] {
  const [batch, rows, anchors] = dims;
  const classes = rows - 4;
  if (dims.length !== 3 || batch !== 1 || classes !== opts.names.length) {
    throw new Error(`decodeYolo: output [${dims.join(", ")}] does not fit ${opts.names.length} classes`);
  }
  const at = (row: number, i: number) => output[row * anchors + i];
  const found: Detection[] = [];
  for (let i = 0; i < anchors; i++) {
    let cls = 0;
    for (let c = 1; c < classes; c++) if (at(4 + c, i) > at(4 + cls, i)) cls = c;
    const conf = at(4 + cls, i);
    if (conf < opts.conf) continue;
    const box = toSource(at(0, i), at(1, i), at(2, i), at(3, i), opts.letterbox, opts.source.width, opts.source.height);
    found.push({ cls, name: opts.names[cls], conf, box });
  }
  return found;
}

/** Re-applies confidence filtering and per-class NMS to cached anchor candidates. */
export function filterDetections(candidates: readonly Detection[], conf: number, iouThreshold: number): Detection[] {
  return nms(
    candidates.filter((d) => d.conf >= conf),
    iouThreshold,
  );
}

/**
 * Decodes a raw YOLOv8/v9 export head of shape [1, 4 + classes, anchors]: rows 0 to 3 are
 * cx, cy, w, h in input pixels, the rest are per-class scores (there is no objectness row).
 */
export function decodeYolo(output: Float32Array, dims: readonly number[], opts: DecodeOptions): Detection[] {
  return filterDetections(decodeCandidates(output, dims, opts), opts.conf, opts.iou);
}
