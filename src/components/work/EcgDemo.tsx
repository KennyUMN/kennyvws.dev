"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { TextLink } from "@/components/ui/TextLink";
import { ecgDemo } from "@/data/ecgDemo";
import {
  applyLeadMask,
  decodeLogits,
  LEAD_NAMES,
  NUM_LEADS,
  SAMPLES_PER_LEAD,
  topInterLeadCouplings,
  type EcgPrediction,
} from "@/lib/ecg/decode";
import {
  createEcgRunner,
  fetchEcgManifest,
  type EcgBackend,
  type EcgRunner,
  type EcgSampleMeta,
} from "@/lib/ecg/runtime";
import { cn } from "@/lib/utils";

type Stage =
  | { kind: "idle" }
  | { kind: "loading"; label: string }
  | { kind: "ready" }
  | { kind: "error"; message: string };

interface ActiveEval {
  sample: EcgSampleMeta;
  baseSignal: Float32Array;
  baseProbs: number[];
  predictions: EcgPrediction[];
  attn: number[][];
  ms: number;
}

const HOLTER_DETACHED = [2, 3, 4, 5, 6, 8, 9, 10, 11]; // Keep I (0), II (1), V2 (7)

function setsEqual(a: ReadonlySet<number>, b: readonly number[]) {
  if (a.size !== b.length) return false;
  return b.every((x) => a.has(x));
}

function buildSvgPath(signal: Float32Array, lead: number, startSample: number, count: number): string {
  const offset = lead * SAMPLES_PER_LEAD + startSample;
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const mv = Math.max(-1.8, Math.min(1.8, signal[offset + i]));
    const x = ((i / (count - 1)) * 240).toFixed(1);
    const y = (36 - mv * 18).toFixed(1);
    parts.push(`${i === 0 ? "M" : "L"}${x},${y}`);
  }
  return parts.join("");
}

