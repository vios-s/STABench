from __future__ import annotations

import argparse
import json
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object: {path}")
    return data


def triplet_name(categories: dict[str, Any], triplet_id: Any) -> str:
    if triplet_id == -1:
        return "-1"
    return str(categories.get("triplet", {}).get(str(triplet_id), triplet_id))


def frame_triplet_state(label_data: dict[str, Any], frame_idx: int) -> tuple[str, ...]:
    annotations = label_data.get("annotations", {})
    rows = annotations.get(str(frame_idx), [])
    if not rows:
        return tuple()
    triplets = [triplet_name(label_data.get("categories", {}), row[0]) for row in rows if isinstance(row, list) and row]
    return tuple(sorted(triplets))


def group_video(label_path: Path) -> list[dict[str, Any]]:
    data = load_json(label_path)
    num_frames = int(data.get("num_frames", len(data.get("annotations", {}))))
    groups: list[dict[str, Any]] = []

    current_state: tuple[str, ...] | None = None
    current_start = 0

    for frame_idx in range(num_frames):
        state = frame_triplet_state(data, frame_idx)
        if current_state is None:
            current_state = state
            current_start = frame_idx
            continue
        if state != current_state:
            groups.append(
                {
                    "video": label_path.stem,
                    "start_frame": current_start,
                    "end_frame": frame_idx - 1,
                    "num_frames": frame_idx - current_start,
                    "triplets": list(current_state),
                }
            )
            current_state = state
            current_start = frame_idx

    if current_state is not None:
        groups.append(
            {
                "video": label_path.stem,
                "start_frame": current_start,
                "end_frame": num_frames - 1,
                "num_frames": num_frames - current_start,
                "triplets": list(current_state),
            }
        )
    return groups


def summarize(groups: list[dict[str, Any]], num_videos: int, total_frames: int) -> dict[str, Any]:
    lengths = [int(group["num_frames"]) for group in groups]
    groups_per_video = Counter(group["video"] for group in groups)
    state_counts = Counter(tuple(group["triplets"]) for group in groups)
    return {
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "num_videos": num_videos,
        "total_frames": total_frames,
        "total_groups": len(groups),
        "min_group_length": min(lengths) if lengths else 0,
        "max_group_length": max(lengths) if lengths else 0,
        "mean_group_length": sum(lengths) / len(lengths) if lengths else 0.0,
        "groups_per_video": dict(sorted(groups_per_video.items())),
        "top_triplet_states": [
            {
                "triplets": list(state),
                "group_count": count,
            }
            for state, count in state_counts.most_common(30)
        ],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--cholec-root",
        type=Path,
        default=Path("Data/CholecT50/CholecT50"),
        help="Raw CholecT50 root containing labels/.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("results/segments_lc.json"),
        help="Output JSON containing groups and summary.",
    )
    args = parser.parse_args()

    label_files = sorted((args.cholec_root / "labels").glob("VID*.json"))
    all_groups: list[dict[str, Any]] = []
    total_frames = 0
    for label_path in label_files:
        data = load_json(label_path)
        total_frames += int(data.get("num_frames", 0))
        all_groups.extend(group_video(label_path))

    report = {
        "summary": summarize(all_groups, len(label_files), total_frames),
        "groups": all_groups,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)
        f.write("\n")

    summary = report["summary"]
    print("Raw CholecT50 identical-triplet consecutive groups")
    print(f"  videos: {summary['num_videos']}")
    print(f"  total_frames: {summary['total_frames']}")
    print(f"  total_groups: {summary['total_groups']}")
    print(f"  min_group_length: {summary['min_group_length']}")
    print(f"  max_group_length: {summary['max_group_length']}")
    print(f"  mean_group_length: {summary['mean_group_length']:.2f}")
    print(f"Saved report to: {args.output}")


if __name__ == "__main__":
    main()
