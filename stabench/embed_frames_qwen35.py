from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_fold_split import FOLDS

MODEL = "Qwen/Qwen3.5-27B"
REVISION = "fc05daec18b0a78c049392ed2e771dde82bdf654"
BENCH = {
    "lc": Path("data/stabench_lc.json"),
    "rarp": Path("data/stabench_rarp.json"),
}
MAX_PIXELS = 409920
OUT = Path("results/qwen35_frame_features.npy")
OUT_IDS = Path("results/qwen35_frame_features_ids.json")
FOLD1 = {tag: set(FOLDS[tag][1]) for tag in FOLDS}


def load_vision(device):
    from huggingface_hub import snapshot_download
    from transformers import AutoConfig
    try:
        snap = Path(snapshot_download(MODEL, revision=REVISION, allow_patterns=["*.json", "*.safetensors"]))
        from safetensors import safe_open
        from transformers.models.qwen3_5.modeling_qwen3_5 import Qwen3_5VisionModel
        cfg = AutoConfig.from_pretrained(MODEL, revision=REVISION)
        vcfg = cfg.vision_config
        vcfg._attn_implementation = "sdpa"
        vis = Qwen3_5VisionModel._from_config(vcfg)
        index = json.loads((snap / "model.safetensors.index.json").read_text())["weight_map"]
        state = {}
        for shard in sorted({v for k, v in index.items() if k.startswith("model.visual.")}):
            with safe_open(str(snap / shard), framework="pt") as fh:
                for k in fh.keys():
                    if k.startswith("model.visual."):
                        state[k[len("model.visual."):]] = fh.get_tensor(k)
        missing, unexpected = vis.load_state_dict(state, strict=False)
        assert not missing and not unexpected, (missing[:5], unexpected[:5])
        print(f"loaded model.visual alone: {len(state)} tensors", flush=True)
        return vis.to(device, torch.bfloat16).eval()
    except Exception as exc:
        print(f"vision-only load failed ({type(exc).__name__}: {exc}); loading the full model", flush=True)
        from transformers import AutoModelForImageTextToText
        model = AutoModelForImageTextToText.from_pretrained(
            MODEL, revision=REVISION, dtype=torch.bfloat16, device_map={"": device.index or 0})
        return model.model.visual.eval()


class Frames(torch.utils.data.Dataset):
    def __init__(self, items, image_processor):
        self.items, self.ip = items, image_processor

    def __len__(self):
        return len(self.items)

    def __getitem__(self, i):
        sid, paths, is_test = self.items[i]
        images = []
        for p in paths:
            with Image.open(p) as img:
                img = img.convert("RGB")
            if not is_test and img.width * img.height > MAX_PIXELS:
                s = (MAX_PIXELS / (img.width * img.height)) ** 0.5
                img = img.resize((round(img.width * s), round(img.height * s)), Image.Resampling.LANCZOS)
            images.append(img)
        enc = self.ip(images=images, return_tensors="pt")
        return sid, enc["pixel_values"], enc["image_grid_thw"]


def main() -> None:
    for p in (OUT, OUT_IDS):
        if p.exists():
            raise SystemExit(f"Refusing to overwrite {p}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    from transformers import AutoProcessor
    device = torch.device("cuda", 0)
    processor = AutoProcessor.from_pretrained(MODEL, revision=REVISION)
    items, procedure = [], {}
    for tag, path in BENCH.items():
        for s in json.loads(path.read_text(encoding="utf-8"))["samples"]:
            items.append((s["sample_id"], list(s["input"]["frame_paths"][-8:]), s["video"] in FOLD1[tag]))
            procedure[s["sample_id"]] = tag
    vis = load_vision(device)
    loader = torch.utils.data.DataLoader(Frames(items, processor.image_processor), batch_size=None,
                                         num_workers=3, prefetch_factor=4)
    feats = np.zeros((len(items), 5120), dtype=np.float32)
    ids = []
    t0 = time.time()
    with torch.inference_mode():
        for n, (sid, pv, thw) in enumerate(loader):
            out = vis(pv.to(device, torch.bfloat16), grid_thw=thw.to(device), return_dict=True)
            tok = out.pooler_output if hasattr(out, "pooler_output") else out[1]
            tok = torch.cat(list(tok), 0) if isinstance(tok, (list, tuple)) else tok
            assert tok.shape[-1] == 5120, tok.shape
            feats[n] = tok.float().mean(0).cpu().numpy()
            ids.append(sid)
            if n % 500 == 0:
                print(f"{n}/{len(items)} examples, {time.time() - t0:.0f}s, tokens this example {tok.shape[0]}", flush=True)
    assert ids == [i[0] for i in items]
    assert np.isfinite(feats).all()
    np.save(OUT, feats)
    OUT_IDS.write_text(json.dumps({
        "ids": ids, "procedure": [procedure[i] for i in ids], "model": MODEL, "revision": REVISION,
        "features": "mean over all visual tokens (vision encoder + connector output, 5120-d) of the 8 input frames",
        "frames": "fold-1 examples unchanged; frames of other examples larger than 854x480 px downscaled",
        "script": "stabench/embed_frames_qwen35.py"}), encoding="utf-8")
    print(f"done: {len(ids)} examples in {time.time() - t0:.0f}s -> {OUT}", flush=True)


if __name__ == "__main__":
    main()