export function EcgDemo() {
  const runnerRef = useRef<Promise<EcgRunner> | null>(null);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);
  const [stage, setStage] = useState<Stage>({ kind: "idle" });
  const [backend, setBackend] = useState<EcgBackend | null>(null);
  const [checkpoint, setCheckpoint] = useState<string>("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detached, setDetached] = useState<Set<number>>(() => new Set());
  const [activeEval, setActiveEval] = useState<ActiveEval | null>(null);
  const [inspectCell, setInspectCell] = useState<{ q: number; k: number }>({ q: 3, k: 1 }); // aVR -> II

  const ensureRunner = () => {
    if (!runnerRef.current) {
      runnerRef.current = (async () => {
        setStage({ kind: "loading", label: "Loading 654 KB ONNX model & PTB-XL Fold-10 waveforms…" });
        const manifest = await fetchEcgManifest(ecgDemo.manifest);
        setCheckpoint(manifest.checkpoint);
        const runner = await createEcgRunner(manifest);
        setBackend(runner.backend);
        return runner;
      })().catch((err) => {
        runnerRef.current = null;
        throw err;
      });
    }
    return runnerRef.current;
  };

  const evaluateSample = async (sampleId: string, nextDetached: ReadonlySet<number>) => {
    const ticket = ++seqRef.current;
    setSelectedId(sampleId);
    try {
      const runner = await ensureRunner();
      const sample = runner.manifest.samples.find((s) => s.id === sampleId);
      if (!sample) throw new Error(`Missing sample ${sampleId}`);
      const baseSignal = runner.getSampleSignal(sampleId);

      // Reuse baseline probabilities when switching lead masks on the same sample.
      let baseProbs =
        activeEval && activeEval.sample.id === sampleId ? activeEval.baseProbs : null;
      if (!baseProbs) {
        const intact = await runner.run(baseSignal);
        baseProbs = decodeLogits(intact.logits, runner.manifest.classes, sample.groundTruth).map((p) => p.prob);
        if (nextDetached.size === 0) {
          if (!mountedRef.current || ticket !== seqRef.current) return;
          const predictions = decodeLogits(intact.logits, runner.manifest.classes, sample.groundTruth, baseProbs);
          const top = topInterLeadCouplings(intact.attn, LEAD_NAMES, nextDetached, 1)[0];
          if (top) setInspectCell({ q: top.queryIdx, k: top.keyIdx });
          setActiveEval({ sample, baseSignal, baseProbs, predictions, attn: intact.attn, ms: intact.ms });
          setStage({ kind: "ready" });
          return;
        }
      }

      const maskedSignal = nextDetached.size === 0 ? baseSignal : applyLeadMask(baseSignal, nextDetached);
      const res = await runner.run(maskedSignal);
      if (!mountedRef.current || ticket !== seqRef.current) return;
      const predictions = decodeLogits(res.logits, runner.manifest.classes, sample.groundTruth, baseProbs);
      setActiveEval({ sample, baseSignal, baseProbs, predictions, attn: res.attn, ms: res.ms });
      setStage({ kind: "ready" });
    } catch (err) {
      if (!mountedRef.current || ticket !== seqRef.current) return;
      setStage({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const selectSample = (id: string) => {
    const clean = new Set<number>();
    setDetached(clean);
    void evaluateSample(id, clean);
  };

  const updateDetached = (next: Set<number>) => {
    setDetached(next);
    if (selectedId) void evaluateSample(selectedId, next);
  };

  const toggleLead = (leadIdx: number) => {
    const next = new Set(detached);
    if (next.has(leadIdx)) next.delete(leadIdx);
    else if (next.size < NUM_LEADS - 1) next.add(leadIdx); // Keep at least 1 active lead
    updateDetached(next);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const maskedSignal = useMemo(() => {
    if (!activeEval) return null;
    return detached.size === 0 ? activeEval.baseSignal : applyLeadMask(activeEval.baseSignal, detached);
  }, [activeEval, detached]);

  const topCouplings = useMemo(() => {
    if (!activeEval) return [];
    return topInterLeadCouplings(activeEval.attn, LEAD_NAMES, detached, 3);
  }, [activeEval, detached]);

  const maxOffDiag = useMemo(() => {
    if (!activeEval) return 0.25;
    let peak = 0.08;
    for (let q = 0; q < NUM_LEADS; q++) {
      for (let k = 0; k < NUM_LEADS; k++) {
        if (q !== k && activeEval.attn[q][k] > peak) peak = activeEval.attn[q][k];
      }
    }
    return peak;
  }, [activeEval]);

  return (
    <section
      data-testid="ecg-demo"
      aria-labelledby="ecg-demo-heading"
      className="mt-8 min-w-0 border-t border-rule pt-8 lg:col-span-12"
    >
      <div className="grid gap-y-4 lg:grid-cols-12 lg:gap-x-12">
        <div className="lg:col-span-5">
          <p className="font-mono text-[12px] text-ink-2">Interactive 12-lead bench · ONNX in the browser</p>
          <h5 id="ecg-demo-heading" className="mt-2 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">
            Run a held-out PTB-XL Fold-10 ECG and detach electrodes live.
          </h5>
        </div>
        <p className="max-w-[56ch] self-end text-sm leading-relaxed text-ink-2 lg:col-span-7">
          Loads the {ecgDemo.sizeNote} checkpoint on click ({backend ? `running on ${backend.toUpperCase()}` : "WebGPU, WASM fallback"}).
          Zeroing any lead simulates physical electrode detachment (`x[lead, :] = 0 mV`) and re-runs the ResNet1D + cross-lead
          attention block to expose how Einthoven&rsquo;s Law re-weights surviving leads.
        </p>
      </div>

      <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Held-out PTB-XL Fold-10 test records">
        {ecgDemo.samples.map((s) => {
          const on = selectedId === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-pressed={on}
              onClick={() => selectSample(s.id)}
              className={cn(
                "inline-flex min-h-11 items-center gap-2 border px-3.5 font-mono text-[11px] transition-colors",
                on
                  ? "border-ink bg-ink text-surface"
                  : "border-rule text-ink hover:border-ink",
              )}
            >
              <span className="font-semibold">{s.code}</span>
              <span className={cn("hidden sm:inline", on ? "text-surface/80" : "text-ink-2")}>· {s.label}</span>
              <span className={cn(on ? "text-surface/70" : "text-ink-3")}>#{String(s.ecgId).padStart(5, "0")}</span>
            </button>
          );
        })}
      </div>

      <p role="status" aria-live="polite" className="mt-4 font-mono text-[12px] text-ink-2">
        {stage.kind === "idle" && "Pick one of the four held-out Fold-10 records above to load the 654 KB checkpoint and run 12-lead inference."}
        {stage.kind === "loading" && stage.label}
        {stage.kind === "error" && <span className="text-accent">Could not run ECG model: {stage.message}</span>}
        {stage.kind === "ready" && activeEval && (
          <>
            {activeEval.sample.demographics} · {NUM_LEADS - detached.size}/12 electrodes active ·{" "}
            {Math.max(0.1, activeEval.ms).toFixed(1)} ms ({backend?.toUpperCase()})
          </>
        )}
      </p>

      {activeEval && maskedSignal && (
        <div className="mt-6 space-y-8">
          <div className="border-t border-rule pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-[11px] text-ink-2">
                Electrode detachment stress test · tap any lead to zero its signal (`0.0 mV`)
              </p>
              <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                <button
                  type="button"
                  aria-pressed={detached.size === 0}
                  onClick={() => updateDetached(new Set())}
                  className={cn(
                    "min-h-9 border px-2.5 transition-colors pointer-coarse:min-h-11",
                    detached.size === 0 ? "border-ink bg-ink text-surface" : "border-rule text-ink-2 hover:border-ink hover:text-ink",
                  )}
                >
                  All 12 leads
                </button>
                <button
                  type="button"
                  aria-pressed={setsEqual(detached, [1])}
                  onClick={() => updateDetached(new Set([1]))}
                  className={cn(
                    "min-h-9 border px-2.5 transition-colors pointer-coarse:min-h-11",
                    setsEqual(detached, [1]) ? "border-accent bg-accent text-accent-ink" : "border-rule text-ink-2 hover:border-ink hover:text-ink",
                  )}
                >
                  Detach Lead II (Einthoven)
                </button>
                <button
                  type="button"
                  aria-pressed={setsEqual(detached, HOLTER_DETACHED)}
                  onClick={() => updateDetached(new Set(HOLTER_DETACHED))}
                  className={cn(
                    "min-h-9 border px-2.5 transition-colors pointer-coarse:min-h-11",
                    setsEqual(detached, HOLTER_DETACHED) ? "border-accent bg-accent text-accent-ink" : "border-rule text-ink-2 hover:border-ink hover:text-ink",
                  )}
                >
                  3-lead Holter (I, II, V2)
                </button>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4" role="group" aria-label="12-lead ECG waveform strip">
              {LEAD_NAMES.map((leadName, idx) => {
                const colIdx = Math.floor(idx / 3);
                const startSample = colIdx * 250;
                const isDetached = detached.has(idx);
                const isHighlighted = inspectCell.q === idx || inspectCell.k === idx;
                const roleTag = inspectCell.q === idx ? "query" : inspectCell.k === idx ? "key" : null;
                return (
                  <button
                    key={leadName}
                    type="button"
                    aria-pressed={isDetached}
                    onClick={() => toggleLead(idx)}
                    className={cn(
                      "group/lead flex min-h-16 min-w-0 flex-col justify-between border p-2.5 text-left transition-colors",
                      isDetached
                        ? "border-dashed border-rule bg-surface text-ink-3"
                        : isHighlighted
                          ? "border-accent bg-surface-2"
                          : "border-rule bg-surface-2 hover:border-ink",
                    )}
                  >
                    <div className="flex w-full min-w-0 items-center justify-between gap-1 font-mono text-[11px]">
                      <span className={cn("font-semibold", isDetached ? "line-through text-ink-3" : "text-ink")}>
                        {leadName}
                      </span>
                      <span className={cn("truncate text-[10px]", isDetached ? "text-accent" : "text-ink-3")}>
                        {isDetached ? "detached" : roleTag ?? `${(startSample / 100).toFixed(1)}–${((startSample + 250) / 100).toFixed(1)}s`}
                      </span>
                    </div>
                    <svg
                      viewBox="0 0 240 72"
                      aria-hidden
                      className="mt-1 h-12 w-full overflow-hidden"
                      preserveAspectRatio="none"
                    >
                      <line x1="0" y1="36" x2="240" y2="36" stroke="var(--rule)" strokeWidth="1" strokeDasharray="2 2" />
                      {isDetached ? (
                        <line x1="0" y1="36" x2="240" y2="36" stroke="var(--ink-3)" strokeWidth="1.25" strokeDasharray="4 4" />
                      ) : (
                        <path
                          d={buildSvgPath(maskedSignal, idx, startSample, 250)}
                          fill="none"
                          stroke={isHighlighted ? "var(--accent)" : "var(--ink)"}
                          strokeWidth="1.35"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                    </svg>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 font-mono text-[11px] text-ink-3">{activeEval.sample.note}</p>
          </div>

          <div className="grid gap-y-8 border-t border-rule pt-6 lg:grid-cols-12 lg:gap-x-12">
            <div className="min-w-0 lg:col-span-6">
              <div className="flex items-baseline justify-between gap-2">
                <h6 className="font-mono text-[11px] text-ink-2">6-class sigmoid probabilities</h6>
                <span className="font-mono text-[11px] text-ink-3">threshold 0.50</span>
              </div>
              <dl className="mt-4 space-y-3.5">
                {activeEval.predictions.map((pred) => {
                  const pct = Math.max(1, Math.round(pred.prob * 100));
                  const positive = pred.prob >= 0.5;
                  const showDelta = detached.size > 0 && Math.abs(pred.delta) >= 0.001;
                  return (
                    <div key={pred.code}>
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 font-mono text-[12px] tabular-nums">
                        <dt className={cn("flex items-center gap-2", positive || pred.groundTruth ? "font-medium text-ink" : "text-ink-2")}>
                          <span>{pred.code}</span>
                          <span className="font-sans text-[12px] text-ink-2">{pred.label}</span>
                          {pred.groundTruth && (
                            <span className="border border-accent px-1.5 py-0.5 text-[10px] text-accent">Fold-10 label</span>
                          )}
                        </dt>
                        <dd className="flex items-baseline gap-2">
                          {showDelta && (
                            <span className={cn("text-[11px]", pred.delta < 0 ? "text-accent" : "text-ink-2")}>
                              {pred.delta >= 0 ? "+" : ""}
                              {pred.delta.toFixed(3)}
                            </span>
                          )}
                          <span className={cn(positive ? "font-semibold text-ink" : "text-ink-2")}>
                            {pred.prob.toFixed(3)}
                          </span>
                        </dd>
                      </div>
                      <div className="mt-1.5 h-2 bg-ink/[0.06]">
                        <div
                          className={cn("h-full transition-[width] duration-200", positive ? "bg-accent" : "bg-ink/35")}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </dl>
            </div>

            <div className="min-w-0 lg:col-span-6">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h6 className="font-mono text-[11px] text-ink-2">12×12 inter-lead attention (row attends to col)</h6>
                <span className="font-mono text-[11px] text-ink tabular-nums">
                  {LEAD_NAMES[inspectCell.q]} → {LEAD_NAMES[inspectCell.k]} ·{" "}
                  {activeEval.attn[inspectCell.q][inspectCell.k].toFixed(3)}
                </span>
              </div>

              <div className="mt-4 select-none" role="grid" aria-label="12 by 12 inter-lead attention matrix">
                <div className="grid grid-cols-[1.75rem_repeat(12,minmax(0,1fr))] gap-[2px] font-mono text-[9px] text-ink-3 sm:text-[10px]">
                  <span aria-hidden />
                  {LEAD_NAMES.map((name, k) => (
                    <span key={name} className={cn("truncate text-center", inspectCell.k === k && "font-semibold text-ink")}>
                      {name}
                    </span>
                  ))}
                </div>
                <div className="mt-1 space-y-[2px]">
                  {activeEval.attn.map((row, q) => (
                    <div key={LEAD_NAMES[q]} role="row" className="grid grid-cols-[1.75rem_repeat(12,minmax(0,1fr))] items-center gap-[2px]">
                      <span
                        className={cn(
                          "font-mono text-[9px] sm:text-[10px]",
                          detached.has(q) ? "line-through text-ink-3" : inspectCell.q === q ? "font-semibold text-ink" : "text-ink-2",
                        )}
                      >
                        {LEAD_NAMES[q]}
                      </span>
                      {row.map((weight, k) => {
                        const diag = q === k;
                        const selected = inspectCell.q === q && inspectCell.k === k;
                        const ratio = diag ? Math.min(1, weight / 0.5) : Math.min(1, weight / maxOffDiag);
                        const mixPct = Math.round(ratio * (diag ? 38 : 88));
                        return (
                          <button
                            key={LEAD_NAMES[k]}
                            type="button"
                            role="gridcell"
                            aria-label={`Query ${LEAD_NAMES[q]} attending to ${LEAD_NAMES[k]}: ${weight.toFixed(3)}`}
                            onPointerEnter={(e) => e.pointerType === "mouse" && setInspectCell({ q, k })}
                            onFocus={() => setInspectCell({ q, k })}
                            onClick={() => setInspectCell({ q, k })}
                            style={{
                              backgroundColor: `color-mix(in srgb, ${diag ? "var(--ink)" : "var(--accent)"} ${mixPct}%, var(--surface-2))`,
                            }}
                            className={cn(
                              "aspect-square min-w-0 w-full p-0 transition-transform",
                              selected && "z-10 outline outline-2 outline-ink",
                            )}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] text-ink-2 tabular-nums">
                <span className="text-ink-3">Strongest cross-lead couplings:</span>
                {topCouplings.map((c) => (
                  <button
                    key={`${c.queryIdx}-${c.keyIdx}`}
                    type="button"
                    onClick={() => setInspectCell({ q: c.queryIdx, k: c.keyIdx })}
                    className="link-draw text-ink"
                  >
                    {c.query}→{c.key} ({c.weight.toFixed(3)})
                  </button>
                ))}
              </div>
            </div>
          </div>

          <p className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-ink-3">
            <span>{checkpoint}</span>
            <span>·</span>
            <TextLink href={activeEval.sample.physionetUrl} external>
              PTB-XL record ({activeEval.sample.recordPath})
            </TextLink>
          </p>
        </div>
      )}
    </section>
  );
}
