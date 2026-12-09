from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import json

from run_triplet_sap_inference import latest_rows_by_sample_id, matching_config_path, read_jsonl, safe_name
import triplet_sap_text_block_inference as engine

PROMPTS = Path("prompts")


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--captions-file", type=Path, required=True,
                        help="Caption JSONL written by stabench/run_frame_captioning.py.")


def prepare(args: argparse.Namespace, data: dict[str, Any]) -> None:
    if not args.captions_file.exists():
        raise SystemExit(f"Captions file does not exist: {args.captions_file}")
    rows = latest_rows_by_sample_id(read_jsonl(args.captions_file))
    usable = {row["sample_id"]: row for row in rows if row.get("caption") and not row.get("error")}
    models = sorted({str(row.get("model")) for row in usable.values()})
    if len(models) != 1:
        raise SystemExit(f"Expected captions from exactly one model in {args.captions_file}, found {models}.")
    args.captions = usable
    args.caption_model = models[0]
    prompts = {row.get("user_prompt") for row in usable.values()}
    if len(prompts) > 1:
        raise SystemExit(f"{args.captions_file} mixes captions made with {len(prompts)} different caption prompts.")
    caption_config_path = matching_config_path(args.captions_file)
    caption_config = json.loads(caption_config_path.read_text()) if caption_config_path.exists() else {}
    args.caption_prompt = caption_config.get("caption_prompt")
    args.caption_user_prompt = next(iter(prompts), None)
    sample_ids = {s["sample_id"] for s in data.get("samples", [])}
    covered = len(sample_ids & set(usable))
    args.caption_coverage = f"{covered}/{len(sample_ids)}"
    print(f"Captions by {args.caption_model}: {covered} of {len(sample_ids)} samples have a usable caption.")


def make_block(sample: dict[str, Any], args: argparse.Namespace, image_frames: list[int]) -> tuple[str, dict[str, Any]]:
    row = args.captions.get(sample["sample_id"])
    if row is None:
        raise ValueError(f"no usable caption for {sample['sample_id']} in {args.captions_file}")
    indices = [int(i) for i in row.get("frame_indices") or []]
    stored = [int(i) for i in sample["input"]["frame_indices"]]
    if not indices or indices != stored[-len(indices):]:
        raise ValueError("caption frame indices do not match the sample's final input frames")
    header = f"Description of the input frames (frames {indices[0]}-{indices[-1]}):"
    block = f"{header}\n{row['caption'].strip()}\n\n"
    return block, {"caption_used": row["caption"], "caption_model": row.get("model"),
                   "caption_frame_indices": indices}


SPEC = engine.TextBlockSpec(
    kind="frame_caption",
    placeholder="caption_block",
    file_tag="caption",
    description=__doc__,
    allowed_modes=("none",),
    default_user_prompts={
        ("lc", "none"): PROMPTS / "triplet_sap_caption_user_prompt.txt",
        ("rarp", "none"): PROMPTS / "triplet_sap_prostatd_caption_user_prompt.txt",
    },
    default_system_prompts={
        ("lc", "none"): PROMPTS / "triplet_sap_caption_system_prompt.txt",
        ("rarp", "none"): PROMPTS / "triplet_sap_prostatd_caption_system_prompt.txt",
    },
    add_arguments=add_arguments,
    prepare=prepare,
    make_block=make_block,
    filename_tag=lambda args: f"_capby_{safe_name(args.caption_model)[:24]}"
    + (f"_{args.caption_prompt}" if args.caption_prompt else ""),
    config_extras=lambda args: {
        "captions_file": str(args.captions_file),
        "caption_model": args.caption_model,
        "caption_prompt": args.caption_prompt,
        "caption_user_prompt": args.caption_user_prompt,
        "caption_coverage": args.caption_coverage,
    },
)


if __name__ == "__main__":
    engine.run(SPEC, engine.build_parser(SPEC).parse_args())
