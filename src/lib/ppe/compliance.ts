import type { Box, Detection } from "./decode";

/** A mandatory item, by class name so it holds for both the 17-class and the merged 12-class label sets. */
export interface PpeRule {
  item: string;
  label: string;
  /** A class whose presence on the person is an explicit violation, e.g. a bare head. */
  violation?: string;
}

export type ItemStatus = "ok" | "missing" | "violation";

export interface Worker {
  box: Box;
  conf: number;
  compliant: boolean;
  status: { label: string; state: ItemStatus }[];
}

/** Share of `small` covered by `large`. Plain IoU would punish a helmet for being small next to a body. */
export function overlapRatio(small: Box, large: Box): number {
  const iw = Math.max(0, Math.min(small[2], large[2]) - Math.max(small[0], large[0]));
  const ih = Math.max(0, Math.min(small[3], large[3]) - Math.max(small[1], large[1]));
  const area = Math.max(0, small[2] - small[0]) * Math.max(0, small[3] - small[1]);
  return area > 0 ? (iw * ih) / area : 0;
}

/** Port of `classify_person_compliance` in detect.py: a violation beats a found item, and both beat missing. */
export function classifyWorker(person: Detection, items: Detection[], rules: readonly PpeRule[], threshold: number): Worker {
  const on = (name: string) => items.some((d) => d.name === name && overlapRatio(d.box, person.box) >= threshold);
  const status = rules.map((rule) => {
    const state: ItemStatus = rule.violation && on(rule.violation) ? "violation" : on(rule.item) ? "ok" : "missing";
    return { label: rule.label, state };
  });
  return { box: person.box, conf: person.conf, compliant: status.every((s) => s.state === "ok"), status };
}

export function assessFrame(dets: Detection[], rules: readonly PpeRule[], threshold: number, personClass = "person"): Worker[] {
  const items = dets.filter((d) => d.name !== personClass);
  return dets.filter((d) => d.name === personClass).map((p) => classifyWorker(p, items, rules, threshold));
}
