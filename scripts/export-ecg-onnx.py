"""Export LeadAttnResNet + 4 held-out PTB-XL Fold-10 test waveforms for browser inference.

Writes:
  - public/models/ecg/model-<sha256[:12]>.onnx (float32 IO: signal [1,12,1000] -> logits [1,6], attn [1,12,12])
  - public/models/ecg/model.json (manifest, class names, lead names, Fold-10 sample descriptors)
  - public/models/ecg/samples.json (4 held-out PTB-XL v1.0.3 strat_fold==10 records in integer microvolts, 1000 = 1.0 mV)

Run:
  uv run --python 3.12 --with torch --with numpy --with pandas --with onnx --with onnxruntime --with wfdb --with requests \
    python scripts/export-ecg-onnx.py /Users/kennyvws/projects/lead-attn-ecg/best_lead_attn_model.pt
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import io
import json
import sys
import tempfile
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
import pandas as pd
import requests
import torch
import torch.nn as nn
import wfdb

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "models" / "ecg"
PHYSIONET_BASE = "https://physionet.org/files/ptb-xl/1.0.3"

LEAD_NAMES = ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"]
CLASSES = [
    {"code": "NORM", "label": "Normal sinus ECG", "auroc": 0.9358, "f1": 0.8191},
    {"code": "AFIB", "label": "Atrial fibrillation", "auroc": 0.9779, "f1": 0.8629},
    {"code": "CLBBB", "label": "Complete left bundle branch block", "auroc": 0.9978, "f1": 0.8571},
    {"code": "1AVB", "label": "First-degree AV block", "auroc": 0.9740, "f1": 0.6011},
    {"code": "SBRAD", "label": "Sinus bradycardia", "auroc": 0.9582, "f1": 0.5872},
    {"code": "STACH", "label": "Sinus tachycardia", "auroc": 0.9890, "f1": 0.8370},
]
TARGET_CODES = [c["code"] for c in CLASSES]

SAMPLE_SPECS = [
    ("CLBBB", "clbbb", "Complete LBBB", "Wide notched QRS in I/aVL/V5-V6 with deep S in V1-V2; limb/precordial cross-lead coupling peaks on Lead II."),
    ("AFIB", "afib", "Atrial fibrillation", "Irregularly irregular RR intervals across all 12 leads without discrete P waves."),
    ("1AVB", "1avb", "First-degree AV block", "Prolonged PR interval (>200 ms) preceding every QRS complex in sinus rhythm."),
    ("NORM", "norm", "Normal sinus rhythm", "Regular narrow-complex rhythm with physiological upright P waves in I, II, aVF."),
]


class OnnxLeadAttn(nn.Module):
    """Deterministic export wrapper returning (logits [B, 6], attn_weights [B, 12, 12])."""

    def __init__(self, base: nn.Module):
        super().__init__()
        self.base = base

    def forward(self, signal: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        logits, attn = self.base(signal, return_attn=True)
        return logits, attn


def fetch_bytes(url: str) -> bytes:
    resp = requests.get(url, timeout=60)
    resp.raise_for_status()
    return resp.content


def load_wfdb_100hz(filename_lr: str) -> np.ndarray:
    """Download a single PTB-XL 100 Hz record (.hea + .dat) and return [12, 1000] float32 mV."""
    with tempfile.TemporaryDirectory() as tmp:
        stem = Path(tmp) / Path(filename_lr).name
        for ext in (".hea", ".dat"):
            (stem.with_suffix(ext)).write_bytes(fetch_bytes(f"{PHYSIONET_BASE}/{filename_lr}{ext}"))
        sig, meta = wfdb.rdsamp(str(stem))
    assert sig.shape == (1000, 12), f"unexpected shape {sig.shape}"
    expected = ["I", "II", "III", "AVR", "AVL", "AVF", "V1", "V2", "V3", "V4", "V5", "V6"]
    actual = [s.upper() for s in meta["sig_name"]]
    assert actual == expected, f"unexpected lead order {actual}"
    return sig.T.astype(np.float32)


def pick_fold10_samples(df: pd.DataFrame, model: nn.Module) -> list[dict]:
    """Select 4 clean, leak-free Fold-10 records (one per target condition) verified against the model."""
    fold10 = df[df["strat_fold"] == 10].copy()
    fold10["scp_dict"] = fold10["scp_codes"].apply(ast.literal_eval)
    picked: list[dict] = []

    for code, slug, short_label, note in SAMPLE_SPECS:
        # Prefer clean, single-target-label records validated by a human cardiologist.
        def matches(d: dict) -> bool:
            if d.get(code, 0) < 100:
                return False
            other = [c for c in TARGET_CODES if c != code and c in d]
            return len(other) == 0

        candidates = fold10[fold10["scp_dict"].apply(matches)].copy()
        if "validated_by_human" in candidates.columns:
            human = candidates[candidates["validated_by_human"] == True]  # noqa: E712
            if len(human) >= 3:
                candidates = human
        candidates = candidates.sort_values("ecg_id").head(6)

        best = None
        best_prob = -1.0
        for _, row in candidates.iterrows():
            sig = load_wfdb_100hz(row["filename_lr"])
            if not np.isfinite(sig).all():
                continue
            with torch.no_grad():
                logits, attn = model(torch.from_numpy(sig[None]))
                probs = torch.sigmoid(logits)[0].numpy()
            target_idx = TARGET_CODES.index(code)
            prob = float(probs[target_idx])
            if prob > best_prob:
                best_prob = prob
                best = (row, sig, probs, attn[0].numpy())

        if best is None:
            raise RuntimeError(f"Could not find Fold-10 record for {code}")

        row, sig, probs, attn = best
        age_raw = row.get("age")
        age = int(age_raw) if pd.notna(age_raw) and float(age_raw) < 120 else None
        sex = "F" if int(row.get("sex", 0)) == 1 else "M"
        # Quantize to integer microvolts (1000 = 1.000 mV), matching PTB-XL's 16-bit 1000/mV ADC resolution.
        quant_uv = np.rint(sig * 1000.0).astype(np.int16)
        recon = quant_uv.astype(np.float32) / 1000.0
        with torch.no_grad():
            q_logits, _ = model(torch.from_numpy(recon[None]))
            q_probs = torch.sigmoid(q_logits)[0].numpy()
        assert np.max(np.abs(probs - q_probs)) < 1e-4, "µV quantization drifted probability"

        picked.append(
            {
                "id": slug,
                "ecgId": int(row["ecg_id"]),
                "fold": int(row["strat_fold"]),
                "primaryCode": code,
                "groundTruth": [c for c in TARGET_CODES if c in row["scp_dict"]],
                "label": short_label,
                "demographics": f"{f'{age}y ' if age else ''}{sex} · PTB-XL #{int(row['ecg_id']):05d} (Fold 10)",
                "note": note,
                "recordPath": str(row["filename_lr"]),
                "physionetUrl": f"https://physionet.org/content/ptb-xl/1.0.3/{row['filename_lr']}.hea",
                "expectedProbs": [round(float(p), 4) for p in q_probs],
                "uv": quant_uv.tolist(),
            }
        )
        print(f"  picked {code:5s} -> PTB-XL #{int(row['ecg_id']):05d} (p={best_prob:.4f})")

    return picked


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("weights", type=Path, help="Path to best_lead_attn_model.pt")
    args = parser.parse_args()

    repo_dir = args.weights.resolve().parent
    sys.path.insert(0, str(repo_dir))
    from model import LeadAttnResNet  # type: ignore

    base = LeadAttnResNet(num_classes=6, d_model=128, nhead=4)
    state = torch.load(args.weights, map_location="cpu", weights_only=True)
    base.load_state_dict(state)
    base.eval()
    wrapper = OnnxLeadAttn(base).eval()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    staged = OUT_DIR / "model.onnx.tmp"
    dummy = torch.randn(1, 12, 1000, dtype=torch.float32)

    torch.onnx.export(
        wrapper,
        (dummy,),
        str(staged),
        input_names=["signal"],
        output_names=["logits", "attn"],
        opset_version=17,
        do_constant_folding=True,
        dynamo=False,
    )
    # Inline any external data if PyTorch split weights out
    onnx_model = onnx.load(str(staged), load_external_data=True)
    for old_data in OUT_DIR.glob("*.data"):
        old_data.unlink()
    onnx.save_model(onnx_model, str(staged), save_as_external_data=False)
    onnx.checker.check_model(str(staged))

    # Numerical parity check (intact 12-lead + Lead II detached)
    sess = ort.InferenceSession(str(staged), providers=["CPUExecutionProvider"])
    for mute_lead in (None, 1):
        test_in = dummy.clone()
        if mute_lead is not None:
            test_in[:, mute_lead, :] = 0.0
        with torch.no_grad():
            pt_logits, pt_attn = wrapper(test_in)
        ort_logits, ort_attn = sess.run(["logits", "attn"], {"signal": test_in.numpy()})
        logit_err = float(np.max(np.abs(pt_logits.numpy() - ort_logits)))
        attn_err = float(np.max(np.abs(pt_attn.numpy() - ort_attn)))
        assert logit_err < 1e-4 and attn_err < 1e-4, f"ONNX parity failed: logit={logit_err}, attn={attn_err}"
    print(f"ONNX parity verified (max |Δlogit|={logit_err:.2e}, max |Δattn|={attn_err:.2e})")

    digest = hashlib.sha256(staged.read_bytes()).hexdigest()[:12]
    for old in OUT_DIR.glob("model*.onnx"):
        old.unlink()
    target = OUT_DIR / f"model-{digest}.onnx"
    staged.rename(target)

    print("Fetching PTB-XL v1.0.3 metadata table (strat_fold == 10 held-out test set)...")
    csv_bytes = fetch_bytes(f"{PHYSIONET_BASE}/ptbxl_database.csv")
    df = pd.read_csv(io.BytesIO(csv_bytes))
    samples = pick_fold10_samples(df, wrapper)

    samples_payload = {
        "scaleUvPerMv": 1000,
        "sampleRateHz": 100,
        "durationSec": 10,
        "leads": LEAD_NAMES,
        "samples": [
            {
                "id": s["id"],
                "ecgId": s["ecgId"],
                "uv": s["uv"],
            }
            for s in samples
        ],
    }
    (OUT_DIR / "samples.json").write_text(json.dumps(samples_payload, separators=(",", ":")) + "\n")

    manifest = {
        "model": f"/models/ecg/{target.name}",
        "samplesUrl": "/models/ecg/samples.json",
        "checkpoint": "best_lead_attn_model.pt · 163,622 params · PTB-XL Fold 10 (N = 2,108)",
        "leads": LEAD_NAMES,
        "sampleRateHz": 100,
        "samplesPerLead": 1000,
        "classes": CLASSES,
        "samples": [{k: v for k, v in s.items() if k != "uv"} for s in samples],
    }
    (OUT_DIR / "model.json").write_text(json.dumps(manifest, indent=2) + "\n")

    model_kb = target.stat().st_size / 1024
    samples_kb = (OUT_DIR / "samples.json").stat().st_size / 1024
    print(f"Wrote {target.name} ({model_kb:.1f} KB), samples.json ({samples_kb:.1f} KB), and model.json")


if __name__ == "__main__":
    main()
