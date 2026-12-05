import {
  decodeAttentionMatrix,
  decodeUvToFloat32,
  NUM_LEADS,
  SAMPLES_PER_LEAD,
  type EcgClassMeta,
} from "./decode";

export interface EcgSampleMeta {
  id: string;
  ecgId: number;
  fold: number;
  primaryCode: string;
  groundTruth: string[];
  label: string;
  demographics: string;
  note: string;
  recordPath: string;
  physionetUrl: string;
  expectedProbs: number[];
}

export interface EcgManifest {
  model: string;
  samplesUrl: string;
  checkpoint: string;
  leads: string[];
  sampleRateHz: number;
  samplesPerLead: number;
  classes: EcgClassMeta[];
  samples: EcgSampleMeta[];
}

interface EcgSamplesPayload {
  scaleUvPerMv: number;
  samples: { id: string; ecgId: number; uv: number[][] }[];
}

export type EcgBackend = "webgpu" | "wasm";

export interface EcgRunResult {
  logits: Float32Array;
  attn: number[][];
  ms: number;
}

export interface EcgRunner {
  backend: EcgBackend;
  manifest: EcgManifest;
  getSampleSignal: (id: string) => Float32Array;
  run: (signal: Float32Array) => Promise<EcgRunResult>;
}

export async function fetchEcgManifest(url: string): Promise<EcgManifest> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ECG manifest HTTP ${res.status}`);
  return (await res.json()) as EcgManifest;
}

export async function createEcgRunner(manifest: EcgManifest): Promise<EcgRunner> {
  const [ort, samplesRes] = await Promise.all([
    import("onnxruntime-web/webgpu"),
    fetch(manifest.samplesUrl),
  ]);
  if (!samplesRes.ok) throw new Error(`ECG samples HTTP ${samplesRes.status}`);
  const payload = (await samplesRes.json()) as EcgSamplesPayload;
  const signalMap = new Map<string, Float32Array>();
  for (const item of payload.samples) {
    signalMap.set(
      item.id,
      decodeUvToFloat32(item.uv, payload.scaleUvPerMv, manifest.leads.length, manifest.samplesPerLead),
    );
  }

  const tryBackend = (ep: EcgBackend) =>
    ort.InferenceSession.create(manifest.model, {
      executionProviders: [ep],
      graphOptimizationLevel: "all",
    });

  let backend: EcgBackend = typeof navigator !== "undefined" && "gpu" in navigator ? "webgpu" : "wasm";
  let session = await tryBackend(backend).catch(async () => {
    if (backend === "wasm") throw new Error("ECG model: the wasm backend failed to load the model");
    backend = "wasm";
    return tryBackend("wasm");
  });

  const runOn = async (signal: Float32Array) => {
    const input = new ort.Tensor("float32", signal, [1, NUM_LEADS, SAMPLES_PER_LEAD]);
    try {
      const outputs = await session.run({ [session.inputNames[0]]: input });
      const logitsTensor = outputs.logits ?? outputs[session.outputNames[0]];
      const attnTensor = outputs.attn ?? outputs[session.outputNames[1]];
      const logits = new Float32Array(logitsTensor.data as Float32Array);
      const attn = decodeAttentionMatrix(attnTensor.data as Float32Array, NUM_LEADS);
      outputs[session.outputNames[0]]?.dispose?.();
      outputs[session.outputNames[1]]?.dispose?.();
      return { logits, attn };
    } finally {
      input.dispose?.();
    }
  };

  // Warm up shaders/WASM kernels once; fall back to WASM if WebGPU rejects an op at runtime.
  const warmup = new Float32Array(NUM_LEADS * SAMPLES_PER_LEAD);
  await runOn(warmup).catch(async (err) => {
    if (backend !== "webgpu") throw err;
    await session.release?.();
    backend = "wasm";
    session = await tryBackend("wasm");
    await runOn(warmup);
  });

  return {
    backend,
    manifest,
    getSampleSignal(id: string) {
      const found = signalMap.get(id);
      if (!found) throw new Error(`Unknown ECG sample: ${id}`);
      return found;
    },
    async run(signal: Float32Array) {
      const t0 = performance.now();
      const { logits, attn } = await runOn(signal);
      return { logits, attn, ms: performance.now() - t0 };
    },
  };
}
