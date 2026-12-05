"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { parseManifest, ppeDemo, type LabelSet, type PpeManifest } from "@/data/ppeDemo";
import { assessFrame, type Worker } from "@/lib/ppe/compliance";
import { filterDetections, type Detection } from "@/lib/ppe/decode";
import type { Detector } from "@/lib/ppe/runtime";

type Phase =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "running" }
  | { kind: "done"; candidates: Detection[]; labelSet: LabelSet; ms: number; checkpoint: string; backend: Detector["backend"] }
  | { kind: "unavailable" }
  | { kind: "error"; message: string };

const MAX_CANVAS_SIDE = 2048;
const STATE_TEXT = { ok: "on", missing: "missing", violation: "violation" } as const;

// Read from body: the font variables are set there, and the colour tokens inherit down to it.
function cssVar(name: string) {
  return getComputedStyle(document.body).getPropertyValue(name).trim();
}

/** A numbered tag in the box corner, so each box matches its line in the readout. */
function tag(ctx: CanvasRenderingContext2D, n: number, w: Worker, size: number) {
  const label = String(n);
  const pad = size * 0.35;
  ctx.font = `600 ${size}px ${cssVar("--font-martian") || "monospace"}`;
  const width = ctx.measureText(label).width + pad * 2;
  ctx.fillStyle = w.compliant ? cssVar("--ink") : cssVar("--accent");
  ctx.fillRect(w.box[0], w.box[1], width, size + pad * 1.4);
  ctx.fillStyle = w.compliant ? cssVar("--surface") : cssVar("--accent-ink");
  ctx.textBaseline = "top";
  ctx.fillText(label, w.box[0] + pad, w.box[1] + pad * 0.7);
}

/** Draws the photo with gear outlines and one box per worker; violations take the accent. */
function draw(canvas: HTMLCanvasElement, image: ImageBitmap, detections: Detection[], workers: Worker[]) {
  // iOS Safari blanks canvases above about 16.7 megapixels; a phone photo can exceed that.
  const k = Math.min(1, MAX_CANVAS_SIDE / Math.max(image.width, image.height));
  canvas.width = Math.round(image.width * k);
  canvas.height = Math.round(image.height * k);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  ctx.drawImage(image, 0, 0);
  const line = Math.max(2, Math.round(image.width / 400));
  ctx.lineWidth = line;
  ctx.setLineDash([line * 2, line * 2]);
  ctx.strokeStyle = cssVar("--surface");
  for (const d of detections.filter((d) => d.name !== ppeDemo.personClass)) {
    ctx.strokeRect(d.box[0], d.box[1], d.box[2] - d.box[0], d.box[3] - d.box[1]);
  }
  ctx.setLineDash([]);
  ctx.lineWidth = line * 2;
  for (const w of workers) {
    ctx.strokeStyle = w.compliant ? cssVar("--ink") : cssVar("--accent");
    ctx.strokeRect(w.box[0], w.box[1], w.box[2] - w.box[0], w.box[3] - w.box[1]);
  }
  const size = Math.max(16, Math.round(Math.max(image.width, image.height) / 60));
  workers.forEach((w, i) => tag(ctx, i + 1, w, size));
}

async function fetchImage(src: string): Promise<Blob> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`The sample photo answered ${res.status}`);
  return res.blob();
}

