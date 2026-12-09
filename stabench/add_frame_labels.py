from __future__ import annotations

import argparse
from collections import Counter
import json
from pathlib import Path
import time
from typing import Any

from evaluate_stabench_results import build_state_lookup, is_non_null_triplet, state_at_frame

LC_FULL_GROUPS = Path("data/segments_lc.json")
NULL_RULE = (
    "Triplets with a null component (or '-1') are dropped; a frame without a valid triplet "
    "has an empty list and is shown as 'no annotated triplet'. Valid triplets are sorted "
    "with duplicates kept."
)


def is_prostatd(config: dict[str, Any]) -> bool:
    return str(config.get("dataset", "")).lower().startswith("prostatd")


def default_groups_file(config: dict[str, Any]) -> Path:
    if is_prostatd(config):
        source = config.get("source_groups_json")
        if not source:
            raise SystemExit("ProstaTD input has no config.source_groups_json; pass --groups-file.")
        return Path(source)
    return LC_FULL_GROUPS


def frame_labels(lookup: dict, video: str, frame_index: int) -> dict[str, Any]:
    raw = state_at_frame(lookup, video, frame_index)
    raw_list = list(raw) if raw is not None else []
    return {
        "frame_index": frame_index,
        "triplets": sorted(t for t in raw_list if is_non_null_triplet(t)),
        "raw_triplets": raw_list,
    }


def runs_of(labels: list[dict[str, Any]]) -> int:
    return 1 + sum(1 for a, b in zip(labels, labels[1:]) if a["triplets"] != b["triplets"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input-file", type=Path, required=True, help="Benchmark input JSON (not modified).")
    parser.add_argument("--groups-file", type=Path, default=None,
                        help="Frame-level annotation groups. Default: full CholecT50 groups for LC, "
                             "the benchmark's source_groups_json for ProstaTD.")
    parser.add_argument("--output", type=Path, default=None,
                        help="New input JSON. Default: <input stem>_gtstate.json next to the input.")
    args = parser.parse_args()

    data = json.loads(args.input_file.read_text(encoding="utf-8"))
    config = data.get("config", {}) if isinstance(data.get("config"), dict) else {}
    samples = data.get("samples")
    if not isinstance(samples, list):
        raise SystemExit(f"Expected a samples list in {args.input_file}")
    groups_file = args.groups_file or default_groups_file(config)
    output = args.output or args.input_file.with_name(f"{args.input_file.stem}_gtstate.json")
    if output.resolve() == args.input_file.resolve():
        raise SystemExit("--output must differ from --input-file.")
    if output.exists():
        raise SystemExit(f"Output already exists; refusing to overwrite: {output}")

    lookup = build_state_lookup(groups_file)
    source = config.get("source_groups_json")
    source_lookup = (
        build_state_lookup(Path(source))
        if source and Path(source) != groups_file and Path(source).exists()
        else None
    )

    frames_total = frames_unlabelled = frames_all_null = frames_with_null = mismatches = 0
    run_hist: Counter[int] = Counter()
    for sample in samples:
        indices = [int(i) for i in sample["input"]["frame_indices"]]
        labels = [frame_labels(lookup, str(sample["video"]), i) for i in indices]
        sample["input"]["gt_frame_labels"] = labels
        run_hist[runs_of(labels)] += 1
        for item in labels:
            frames_total += 1
            if not item["raw_triplets"]:
                frames_unlabelled += 1
            elif not item["triplets"]:
                frames_all_null += 1
            elif len(item["triplets"]) != len(item["raw_triplets"]):
                frames_with_null += 1
            if source_lookup is not None:
                src = state_at_frame(source_lookup, str(sample["video"]), item["frame_index"])
                if src is not None and sorted(t for t in src if is_non_null_triplet(t)) != item["triplets"]:
                    mismatches += 1

    data.setdefault("config", {})["gt_frame_labels"] = {
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "builder": "stabench/add_frame_labels.py",
        "base_input_file": str(args.input_file),
        "groups_file": str(groups_file),
        "null_rule": NULL_RULE,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, ensure_ascii=False)
        handle.write("\n")

    print(f"Samples: {len(samples)} | frames: {frames_total}")
    print(f"Frames without any annotation group: {frames_unlabelled} ({frames_unlabelled / frames_total:.2%})")
    print(f"Frames whose triplets are all null: {frames_all_null} ({frames_all_null / frames_total:.2%})")
    print(f"Frames with some null triplets dropped: {frames_with_null} ({frames_with_null / frames_total:.2%})")
    print(f"Distinct label runs per 8-frame window: {dict(sorted(run_hist.items()))}")
    if source_lookup is not None:
        print(f"Mismatches with the benchmark's source groups ({source}): {mismatches}")
    print(f"Wrote {output}")


if __name__ == "__main__":
    main()
