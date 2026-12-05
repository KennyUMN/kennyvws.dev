export const LEAD_NAMES = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"] as const;
export type LeadName = (typeof LEAD_NAMES)[number];

export const NUM_LEADS = 12;
export const SAMPLES_PER_LEAD = 1000;

export interface EcgClassMeta {
  code: string;
  label: string;
  auroc: number;
  f1: number;
}

export interface EcgPrediction {
  code: string;
  label: string;
  prob: number;
  baseProb: number;
  delta: number;
  groundTruth: boolean;
  auroc: number;
}

export interface LeadCoupling {
  queryIdx: number;
  keyIdx: number;
  query: string;
  key: string;
  weight: number;
}

export function sigmoid(logit: number): number {
  if (logit >= 0) {
    const z = Math.exp(-logit);
    return 1 / (1 + z);
  }
  const z = Math.exp(logit);
  return z / (1 + z);
}

/** Convert integer-microvolt [12][1000] rows into a flat [12 * 1000] float32 mV tensor. */
export function decodeUvToFloat32(
  uv: readonly (readonly number[])[],
  scaleUvPerMv = 1000,
  numLeads = NUM_LEADS,
  samplesPerLead = SAMPLES_PER_LEAD,
): Float32Array {
  if (uv.length !== numLeads) {
    throw new Error(`Expected ${numLeads} leads, got ${uv.length}`);
  }
  const out = new Float32Array(numLeads * samplesPerLead);
  for (let lead = 0; lead < numLeads; lead++) {
    const row = uv[lead];
    if (row.length !== samplesPerLead) {
      throw new Error(`Lead ${lead} has ${row.length} samples, expected ${samplesPerLead}`);
    }
    const offset = lead * samplesPerLead;
    for (let t = 0; t < samplesPerLead; t++) {
      out[offset + t] = row[t] / scaleUvPerMv;
    }
  }
  return out;
}

/** Zero out detached electrode leads (x[lead, :] = 0.0 mV), matching FastECGDataset spatial dropout. */
export function applyLeadMask(
  baseSignal: Float32Array,
  detachedLeads: ReadonlySet<number>,
  numLeads = NUM_LEADS,
  samplesPerLead = SAMPLES_PER_LEAD,
): Float32Array {
  if (baseSignal.length !== numLeads * samplesPerLead) {
    throw new Error(`Unexpected signal length ${baseSignal.length}`);
  }
  const masked = new Float32Array(baseSignal);
  for (const lead of detachedLeads) {
    if (lead < 0 || lead >= numLeads) continue;
    masked.fill(0, lead * samplesPerLead, (lead + 1) * samplesPerLead);
  }
  return masked;
}

export function decodeLogits(
  logits: ArrayLike<number>,
  classes: readonly EcgClassMeta[],
  groundTruth: readonly string[],
  baselineProbs?: readonly number[],
): EcgPrediction[] {
  if (logits.length !== classes.length) {
    throw new Error(`Expected ${classes.length} logits, got ${logits.length}`);
  }
  const truthSet = new Set(groundTruth);
  return classes.map((cls, i) => {
    const prob = sigmoid(logits[i]);
    const baseProb = baselineProbs ? baselineProbs[i] : prob;
    return {
      code: cls.code,
      label: cls.label,
      prob,
      baseProb,
      delta: prob - baseProb,
      groundTruth: truthSet.has(cls.code),
      auroc: cls.auroc,
    };
  });
}

export function decodeAttentionMatrix(raw: ArrayLike<number>, numLeads = NUM_LEADS): number[][] {
  if (raw.length !== numLeads * numLeads) {
    throw new Error(`Expected ${numLeads * numLeads} attention weights, got ${raw.length}`);
  }
  const matrix: number[][] = [];
  for (let q = 0; q < numLeads; q++) {
    const row: number[] = [];
    for (let k = 0; k < numLeads; k++) {
      row.push(raw[q * numLeads + k]);
    }
    matrix.push(row);
  }
  return matrix;
}

/** Rank strongest off-diagonal cross-lead attention pairs among active query leads. */
export function topInterLeadCouplings(
  matrix: readonly (readonly number[])[],
  leads: readonly string[] = LEAD_NAMES,
  detached: ReadonlySet<number> = new Set(),
  limit = 3,
): LeadCoupling[] {
  const pairs: LeadCoupling[] = [];
  for (let q = 0; q < matrix.length; q++) {
    if (detached.has(q)) continue;
    const row = matrix[q];
    for (let k = 0; k < row.length; k++) {
      if (q === k) continue;
      pairs.push({
        queryIdx: q,
        keyIdx: k,
        query: leads[q] ?? String(q),
        key: leads[k] ?? String(k),
        weight: row[k],
      });
    }
  }
  pairs.sort((a, b) => b.weight - a.weight);
  return pairs.slice(0, limit);
}
