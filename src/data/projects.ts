export type ProjectCategory = "Computer Vision" | "LLM / Agents" | "ML Systems" | "Data Systems";

export const categories: ProjectCategory[] = [
  "Computer Vision",
  "LLM / Agents",
  "ML Systems",
  "Data Systems",
];

export const projectSlug = (title: string): string =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export interface Project {
  title: string;
  blurb: string;
  description: string;
  category: ProjectCategory;
  tags: string[];
  year: string;
  status: string;
  featured?: boolean;
  /** Omitted when the work has no public repo — the row then renders without a GitHub link. */
  github?: string;
  /** The code exists but the repo is private, so there is nothing to link. */
  privateRepo?: boolean;
  paper?: string;
  /** Numbers copied from the project's own public artifacts. Never invented —
   *  if there is no verifiable source, the field stays absent. */
  metrics?: { label: string; value: string }[];
  /** Which artifact the metrics came from. Two public artifacts report
   *  different runs, so the page has to say which one it is quoting. */
  metricsSource?: string;
  /** How it works, in order. Each step restates the project's own README or description.
   *  `uses` names the project tags that run in that step, so a tag can point at its stage. */
  approach?: { title: string; body: string; uses?: string[] }[];
  /** A small mechanism drawing beside the row. It illustrates how the project works and carries no data. */
  sketch?: "agent-loop" | "rank-fusion" | "order-flow" | "session-hop" | "cross-attention" | "lead-attention";
  /** A controlled comparison read from the project's own published chart. */
  ablation?: {
    metric: string;
    source: string;
    /** Which checkpoint the reported numbers are, so a reader sees the selection rule. */
    checkpoint: string;
    /** One-sentence result for the hero strip. Its numbers are tested against `rows`. */
    claim: string;
    /** Caption under the gain figure. */
    gainCaption: string;
    rows: { label: string; labeledShare: string; value: number; semiSupervised: boolean }[];
  };
}

