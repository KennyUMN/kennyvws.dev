import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { categories, projects, projectSlug } from "@/data/projects";
import { posts, publishedPosts, type Post } from "@/data/posts";
import { navItems, sectionIds, writingNav } from "@/data/nav";
import { buildRssXml } from "@/app/feed.xml/route";

test("there are exactly seven projects", () => {
  expect(projects).toHaveLength(7);
});

test("every project link points at its own repo slug, never the bare profile", () => {
  for (const p of projects.filter((p) => p.github)) {
    expect(p.github).toMatch(/^https:\/\/github\.com\/KennyUMN\/[\w.-]+$/);
  }
});

test("github slugs are unique per project", () => {
  const links = projects.map((p) => p.github).filter(Boolean);
  expect(new Set(links).size).toBe(links.length);
});

test("every project category is a valid filter category", () => {
  for (const p of projects) {
    expect(categories).toContain(p.category);
  }
});

test("exactly two projects are featured", () => {
  expect(projects.filter((p) => p.featured).length).toBe(2);
});

test("drafts stay unlinked and published posts carry a body at their own route", () => {
  expect(posts).toHaveLength(3);
  for (const post of posts.filter((p) => !p.published)) expect(post.href).toBe("#");
  expect(publishedPosts.length).toBeGreaterThan(0);
  for (const post of publishedPosts) {
    expect(post.href).toBe(`/writing/${post.slug}`);
    expect(post.body?.length ?? 0).toBeGreaterThan(0);
  }
  expect(new Set(posts.map((p) => p.slug)).size).toBe(posts.length);
});

const postText = (post: Post) =>
  [post.title, post.excerpt, ...(post.body ?? []).flatMap((b) => (b.kind === "figure" ? [] : [b.text]))].join("\n");

test("every number a published post quotes comes from src/data or a sourced fact", async () => {
  // A post is prose, so a typo or a rounded-up result would slip past the figures. Each number
  // must be one the training log or ablation holds, or one the post lists with its source.
  const { ppeTraining } = await import("@/data/ppeTraining");
  const ablation = projects.find((p) => p.ablation)!.ablation!;
  const semi = ablation.rows.find((r) => r.semiSupervised)!;
  const base = ablation.rows.find((r) => !r.semiSupervised && r.labeledShare === semi.labeledShare)!;
  const fromData = new Set<string>([
    ...ppeTraining.flatMap((e) => [String(e.epoch), ...[e.map50, e.map5095, e.precision, e.recall].map((v) => v.toFixed(3))]),
    ...ablation.rows.flatMap((r) => [r.value.toFixed(3), r.labeledShare]),
    (semi.value - base.value).toFixed(3),
  ]);
  for (const post of publishedPosts) {
    const allowed = new Set([...fromData, ...(post.facts ?? []).map((f) => f.value)]);
    for (const f of post.facts ?? []) expect(f.source).toBeTruthy();
    const quoted = postText(post).match(/(?<![\w.])\d+(?:\.\d+)?%?(?![\w])/g) ?? [];
    for (const n of quoted) expect(allowed, `${post.slug} quotes ${n}`).toContain(n);
  }
});

test("published posts use no em or en dashes", () => {
  for (const post of publishedPosts) expect(postText(post)).not.toMatch(/[–—]/);
});

test("a post that writes up a project names a real one", () => {
  for (const post of publishedPosts.filter((p) => p.project)) {
    expect(projects.map((p) => p.title)).toContain(post.project);
  }
});

test("a project with a public repo carries verifiable metrics", () => {
  // The PPE row's numbers come from the repo's own training-results.csv.
  // If the field is dropped, the page silently loses the only hard evidence
  // on it — this fails instead.
  const ppe = projects.find((p) => p.github?.includes("ppe-compliance-ssl-yolov9"));
  expect(ppe).toBeDefined();
  expect(ppe!.metrics?.length ?? 0).toBeGreaterThan(0);
  for (const m of ppe!.metrics ?? []) {
    expect(m.label).toBeTruthy();
    expect(m.value).toMatch(/^[\d.]+$/);
  }
});

