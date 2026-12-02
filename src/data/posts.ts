import { projects } from "./projects";


export type PostFigure = "ablation" | "training-curve";

export type PostBlock =
  | { kind: "h2"; text: string }
  | { kind: "p"; text: string }
  | { kind: "figure"; figure: PostFigure };

export interface Post {
  slug: string;
  title: string;
  excerpt: string;
  date: string;
  tag: string;
  /** `/writing/<slug>` once published, `#` while a draft. */
  href: string;
  published?: boolean;
  /** Title of the project the post writes up, so its case study can link here. */
  project?: string;
  /** Every number the body quotes that is not read from `src/data`, with the artifact it comes from. */
  facts?: { value: string; source: string }[];
  sources?: { label: string; href: string }[];
  body?: PostBlock[];
}

const PPE_REPO = "https://github.com/KennyUMN/ppe-compliance-ssl-yolov9";
const NOTEBOOK = "ppe-compliance-ssl-yolov9.ipynb";

const ppe = projects.find((p) => p.title === "Semi-Supervised PPE Detection")!;
const ablation = ppe.ablation!;
const semi = ablation.rows.find((r) => r.semiSupervised)!;
const baseline = ablation.rows.find((r) => !r.semiSupervised && r.labeledShare === semi.labeledShare)!;
const fmt = (v: number) => v.toFixed(3);

// Settings read from the public repo, not from the training log.
const PSEUDO_CONF = "0.5";
const IMG_SIZE = "512";
const RAW_CLASSES = "17";
const MERGED_CLASSES = "12";
const SITE_VIDEOS = "13";
const MANUSCRIPT_SPLIT = "60%";
const MANUSCRIPT_MAP50 = "0.8368";

const ppePost: Post = {
  slug: "ppe-pseudo-labeling",
  title: "Pseudo-labeling a PPE detector on a fifth of the labels",
  excerpt:
    "How a YOLOv9 teacher labels the images nobody annotated, what the training log says it bought, and what the run does not show.",
  date: "2026-12-02",
  tag: "Computer Vision",
  href: "/writing/ppe-pseudo-labeling",
  published: true,
  project: ppe.title,
  facts: [
    { value: PSEUDO_CONF, source: `${NOTEBOOK}, cell 9: pseudo-label confidence` },
    { value: IMG_SIZE, source: `${NOTEBOOK}, cells 7 and 11: training image size` },
    { value: RAW_CLASSES, source: "sh17_ssl.yaml: raw SH17 classes" },
    { value: MERGED_CLASSES, source: "README: merged label set used by detect.py" },
    // detect.py: classify_person_compliance counts PPE when overlap_ratio(ppe, person) >= 0.5, written as "half" in the text.
    { value: SITE_VIDEOS, source: "README: results/compliance-log.csv covers 13 site videos" },
    { value: MANUSCRIPT_SPLIT, source: "Manuscript: labeled share of its run" },
    { value: MANUSCRIPT_MAP50, source: "Manuscript: mAP@50 of its run" },
    { value: "80%", source: "README: unlabeled share of the training pool" },
  ],
  sources: [
    { label: "Code, notebook and training log", href: PPE_REPO },
    { label: "Manuscript", href: ppe.paper! },
    { label: "SH17 dataset", href: "https://www.kaggle.com/datasets/mugheesahmad/sh17-dataset-for-ppe-detection" },
  ],
  body: [
    {
      kind: "p",
      text: `This was our team's final project for a machine learning course. The detector finds helmets and safety vests on construction sites and marks each worker compliant or in violation. The catch we set ourselves: hand labels on only ${semi.labeledShare} of the training images.`,
    },
    { kind: "h2", text: "The setup" },
    {
      kind: "p",
      text: `The images come from SH17, a public PPE dataset on Kaggle. We split the training pool into a labeled ${semi.labeledShare} and an unlabeled 80%, and trained YOLOv9-c at an image size of ${IMG_SIZE} on the ${RAW_CLASSES} raw SH17 classes.`,
    },
    { kind: "h2", text: "Letting the model label the rest" },
    {
      kind: "p",
      text: `First a baseline learns from the labeled ${semi.labeledShare} alone. That baseline then runs over the unlabeled images, and every detection it makes with confidence of at least ${PSEUDO_CONF} becomes a label. A second model trains on the hand labels and these pseudo-labels together. The teacher never sees a correction, so the threshold decides how much of its noise the student inherits.`,
    },
    {
      kind: "p",
      text: `With the same hand labels, pseudo-labeling adds ${fmt(semi.value - baseline.value)} ${ablation.metric} at the best epoch. The bars below put it next to the supervised runs.`,
    },
    { kind: "figure", figure: "ablation" },
    { kind: "h2", text: "What the training log shows" },
    {
      kind: "p",
      text: `The curve is the semi-supervised run as logged in the repo, epoch by epoch. It peaks before the end and drifts down a little after, which is why the figures quote the best epoch and the final epoch separately. At the last epoch precision sits well above recall, as the caption under the curve shows: when the model fires it is usually right, but it still misses a good share of the gear.`,
    },
    { kind: "figure", figure: "training-curve" },
    { kind: "h2", text: "From boxes to a verdict" },
    {
      kind: "p",
      text: `A box is not a verdict. The inference script decides per person: a helmet or vest counts as worn when at least half of its box lies inside that person's box. Plain IoU would punish a helmet for being small next to a whole body, so the script measures how much of the smaller box is covered instead. A detected bare head counts as an explicit violation. The script ships requiring a helmet and a safety vest, with gloves and shoes switched off, and works on a merged set of ${MERGED_CLASSES} classes. The repo keeps its per-frame output across ${SITE_VIDEOS} site videos.`,
    },
    { kind: "h2", text: "What this does not show" },
    {
      kind: "p",
      text: `We trained at one confidence threshold, so this run cannot say whether a stricter or looser teacher would do better. The manuscript reports a different run, on a ${MANUSCRIPT_SPLIT} labeled split, at ${MANUSCRIPT_MAP50} ${ablation.metric}; the two numbers are not comparable. The weights are not in the repo, so reproducing the result means training again from the notebook.`,
    },
  ],
};

// Drafts stay unrendered until they have a body and a real href.
const drafts: Post[] = [
  {
    slug: "measure-rag-before-trusting-it",
    title: "You Cannot Trust a RAG System You Have Not Measured",
    excerpt:
      "Setting up faithfulness and context-recall scoring with RAGAS so retrieval regressions show up as numbers, not user complaints.",
    date: "2026-01-28",
    tag: "LLM / Applied AI",
    href: "#",
  },
  {
    slug: "reading-smart-money-on-the-idx",
    title: "Reading Smart Money on the IDX",
    excerpt:
      "Turning KSEI ownership data into an accumulation signal, and why the cleaning step is most of the work in any real data project.",
    date: "2025-11-09",
    tag: "ML Systems",
    href: "#",
  },
  {
    slug: "tiny-transformer-one-gpu",
    title: "Training a Tiny Transformer on One Consumer GPU",
    excerpt:
      "Notes on mixed precision, gradient checkpointing, and the small decisions that decide whether 12M parameters fit on a single card.",
    date: "2025-09-02",
    tag: "ML Systems",
    href: "#",
  },
];

export const posts: Post[] = [ppePost, ...drafts];

export const publishedPosts = posts.filter((p) => p.published && p.body);

export const postBySlug = (slug: string) => publishedPosts.find((p) => p.slug === slug);

export const postForProject = (title: string) => publishedPosts.find((p) => p.project === title);
