from __future__ import annotations

import argparse
import base64
import hashlib
import io
import json
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import run_triplet_sap_vllm_inference as V
from run_triplet_sap_inference import image_to_data_url


def demo_image_url(path: str, max_pixels: int) -> str:
    if max_pixels:
        from PIL import Image
        with Image.open(path) as img:
            if img.width * img.height > max_pixels:
                img = img.convert("RGB")
                s = (max_pixels / (img.width * img.height)) ** 0.5
                img = img.resize((round(img.width * s), round(img.height * s)), Image.Resampling.LANCZOS)
                buf = io.BytesIO()
                img.save(buf, format="PNG")
                return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    return image_to_data_url(Path(path), max_side=None)


class DemoInserter:
    def __init__(self, demos_file: Path, train_file: Path, input_file: Path, max_pixels: int):
        self.demos = json.loads(demos_file.read_text(encoding="utf-8"))["demos"]
        self.train = {}
        for line in train_file.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                self.train[r["sample_id"]] = r
        samples = json.loads(input_file.read_text(encoding="utf-8"))["samples"]
        self.by_frames = {tuple(s["input"]["frame_paths"][-8:]): s["sample_id"] for s in samples}
        assert len(self.by_frames) == len(samples), "frame lists do not identify test examples uniquely"
        self.max_pixels = max_pixels
        self.last_demo_ids: list[str] = []

    def demo_turns(self, test_id: str, system_prompt: str) -> list[dict[str, Any]]:
        turns = []
        for did in self.demos[test_id]:
            d = self.train[did]
            assert d["system_prompt"] == system_prompt, f"demonstration {did} has a different system prompt"
            content = [{"type": "text", "text": d["user_prompt"]}]
            content += [{"type": "image_url", "image_url": {"url": demo_image_url(p, self.max_pixels)}}
                        for p in d["frame_paths"]]
            turns.append({"role": "user", "content": content})
            turns.append({"role": "assistant", "content": d["target_text"]})
        return turns

    def build(self, original, **kw) -> list[dict[str, Any]]:
        messages = original(**kw)
        assert len(messages) == 2 and messages[0]["role"] == "system" and messages[1]["role"] == "user"
        test_id = self.by_frames[tuple(kw["frame_paths"])]
        self.last_demo_ids = list(self.demos[test_id])
        return [messages[0], *self.demo_turns(test_id, kw["system_prompt"]), messages[1]]


def main() -> None:
    if any(a in ("-h", "--help") for a in sys.argv[1:]):
        print("usage: run_icl_vllm.py --demos DEMOS --train-file TRAIN_FILE [--demo-max-image-pixels N] "
              "<run_triplet_sap_vllm_inference.py arguments>")
        V.parse_args()
    ap = argparse.ArgumentParser(add_help=False)
    ap.add_argument("--demos", type=Path, required=True)
    ap.add_argument("--train-file", type=Path, required=True)
    ap.add_argument("--demo-max-image-pixels", type=int, default=409920)
    own, rest = ap.parse_known_args()
    sys.argv = [sys.argv[0], *rest]
    args = V.parse_args()

    inserter = DemoInserter(own.demos, own.train_file, args.input_file, own.demo_max_image_pixels)
    original_build, original_call = V.build_vllm_messages, V.vllm_chat_completion

    def build(**kw):
        return inserter.build(original_build, **kw)

    def call(**kw):
        response = original_call(**kw)
        if isinstance(response, dict):
            response["icl_demo_sample_ids"] = list(inserter.last_demo_ids)
        return response

    V.build_vllm_messages = build
    V.vllm_chat_completion = call
    if args.output is not None:
        side = args.output.with_name(args.output.stem + "_icl.json")
        side.write_text(json.dumps({
            "demos_file": str(own.demos), "demos_sha256": hashlib.sha256(own.demos.read_bytes()).hexdigest(),
            "train_file": str(own.train_file), "demo_max_image_pixels": own.demo_max_image_pixels,
            "runner": "stabench/run_icl_vllm.py wrapping stabench/run_triplet_sap_vllm_inference.py",
        }, indent=2), encoding="utf-8")
    V.run(args)


if __name__ == "__main__":
    main()
