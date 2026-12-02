"use client";

import { useRef, useState } from "react";
import { parseManifest, ppeDemo, type PpeManifest } from "@/data/ppeDemo";
import { assessFrame, type Worker } from "@/lib/ppe/compliance";
import type { Detection } from "@/lib/ppe/decode";
import type { Detector } from "@/lib/ppe/runtime";

type Phase =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "running" }
  | { kind: "done"; workers: Worker[]; ms: number; checkpoint: string; backend: Detector["backend"] }
  | { kind: "unavailable" }
  | { kind: "error"; message: string };

const MAX_CANVAS_SIDE = 2048;
const STATE_TEXT = { ok: "on", missing: "missing", violation: "violation" } as const;

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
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
}

async function loadDetector(): Promise<{ detector: Detector; manifest: PpeManifest } | null> {
  const res = await fetch(ppeDemo.manifest);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`The model manifest answered ${res.status}`);
  const manifest = parseManifest(await res.json());
  const { createDetector } = await import("@/lib/ppe/runtime");
  const detector = await createDetector(manifest, { conf: ppeDemo.conf, iou: ppeDemo.nms });
  return { detector, manifest };
}

function Readout({ phase }: { phase: Phase }) {
  if (phase.kind === "idle") return <p>The photo stays in this browser. Nothing is uploaded.</p>;
  if (phase.kind === "loading") return <p>Loading the model into the browser.</p>;
  if (phase.kind === "running") return <p>Running the detector.</p>;
  if (phase.kind === "unavailable") return <p>The trained weights are not published yet.</p>;
  if (phase.kind === "error") return <p>The detector failed: {phase.message}</p>;

  const compliant = phase.workers.filter((w) => w.compliant).length;
  return (
    <>
      <p className="text-ink">
        {phase.workers.length === 0
          ? "No people found in this photo."
          : `${compliant} of ${phase.workers.length} ${phase.workers.length === 1 ? "person" : "people"} compliant.`}
      </p>
      <ol className="mt-3 flex flex-col gap-1 font-mono text-[12px]">
        {phase.workers.map((w, i) => (
          <li key={i} className={w.compliant ? "text-ink-2" : "text-ink"}>
            Person {i + 1}: {w.status.map((s) => `${s.label.toLowerCase()} ${STATE_TEXT[s.state]}`).join(", ")}
          </li>
        ))}
      </ol>
      <p className="mt-3 font-mono text-[11px] text-ink-3">
        {phase.checkpoint} · {Math.round(phase.ms)} ms on {phase.backend === "webgpu" ? "WebGPU" : "WebAssembly"}
      </p>
    </>
  );
}

export function PpeDemo() {
  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const model = useRef<{ detector: Detector; manifest: PpeManifest } | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [shown, setShown] = useState(false);

  const onFile = async (file: File | undefined) => {
    if (!file || !file.type.startsWith("image/")) return;
    try {
      if (!model.current) {
        setPhase({ kind: "loading" });
        model.current = await loadDetector();
        if (!model.current) return setPhase({ kind: "unavailable" });
      }
      setPhase({ kind: "running" });
      const image = await createImageBitmap(file);
      const { detector, manifest } = model.current;
      const { detections, ms } = await detector.run(image);
      const workers = assessFrame(detections, ppeDemo.rules[manifest.labelSet], ppeDemo.overlap, ppeDemo.personClass);
      draw(canvasRef.current!, image, detections, workers);
      image.close();
      setShown(true);
      setPhase({ kind: "done", workers, ms, checkpoint: manifest.checkpoint, backend: detector.backend });
    } catch (err) {
      setPhase({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const busy = phase.kind === "loading" || phase.kind === "running";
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
            void onFile(e.target.files?.[0]);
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
        <div aria-live="polite" className="mt-6 text-sm leading-relaxed text-ink-2">
          <Readout phase={phase} />
        </div>
      </div>
      <div className="lg:col-span-8">
        <canvas ref={canvasRef} aria-hidden className={shown ? "block h-auto max-h-[80vh] w-auto max-w-full" : "hidden"} />
      </div>
    </div>
  );
}
