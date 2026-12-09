from __future__ import annotations

import argparse
from pathlib import Path
from typing import Any

import triplet_sap_text_block_inference as engine

PROMPTS = Path("prompts")
NO_TRIPLET = "no triplet performed"
HEADER = "Triplets performed in the input frames, ordered from earliest to latest:"


def add_arguments(parser: argparse.ArgumentParser) -> None:
    parser.add_argument(
        "--gt-frames",
        type=int,
        default=None,
        help="Number of final input frames whose labels are given. Default 8 in mode none; "
        "in mode frames it always equals --history-frames.",
    )


def prepare(args: argparse.Namespace, data: dict[str, Any]) -> None:
    samples = data.get("samples", [])
    missing = sum(1 for s in samples if "gt_frame_labels" not in s.get("input", {}))
    if missing:
        raise SystemExit(
            f"{missing} samples in {args.input_file} have no input.gt_frame_labels; "
            "create the input with stabench/add_frame_labels.py."
        )
    if args.visual_input_mode == "frames":
        if args.gt_frames is not None and args.gt_frames != args.history_frames:
            raise SystemExit("In frames mode the labels cover exactly the images: --gt-frames must equal --history-frames.")
        args.gt_frames = args.history_frames
    elif args.gt_frames is None:
        args.gt_frames = 8
    if args.gt_frames < 1:
        raise SystemExit("--gt-frames must be positive.")
    args.gt_labels_source = data.get("config", {}).get("gt_frame_labels")


def merge_runs(labels: list[dict[str, Any]]) -> list[dict[str, Any]]:
    runs: list[dict[str, Any]] = []
    for item in labels:
        if runs and runs[-1]["triplets"] == item["triplets"]:
            runs[-1]["end_frame"] = item["frame_index"]
        else:
            runs.append({"start_frame": item["frame_index"], "end_frame": item["frame_index"],
                         "triplets": list(item["triplets"])})
    return runs


def format_runs(runs: list[dict[str, Any]]) -> str:
    lines = []
    for idx, run in enumerate(runs, start=1):
        triplets = " + ".join(run["triplets"]) if run["triplets"] else NO_TRIPLET
        lines.append(f"{idx}. frames {run['start_frame']}-{run['end_frame']}: {triplets}")
    return "\n".join(lines)


def make_block(sample: dict[str, Any], args: argparse.Namespace, image_frames: list[int]) -> tuple[str, dict[str, Any]]:
    labels = sample["input"]["gt_frame_labels"]
    if args.gt_frames > len(labels):
        raise ValueError(f"Requested {args.gt_frames} labelled frames, but the sample stores {len(labels)}.")
    chosen = labels[-args.gt_frames:]
    if args.visual_input_mode == "frames" and [int(x["frame_index"]) for x in chosen] != [int(i) for i in image_frames]:
        raise ValueError("Ground-truth labels do not match the input frames sent as images.")
    runs = merge_runs(chosen)
    block = f"{HEADER}\n{format_runs(runs)}\n\n"
    return block, {"gt_frames_used": len(chosen), "gt_frame_state_used": runs}


SPEC = engine.TextBlockSpec(
    kind="gt_frame_state",
    placeholder="gt_state_block",
    file_tag="gtstate",
    description=__doc__,
    allowed_modes=("none",),
    default_user_prompts={
        ("lc", "none"): PROMPTS / "triplet_sap_gtstate_only_user_prompt.txt",
        ("rarp", "none"): PROMPTS / "triplet_sap_prostatd_gtstate_only_user_prompt.txt",
    },
    default_system_prompts={
        ("lc", "none"): PROMPTS / "triplet_sap_gtstate_only_system_prompt.txt",
        ("rarp", "none"): PROMPTS / "triplet_sap_prostatd_gtstate_only_system_prompt.txt",
    },
    add_arguments=add_arguments,
    prepare=prepare,
    make_block=make_block,
    filename_tag=lambda args: f"_gt{args.gt_frames}",
    config_extras=lambda args: {
        "gt_frames": args.gt_frames,
        "gt_labels_source": args.gt_labels_source,
        "gt_no_triplet_text": NO_TRIPLET,
    },
)


if __name__ == "__main__":
    engine.run(SPEC, engine.build_parser(SPEC).parse_args())