export const projects: Project[] = [
  {
    title: "Semi-Supervised PPE Detection",
    blurb: "Finds missing safety gear on construction sites, trained with hand labels on only 20% of the images.",
    description:
      "Detects helmets and safety vests in construction-site footage, then marks each worker compliant or in violation. Trained on the public SH17 dataset. The 50-epoch training log and the manuscript are public.",
    category: "Computer Vision",
    tags: ["YOLOv9", "PyTorch", "Semi-Supervised", "OpenCV"],
    year: "2025",
    status: "Team course project · manuscript public",
    featured: true,
    github: "https://github.com/KennyUMN/ppe-compliance-ssl-yolov9",
    paper: "https://drive.google.com/file/d/1GjKGlQ2XhC3NixaNyOZycBKS09GeofFR/view",
    // The repo README opens with "Course project (Machine Learning final project, Kelompok 4)".
    // Read from results/training-results.csv (epoch 50) in the public repo.
    // The manuscript reports a different run on a 60% labeled split
    // (mAP@50 0.8368); these are the 20%-labeled repo numbers. Verify before editing.
    metrics: [
      { label: "mAP@50", value: "0.614" },
      { label: "Precision", value: "0.704" },
      { label: "Recall", value: "0.573" },
      { label: "mAP@50-95", value: "0.409" },
    ],
    metricsSource: "Repo training log, 20% labeled split",
    // Restated from the repo README's Approach section.
    approach: [
      { title: "Baseline", body: "Train YOLOv9-c on the 20% labeled split." },
      { title: "Pseudo-label", body: "Run the baseline over the other 80% and keep detections above a confidence threshold." },
      { title: "Retrain", body: "Train again on labeled and pseudo-labeled data together." },
      { title: "Comply", body: "Match each PPE box to a person by IoU, then mark that worker compliant or in violation." },
    ],
    // Values printed on results/grafik_ablation_study.png in the public repo.
    // 0.621 is the peak epoch of the same log (epoch 40), not the final epoch.
    ablation: {
      metric: "mAP@50",
      source: "Ablation study · results/grafik_ablation_study.png",
      checkpoint: "0.621 is epoch 40, the best epoch of the log above. The run ends at 0.614 on epoch 50.",
      claim: "Pseudo-labeling lifts YOLOv9 from 0.493 to 0.621 mAP@50 on the same 20% of labels.",
      gainCaption: "mAP@50 gained by pseudo-labeling at the best epoch, with the same hand labels.",
      rows: [
        { label: "Supervised", labeledShare: "10%", value: 0.371, semiSupervised: false },
        { label: "Supervised", labeledShare: "20%", value: 0.493, semiSupervised: false },
        { label: "Semi-supervised", labeledShare: "20%", value: 0.621, semiSupervised: true },
      ],
    },
  },
  {
    title: "FinRAG-ID",
    blurb: "Cited answers from Indonesian financial reports.",
    description:
      "Ask an Indonesian annual report, prospectus or financial statement a question and get an answer that cites its pages. It runs local-first, and one Docker Compose command brings up Qdrant, Ollama, the API and the UI.",
    category: "LLM / Agents",
    tags: ["LlamaIndex", "Qdrant", "BGE-M3", "Ollama", "RAGAS", "Docker Compose"],
    year: "2025",
    status: "Active",
    featured: true,
    github: "https://github.com/KennyUMN/finrag-id",
    // Restated from the repo README (architecture, design decisions, evaluation).
    // `uses` follows the README's structure: LlamaIndex chunks (SentenceSplitter), retrieves
    // (QueryFusionRetriever) and orchestrates the engine; docker-compose runs qdrant, ollama, api and ui;
    // eval/run_ragas.py runs outside the compose stack.
    approach: [
      {
        title: "Ingest",
        body: "pdfplumber pages with metadata, split into sentence chunks.",
        uses: ["LlamaIndex", "Docker Compose"],
      },
      {
        title: "Retrieve",
        body: "Sastrawi BM25 and BGE-M3 dense search over Qdrant, fused by reciprocal rank fusion.",
        uses: ["LlamaIndex", "Qdrant", "BGE-M3", "Docker Compose"],
      },
      {
        title: "Answer",
        body: "Llama 3.1 8B on Ollama, OpenRouter when Ollama is down, sources tagged [S1] to [Sn].",
        uses: ["LlamaIndex", "Ollama", "Docker Compose"],
      },
      {
        title: "Evaluate",
        body: "RAGAS faithfulness, answer relevancy and context precision, plus latency p50 and p95.",
        uses: ["RAGAS"],
      },
    ],
  },
  {
    title: "memory-core",
    blurb: "One long-term memory shared by every AI coding agent I use.",
    // Restated from the repo README (intro, hybrid retrieval, per-agent auth).
    description:
      "A server that stores facts, decisions and runbooks, so Claude Code, Codex and Antigravity read and write the same memory over MCP or a REST API. Recall fuses SQLite FTS5 keyword search with dense embeddings by reciprocal rank fusion, and falls back to keyword search when the embedding service is down. Each agent gets its own token and usage log.",
    category: "LLM / Agents",
    tags: ["Python", "FastAPI", "MCP", "SQLite FTS5", "Hybrid Retrieval"],
    year: "2026",
    status: "Active",
    github: "https://github.com/KennyUMN/memory-core",
    sketch: "rank-fusion",
  },
  {
    title: "PharmaGNN",
    blurb: "Predicts drug interactions from molecular graphs, then adjusts the risk to the patient.",
    // Restated from the repo README (Stage 1, Stage 2 and the evaluation audit). The README leads with
    // cold-start and scaffold splits, where the GNN does not significantly beat ECFP4 + XGBoost; no number is quoted here.
    description:
      "A two-stage model for drug-drug interactions. A GATv2 network reads both drugs from SMILES, pools each into substructure tokens that attend to the other drug's, then a patient layer shifts the score for age, kidney function, CYP450 genotype, QT risk and herbal use. On drugs and scaffolds it never saw in training, it does not yet beat a fingerprint and XGBoost baseline, and the repo reports that plainly.",
    category: "ML Systems",
    tags: ["PyTorch", "GATv2", "RDKit", "ONNX Runtime"],
    year: "2026",
    status: "Team course project · in progress",
    github: "https://github.com/KennyUMN/molecular-gnn-ddi",
    sketch: "cross-attention",
  },
  {
    title: "Pickup",
    blurb: "Move a coding-agent chat to another agent when the first one hits its limit.",
    // Restated from the repo README. Pickup is a fork of Universal Resume; the last sentence names the fork's own work, from its git log.
    description:
      "Type resume in any terminal to see every coding-agent chat on the machine, then continue one in Claude Code, Codex, Antigravity or another agent. Each hop writes the chat into that agent's own session store and opens it with the agent's own resume command, and secrets are masked before a chat is copied. A fork of Universal Resume by Ali Sharjeel; my part is the port of native session copies and the sync and resume fixes across agents.",
    category: "LLM / Agents",
    tags: ["Python", "TypeScript", "OpenTUI", "Coding Agents"],
    year: "2026",
    status: "Active · fork",
    github: "https://github.com/KennyUMN/Pickup",
    sketch: "session-hop",
  },
  {
    title: "Bandar Tracker",
    blurb: "Smart-money flow tracker for the Indonesia Stock Exchange.",
    description:
      "Reads KSEI ownership data and broker summaries to show where large players are accumulating or distributing, the analysis IDX traders call bandarmologi. FastAPI with async SQLAlchemy behind a one-file Lightweight Charts front end.",
    category: "Data Systems",
    tags: ["FastAPI", "Async SQLAlchemy", "Pandas", "Data Pipeline"],
    year: "2025",
    status: "Active",
    privateRepo: true,
    sketch: "order-flow",
    // Restated from the description above; no step claims more than it says.
    approach: [
      { title: "Ingest", body: "KSEI ownership data and broker summaries." },
      { title: "Parse", body: "Parse and clean both sources with Pandas." },
      { title: "Signal", body: "Accumulation and distribution by large players." },
      { title: "Serve", body: "FastAPI with async SQLAlchemy, charted on Lightweight Charts." },
    ],
    // Repo is private (BACKUP-BANDAR-TRACKER) — no public link to give.
  },
  {
    title: "LeadAttnResNet",
    blurb: "A small ECG model that shows which leads it read together.",
    // Restated from the repo README (architecture, asymmetric loss, parameter count).
    description:
      "Classifies arrhythmias from 12-lead ECGs on PTB-XL. A shared 1D ResNet stem reads every lead, self-attention runs across the twelve leads, and each prediction comes with a 12 by 12 map of which leads the model weighed together. An asymmetric loss keeps rare classes such as left bundle branch block from being drowned out by normal records. The whole model is 163,622 parameters.",
    category: "ML Systems",
    tags: ["PyTorch", "Self-Attention", "Asymmetric Loss", "PTB-XL"],
    year: "2026",
    status: "Released · v1.0.1",
    github: "https://github.com/KennyUMN/lead-attn-ecg",
    metrics: [
      { label: "Macro-AUROC", value: "0.9721" },
      { label: "Macro-F1", value: "0.7607" },
      { label: "CLBBB AUROC", value: "0.9978" },
    ],
    metricsSource: "PTB-XL strat_fold 10 test set (N = 2,108) · AUDIT_REPORT.md",
    sketch: "lead-attention",
  },
];
