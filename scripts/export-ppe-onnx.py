"""Export a trained PPE checkpoint for the in-browser detector.

Writes public/models/ppe/model-<content hash>.onnx and public/models/ppe/model.json (input size,
class names, and which checkpoint it is). Weights are stored as fp16 by default, which halves
the download; input and output stay float32 so the browser decoder is unchanged. Then set `published: true` in src/data/ppeDemo.ts.

Run:
  uv run --python 3.12 --with ultralytics --with onnx --with onnxslim --with onnxconverter-common \
    python scripts/export-ppe-onnx.py path/to/best.pt --checkpoint "Phase 2 semi-supervised best.pt"
"""

import argparse
import hashlib
import json
import shutil
from pathlib import Path

from ultralytics import YOLO

OUT_DIR = Path(__file__).resolve().parent.parent / "public" / "models" / "ppe"
REQUIRED = {"person", "helmet", "safety-vest"}
# sh17_ssl.yaml trains on the 17 raw SH17 classes; detect.py expects the merged 12.
LABEL_SETS = {17: "sh17", 12: "merged"}
MAX_MB = 100


def to_fp16(src: Path, dst: Path) -> None:
    """fp16 weights with float32 IO. Stale value_info and fp16 Resize both break the converter."""
    import onnx
    from onnxconverter_common import float16

    graph = onnx.load(str(src))
    del graph.graph.value_info[:]
    onnx.save(float16.convert_float_to_float16(graph, keep_io_types=True, op_block_list=["Resize"]), str(dst))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("weights", type=Path, help="Ultralytics .pt checkpoint")
    parser.add_argument("--checkpoint", required=True, help='Shown under every result, e.g. "Phase 2 semi-supervised best.pt"')
    parser.add_argument("--imgsz", type=int, default=512, help="Input size; the repo trained at 512")
    parser.add_argument("--fp32", action="store_true", help="Keep fp32 weights (twice the download)")
    args = parser.parse_args()

    if not args.weights.is_file():
        raise SystemExit(f"no checkpoint at {args.weights}")

    model = YOLO(str(args.weights))
    names = [model.names[i] for i in sorted(model.names)]
    missing = REQUIRED - set(names)
    if missing:
        raise SystemExit(f"checkpoint lacks classes the compliance rules need: {sorted(missing)}")
    label_set = LABEL_SETS.get(len(names))
    if label_set is None:
        raise SystemExit(f"{len(names)} classes is neither the SH17 set (17) nor the merged set (12)")

    # fp32 input and output: the browser decoder reads a float32 head. NMS stays in the browser.
    onnx_path = Path(model.export(format="onnx", imgsz=args.imgsz, opset=17, simplify=True, dynamic=False))

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    staged = OUT_DIR / "model.onnx.tmp"
    if args.fp32:
        shutil.copyfile(onnx_path, staged)
    else:
        to_fp16(onnx_path, staged)
    # The name carries the content hash, so next.config.ts can cache it as immutable.
    digest = hashlib.sha256(staged.read_bytes()).hexdigest()[:12]
    for old in OUT_DIR.glob("model*.onnx"):
        old.unlink()
    target = OUT_DIR / f"model-{digest}.onnx"
    staged.rename(target)
    manifest = {"model": f"/models/ppe/{target.name}", "imgsz": args.imgsz, "names": names, "checkpoint": args.checkpoint, "labelSet": label_set}
    (OUT_DIR / "model.json").write_text(json.dumps(manifest, indent=2) + "\n")

    size_mb = target.stat().st_size / 1e6
    print(f"wrote {target} ({size_mb:.1f} MB) and model.json with {len(names)} classes")
    if size_mb > MAX_MB:
        print(f"warning: over {MAX_MB} MB; host it outside the repo or export a smaller model")


if __name__ == "__main__":
    main()
