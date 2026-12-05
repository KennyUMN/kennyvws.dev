import { access, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ecgDemo } from "@/data/ecgDemo";
import {
  applyLeadMask,
  decodeAttentionMatrix,
  decodeLogits,
  decodeUvToFloat32,
  LEAD_NAMES,
  NUM_LEADS,
  SAMPLES_PER_LEAD,
  sigmoid,
  topInterLeadCouplings,
  type EcgClassMeta,
} from "@/lib/ecg/decode";

const CLASSES: EcgClassMeta[] = [
  { code: "NORM", label: "Normal sinus ECG", auroc: 0.9358, f1: 0.8191 },
  { code: "AFIB", label: "Atrial fibrillation", auroc: 0.9779, f1: 0.8629 },
  { code: "CLBBB", label: "Complete left bundle branch block", auroc: 0.9978, f1: 0.8571 },
  { code: "1AVB", label: "First-degree AV block", auroc: 0.974, f1: 0.6011 },
  { code: "SBRAD", label: "Sinus bradycardia", auroc: 0.9582, f1: 0.5872 },
  { code: "STACH", label: "Sinus tachycardia", auroc: 0.989, f1: 0.837 },
];

describe("ECG signal & attention decoders", () => {
  test("decodeUvToFloat32 converts integer microvolts to mV and preserves lead stride", () => {
    const uv = Array.from({ length: NUM_LEADS }, (_, lead) =>
      Array.from({ length: SAMPLES_PER_LEAD }, (_, t) => (lead === 1 && t === 42 ? 1250 : -500)),
    );
    const out = decodeUvToFloat32(uv, 1000);
    expect(out).toHaveLength(NUM_LEADS * SAMPLES_PER_LEAD);
    expect(out[1 * SAMPLES_PER_LEAD + 42]).toBeCloseTo(1.25, 5);
    expect(out[0]).toBeCloseTo(-0.5, 5);
  });

  test("applyLeadMask zeroes only detached electrodes without mutating the source buffer", () => {
    const base = new Float32Array(NUM_LEADS * SAMPLES_PER_LEAD).fill(0.75);
    const masked = applyLeadMask(base, new Set([1, 7]));
    expect(base[1 * SAMPLES_PER_LEAD]).toBeCloseTo(0.75, 5);
    expect(masked[0]).toBeCloseTo(0.75, 5);
    expect(masked[1 * SAMPLES_PER_LEAD]).toBe(0);
    expect(masked[1 * SAMPLES_PER_LEAD + SAMPLES_PER_LEAD - 1]).toBe(0);
    expect(masked[7 * SAMPLES_PER_LEAD + 500]).toBe(0);
    expect(masked[2 * SAMPLES_PER_LEAD]).toBeCloseTo(0.75, 5);
  });

  test("sigmoid and decodeLogits compute stable probabilities and deltas vs intact baseline", () => {
    expect(sigmoid(0)).toBeCloseTo(0.5, 6);
    expect(sigmoid(80)).toBeCloseTo(1, 6);
    expect(sigmoid(-80)).toBeCloseTo(0, 6);

    const logits = [-2.0, -3.0, 3.5, -4.0, -3.5, -5.0];
    const base = decodeLogits(logits, CLASSES, ["CLBBB"]);
    expect(base[2].groundTruth).toBe(true);
    expect(base[2].prob).toBeGreaterThan(0.96);
    expect(base[2].delta).toBe(0);

    const shifted = decodeLogits(
      [-2.0, -3.0, 2.5, -4.0, -3.5, -5.0],
      CLASSES,
      ["CLBBB"],
      base.map((p) => p.prob),
    );
    expect(shifted[2].delta).toBeLessThan(0);
    expect(shifted[2].baseProb).toBeCloseTo(base[2].prob, 6);
  });

  test("decodeAttentionMatrix and topInterLeadCouplings skip self-attention and detached query leads", () => {
    const flat = new Float32Array(NUM_LEADS * NUM_LEADS).fill(0.05);
    // Diagonal high self-attention should be ignored by inter-lead ranking
    for (let i = 0; i < NUM_LEADS; i++) flat[i * NUM_LEADS + i] = 0.45;
    // aVR (3) -> II (1) = 0.27, III (2) -> II (1) = 0.24, V2 (7) -> II (1) = 0.23
    flat[3 * NUM_LEADS + 1] = 0.27;
    flat[2 * NUM_LEADS + 1] = 0.24;
    flat[7 * NUM_LEADS + 1] = 0.23;

    const matrix = decodeAttentionMatrix(flat);
    expect(matrix).toHaveLength(12);
    expect(matrix[3][1]).toBeCloseTo(0.27, 5);

    const top = topInterLeadCouplings(matrix, LEAD_NAMES, new Set(), 3);
    expect(top.map((c) => `${c.query}→${c.key}`)).toEqual(["aVR→II", "III→II", "V2→II"]);

    const withoutAvr = topInterLeadCouplings(matrix, LEAD_NAMES, new Set([3]), 2);
    expect(withoutAvr.map((c) => `${c.query}→${c.key}`)).toEqual(["III→II", "V2→II"]);
  });

  test("published ECG manifest, ONNX checkpoint, and Fold-10 sample pack agree with ecgDemo.ts", async () => {
    const root = path.resolve(__dirname, "../..");
    const manifestRaw = await readFile(path.join(root, "public", ecgDemo.manifest), "utf8");
    const manifest = JSON.parse(manifestRaw) as {
      model: string;
      samplesUrl: string;
      leads: string[];
      samples: { id: string; ecgId: number; fold: number; primaryCode: string }[];
    };
    await expect(access(path.join(root, "public", manifest.model))).resolves.toBeUndefined();
    await expect(access(path.join(root, "public", manifest.samplesUrl))).resolves.toBeUndefined();
    expect(manifest.leads).toEqual([...LEAD_NAMES]);
    expect(manifest.samples.map((s) => ({ id: s.id, code: s.primaryCode, ecgId: s.ecgId }))).toEqual(
      ecgDemo.samples.map((s) => ({ id: s.id, code: s.code, ecgId: s.ecgId })),
    );
    for (const s of manifest.samples) expect(s.fold).toBe(10);
  });
});