async function loadDetector(): Promise<{ detector: Detector; manifest: PpeManifest } | null> {
  const res = await fetch(ppeDemo.manifest);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The model manifest answered ${res.status}`);
  const manifest = parseManifest(await res.json());
  const { createDetector } = await import("@/lib/ppe/runtime");
  const detector = await createDetector(manifest, {
    conf: ppeDemo.conf,
    iou: ppeDemo.nms,
    minConf: ppeDemo.confRange.min,
  });
  return { detector, manifest };
}

function Readout({
  phase,
  workers,
  gearCount,
  conf,
  overlap,
}: {
  phase: Phase;
  workers: Worker[];
  gearCount: number;
  conf: number;
  overlap: number;
}) {
  if (phase.kind === "idle") return <p>The photo stays in this browser. Nothing is uploaded.</p>;
  if (phase.kind === "loading") return <p>Loading the model into the browser.</p>;
  if (phase.kind === "running") return <p>Running the detector.</p>;
  if (phase.kind === "unavailable") return <p>The trained weights are not published yet.</p>;
  if (phase.kind === "error") return <p>The detector failed: {phase.message}</p>;

  const compliant = workers.filter((w) => w.compliant).length;
  return (
    <>
      <p className="text-ink">
        {workers.length === 0
          ? "No people found at this threshold."
          : `${compliant} of ${workers.length} ${workers.length === 1 ? "person" : "people"} compliant.`}
      </p>
      {workers.length > 0 && (
        <ol className="mt-3 flex flex-col gap-1 font-mono text-[12px]">
          {workers.map((w, i) => (
            <li key={i} className={w.compliant ? "text-ink-2" : "text-ink"}>
              Person {i + 1}: {w.status.map((s) => `${s.label.toLowerCase()} ${STATE_TEXT[s.state]}`).join(", ")}
            </li>
          ))}
        </ol>
      )}
      <p className="mt-3 font-mono text-[11px] text-ink-3 tabular-nums">
        {phase.checkpoint} · {Math.round(phase.ms)} ms on {phase.backend === "webgpu" ? "WebGPU" : "WebAssembly"} ·{" "}
        {gearCount} gear {gearCount === 1 ? "box" : "boxes"} · conf {conf.toFixed(2)}, overlap{" "}
        {Math.round(overlap * 100)}%
      </p>
    </>
  );
}

export function PpeDemo() {
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bitmapRef = useRef<ImageBitmap | null>(null);
  const model = useRef<{ detector: Detector; manifest: PpeManifest } | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [shown, setShown] = useState(false);
  const [conf, setConf] = useState<number>(ppeDemo.conf);
  const [overlap, setOverlap] = useState<number>(ppeDemo.overlap);

  useEffect(() => () => bitmapRef.current?.close(), []);

  const detections = useMemo(
    () => (phase.kind === "done" ? filterDetections(phase.candidates, conf, ppeDemo.nms) : []),
    [phase, conf],
  );
  const workers = useMemo(
    () =>
      phase.kind === "done"
        ? assessFrame(detections, ppeDemo.rules[phase.labelSet], overlap, ppeDemo.personClass)
        : [],
    [phase, detections, overlap],
  );
  const gearCount = useMemo(
    () => detections.filter((d) => d.name !== ppeDemo.personClass).length,
    [detections],
  );

  useEffect(() => {
    if (phase.kind !== "done" || !canvasRef.current || !bitmapRef.current) return;
    draw(canvasRef.current, bitmapRef.current, detections, workers);
  }, [phase, detections, workers]);

  const analyse = async (load: () => Promise<Blob | undefined>) => {
    try {
      const file = await load();
      if (!file || !file.type.startsWith("image/")) return;
      if (!model.current) {
        setPhase({ kind: "loading" });
        model.current = await loadDetector();
        if (!model.current) return setPhase({ kind: "unavailable" });
      }
      setPhase({ kind: "running" });
      const image = await createImageBitmap(file);
      const { detector, manifest } = model.current;
      const { candidates, ms } = await detector.run(image);
      bitmapRef.current?.close();
      bitmapRef.current = image;
      setShown(true);
      setPhase({
        kind: "done",
        candidates,
        labelSet: manifest.labelSet,
        ms,
        checkpoint: manifest.checkpoint,
        backend: detector.backend,
      });
    } catch (err) {
      setPhase({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const busy = phase.kind === "loading" || phase.kind === "running";
  const tuned = Math.abs(conf - ppeDemo.conf) > 1e-6 || Math.abs(overlap - ppeDemo.overlap) > 1e-6;
  return (
    <div data-testid="ppe-demo" className="grid gap-y-6 lg:grid-cols-12 lg:gap-x-12">
      <div className="lg:col-span-4">
        <h4 className="font-mono text-[12px] text-ink-2">Try the detector</h4>
        <p className="mt-3 max-w-[40ch] leading-relaxed text-ink-2">
          Pick a photo of a work site. The model runs here and checks each person for the two items the project
          requires: a helmet and a safety vest.
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            void analyse(async () => file);
            e.target.value = "";
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="mt-6 inline-flex min-h-12 items-center border border-ink/25 px-5 text-[15px] font-semibold text-ink transition-[transform,border-color] duration-200 hover:border-ink active:scale-[0.98] disabled:opacity-50"
        >
          Choose a photo
        </button>
        <p className="mt-6 font-mono text-[12px] text-ink-2">Or a photo it never trained on</p>
        <div className="mt-3 flex gap-2">
          {ppeDemo.samples.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={busy}
              aria-label={`Run the detector on ${sample.alt}`}
              onClick={() => void analyse(() => fetchImage(sample.src))}
              className="size-16 overflow-hidden border border-ink/25 transition-[transform,border-color] duration-200 hover:border-ink active:scale-[0.98] disabled:opacity-50"
            >
              <Image src={sample.thumb} alt="" width={64} height={64} unoptimized className="size-full object-cover" />
            </button>
          ))}
        </div>
        <p className="mt-2 text-[12px] leading-relaxed text-ink-3">
          Pexels photos from SH17&apos;s validation split:{" "}
          {ppeDemo.samples.map((sample, i) => (
            <span key={sample.id}>
              {i > 0 && ", "}
              <a href={sample.href} target="_blank" rel="noopener noreferrer" className="link-draw">
                {sample.id}
              </a>
            </span>
          ))}
          .
        </p>
        {phase.kind === "done" && (
          <div className="mt-6 border-t border-line pt-5" data-testid="ppe-thresholds">
            <div className="flex items-baseline justify-between gap-3">
              <p className="font-mono text-[12px] text-ink-2">Operating thresholds</p>
              {tuned && (
                <button
                  type="button"
                  onClick={() => {
                    setConf(ppeDemo.conf);
                    setOverlap(ppeDemo.overlap);
                  }}
                  className="min-h-11 font-mono text-[11px] text-ink-2 underline underline-offset-4 transition-colors hover:text-ink"
                >
                  Reset to detect.py
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-col gap-3">
              <label className="block">
                <span className="flex justify-between font-mono text-[12px] tabular-nums">
                  <span className="text-ink-2">Confidence</span>
                  <span className="text-accent">{conf.toFixed(2)}</span>
                </span>
                <input
                  type="range"
                  aria-label="Confidence threshold"
                  min={ppeDemo.confRange.min}
                  max={ppeDemo.confRange.max}
                  step={ppeDemo.confRange.step}
                  value={conf}
                  onChange={(e) => setConf(Number(e.target.value))}
                  className="mt-1 h-11 w-full cursor-pointer accent-[var(--accent)]"
                />
              </label>
              <label className="block">
                <span className="flex justify-between font-mono text-[12px] tabular-nums">
                  <span className="text-ink-2">Gear overlap</span>
                  <span className="text-accent">{Math.round(overlap * 100)}%</span>
                </span>
                <input
                  type="range"
                  aria-label="Gear overlap threshold"
                  min={ppeDemo.overlapRange.min}
                  max={ppeDemo.overlapRange.max}
                  step={ppeDemo.overlapRange.step}
                  value={overlap}
                  onChange={(e) => setOverlap(Number(e.target.value))}
                  className="mt-1 h-11 w-full cursor-pointer accent-[var(--accent)]"
                />
              </label>
            </div>
            <p className="mt-1 text-[12px] leading-relaxed text-ink-3">
              Re-filters cached YOLO anchors in browser memory without re-running ONNX: lower confidence recovers missed
              gear while higher confidence suppresses false alarms.
            </p>
          </div>
        )}
        <div aria-live="polite" className="mt-6 text-sm leading-relaxed text-ink-2">
          <Readout phase={phase} workers={workers} gearCount={gearCount} conf={conf} overlap={overlap} />
        </div>
      </div>
      <div className="lg:col-span-8">
        <canvas ref={canvasRef} aria-hidden className={shown ? "block h-auto max-h-[80vh] w-auto max-w-full" : "hidden"} />
      </div>
    </div>
  );
}
