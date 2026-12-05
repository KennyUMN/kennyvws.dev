import type { PpeRule } from "@/lib/ppe/compliance";

/** The two label sets the repo trains and infers with. */
export type LabelSet = "sh17" | "merged";

/**
 * The in-browser PPE detector under the case study. Thresholds restate detect.py in the public
 * repo (CONF_THRESHOLD, IOU_NMS and the 0.5 overlap). Rules follow the model's label set: SH17's
 * `head` marks every head, helmet or not, so only the merged set treats it as a bare head.
 * Hidden until `scripts/export-ppe-onnx.py` writes the model and its manifest.
 */
/** Pexels photos that sit in SH17's validation split, so the model never trained on them. */
const sample = (id: string, alt: string) => ({
  id,
  alt,
  src: `/samples/ppe/${id}.jpg`,
  thumb: `/samples/ppe/${id}-thumb.jpg`,
  href: `https://www.pexels.com/photo/${id}/`,
});

export const ppeDemo = {
  published: true,
  manifest: "/models/ppe/model.json",
  conf: 0.35,
  confRange: { min: 0.15, max: 0.85, step: 0.05 },
  nms: 0.5,
  overlap: 0.5,
  overlapRange: { min: 0.25, max: 0.75, step: 0.05 },
  personClass: "person",
  samples: [
    sample("7788269", "a roofer in a helmet and a high-visibility jacket"),
    sample("14367440", "three workers on a building site"),
    sample("15947457", "two workers in red helmets without vests"),
  ],
  rules: {
    // Notebook cell 14, compliance_state_machine: a helmet and a vest, no bare-head class.
    sh17: [
      { item: "helmet", label: "Helmet" },
      { item: "safety-vest", label: "Safety vest" },
    ],
    // detect.py MANDATORY_PPE, written for the merged 12-class model.
    merged: [
      { item: "helmet", label: "Helmet", violation: "head" },
      { item: "safety-vest", label: "Safety vest" },
    ],
  } satisfies Record<LabelSet, PpeRule[]>,
} as const;

/** Written next to the ONNX file by the export script. */
export interface PpeManifest {
  model: string;
  imgsz: number;
  names: string[];
  /** Which checkpoint the weights are, e.g. "Phase 2 semi-supervised best.pt". */
  checkpoint: string;
  labelSet: LabelSet;
}

/** The class names a label set's rules read, so a manifest can be checked against them. */
export const ruleClasses = (set: LabelSet): string[] => [
  ppeDemo.personClass,
  ...ppeDemo.rules[set].flatMap((r: PpeRule) => (r.violation ? [r.item, r.violation] : [r.item])),
];

/** The manifest arrives over the network, so it is checked before anything trusts it. */
export function parseManifest(raw: unknown): PpeManifest {
  const m = raw as Partial<PpeManifest> | null;
  const ok =
    typeof m?.model === "string" &&
    /^\/models\/[\w./-]+\.onnx$/.test(m.model) &&
    !m.model.includes("..") &&
    Number.isInteger(m.imgsz) &&
    m.imgsz! >= 32 &&
    m.imgsz! <= 1280 &&
    Array.isArray(m.names) &&
    m.names.length > 0 &&
    m.names.every((n) => typeof n === "string") &&
    typeof m.checkpoint === "string" &&
    m.checkpoint.length > 0 &&
    (m.labelSet === "sh17" || m.labelSet === "merged") &&
    ruleClasses(m.labelSet).every((n) => m.names!.includes(n));
  if (!ok) throw new Error("PPE model manifest is malformed");
  return m as PpeManifest;
}