test("metrics say which artifact they came from", () => {
  // The repo log (20% labeled split) and the manuscript (60% labeled) report
  // different numbers for the same project. Unlabelled metrics next to a link
  // to the other artifact read as a contradiction, so the source is required.
  for (const p of projects.filter((p) => p.metrics?.length)) {
    expect(p.metricsSource).toBeTruthy();
  }
});

test("the OG image never hardcodes a domain", async () => {
  // A hardcoded host there shipped a dead domain in every share card once.
  const src = await readFile(
    new URL("../../src/app/opengraph-image.tsx", import.meta.url),
    "utf8"
  );
  expect(src).toMatch(/site\.url/);
  expect(src).not.toMatch(/kennyvws\.dev/);
});

test("no project claims a journal submission it cannot back", () => {
  // The public repo README says "Course project" and the manuscript names no
  // venue, so "in submission to <journal>" is a claim the artifacts contradict.
  for (const p of projects) {
    expect(p.status.toLowerCase()).not.toContain("in submission");
    expect(p.description.toLowerCase()).not.toContain("submission to");
  }
});

test("nav covers the three anchored sections", () => {
  expect(sectionIds).toEqual(["work", "about", "contact"]);
  for (const item of navItems) {
    expect(item.href).toBe(`#${item.id}`);
  }
});

test("the PPE numbers on the page agree with the imported training log", async () => {
  // The ablation's semi-supervised value is quoted as the log's best epoch and the
  // headline metrics as its final epoch; a re-import of a new run must fail here first.
  const { ppeTraining } = await import("@/data/ppeTraining");
  const ppe = projects.find((p) => p.ablation)!;
  const best = Math.max(...ppeTraining.map((e) => e.map50));
  const final = ppeTraining[ppeTraining.length - 1];
  const semi = ppe.ablation!.rows.find((r) => r.semiSupervised)!;
  expect(semi.value).toBe(Number(best.toFixed(3)));
  const metric = (label: string) => ppe.metrics!.find((m) => m.label === label)!.value;
  expect(metric("mAP@50")).toBe(final.map50.toFixed(3));
  expect(metric("Precision")).toBe(final.precision.toFixed(3));
  expect(metric("Recall")).toBe(final.recall.toFixed(3));
  expect(metric("mAP@50-95")).toBe(final.map5095.toFixed(3));
});

test("the ablation sentences quote the ablation rows", () => {
  const ablation = projects.find((p) => p.ablation)!.ablation!;
  const semi = ablation.rows.find((r) => r.semiSupervised)!;
  const baseline = ablation.rows.find((r) => !r.semiSupervised && r.labeledShare === semi.labeledShare)!;
  for (const quoted of [baseline.value.toFixed(3), semi.value.toFixed(3), semi.labeledShare, ablation.metric]) {
    expect(ablation.claim).toContain(quoted);
  }
});

test("every tool a pipeline step names is one of that project's tags", () => {
  // A tag points at the stages it runs in; a step naming an untagged tool would leave a dead pill.
  for (const p of projects) {
    for (const step of p.approach ?? []) {
      for (const tool of step.uses ?? []) expect(p.tags).toContain(tool);
    }
  }
});

test("FinRAG-ID maps every tag to at least one pipeline stage", () => {
  const finrag = projects.find((p) => p.title === "FinRAG-ID")!;
  const used = new Set(finrag.approach!.flatMap((s) => s.uses ?? []));
  for (const tag of finrag.tags) expect(used).toContain(tag);
});

test("every project in the index carries a mechanism sketch", () => {
  for (const p of projects.filter((p) => !p.featured)) expect(p.sketch).toBeTruthy();
});

test("project anchor slugs are unique and URL-safe", () => {
  const slugs = projects.map((p) => projectSlug(p.title));
  expect(new Set(slugs).size).toBe(slugs.length);
  for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
});

test("writing nav points at the /writing index and RSS lists only published posts", () => {
  expect(writingNav).toEqual({ id: "writing", label: "Writing", href: "/writing" });
  const xml = buildRssXml();
  expect(xml).toContain('<rss version="2.0"');
  expect(xml).toContain("/feed.xml");
  for (const post of publishedPosts) {
    expect(xml).toContain(post.href);
    expect(xml).toContain(post.title);
  }
  for (const draft of posts.filter((p) => !p.published)) {
    expect(xml).not.toContain(draft.href);
    expect(xml).not.toContain(draft.title);
  }
});
