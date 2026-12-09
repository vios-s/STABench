from __future__ import annotations

import argparse
import json
import random
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any


PHASES = [
    "preparation",
    "carlot-triangle-dissection",
    "clipping-and-cutting",
    "gallbladder-dissection",
    "gallbladder-packaging",
    "cleaning-and-coagulation",
    "gallbladder-extraction",
]


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object: {path}")
    return data


def phase_names_at(label_data: dict[str, Any], frame_idx: int) -> tuple[str, ...]:
    rows = label_data.get("annotations", {}).get(str(frame_idx), [])
    phases: list[str] = []
    for row in rows:
        if not isinstance(row, list) or len(row) < 15:
            continue
        phase_id = row[14]
        if phase_id == -1:
            phases.append("-1")
        else:
            phases.append(str(label_data.get("categories", {}).get("phase", {}).get(str(phase_id), phase_id)))
    return tuple(sorted(set(phases)))


def segment_phases(label_data: dict[str, Any], segment: dict[str, Any]) -> tuple[str, ...]:
    phases: set[str] = set()
    for frame_idx in range(int(segment["start_frame"]), int(segment["end_frame"]) + 1):
        phases.update(phase_names_at(label_data, frame_idx))
    return tuple(sorted(phases))


def triplet_components(triplet: str) -> dict[str, str]:
    if triplet == "-1":
        return {"instrument": "-1", "verb": "-1", "target": "-1"}
    parts = [part.strip() for part in triplet.split(",")]
    if len(parts) != 3:
        return {"instrument": "", "verb": "", "target": ""}
    return {"instrument": parts[0], "verb": parts[1], "target": parts[2]}


def length_bin(num_frames: int) -> str:
    if num_frames <= 7:
        return "4-7"
    if num_frames <= 15:
        return "8-15"
    return ">15"


def sorted_video_segments(groups: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    by_video: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for global_idx, group in enumerate(groups):
        item = dict(group)
        item["source_segment_index"] = global_idx
        by_video[str(item["video"])].append(item)

    for video, rows in by_video.items():
        rows.sort(key=lambda item: int(item["start_frame"]))
        for video_idx, item in enumerate(rows):
            item["video_segment_index"] = video_idx
    return dict(sorted(by_video.items()))


def previous_completed_segments(
    video_segments: list[dict[str, Any]],
    target_video_segment_index: int,
    cutoff_frame: int,
    count: int,
) -> list[dict[str, Any]]:
    previous = [
        segment
        for segment in video_segments[:target_video_segment_index]
        if int(segment["end_frame"]) < cutoff_frame
    ]
    return previous[-count:]


def build_candidate(
    segment: dict[str, Any],
    video_segments: list[dict[str, Any]],
    label_data: dict[str, Any],
    cholec_root: Path,
    history_frames: int,
    history_segments: int,
    include_phase_crossing: bool = False,
) -> dict[str, Any] | None:
    target_start = int(segment["start_frame"])
    input_start = target_start - history_frames
    input_end = target_start - 1
    if input_start < 0:
        return None

    prev_segments = previous_completed_segments(
        video_segments,
        int(segment["video_segment_index"]),
        input_start,
        history_segments,
    )
    if len(prev_segments) < history_segments:
        return None

    phases = segment_phases(label_data, segment)
    if len(phases) == 1 and phases[0] in PHASES:
        target_phase = phases[0]
    elif include_phase_crossing and len(phases) > 1 and all(phase in PHASES for phase in phases):
        target_phase = "phase-crossing"
    else:
        return None

    input_frame_indices = list(range(input_start, input_end + 1))
    video = str(segment["video"])
    input_frame_paths = [
        str(cholec_root / "videos" / video / f"{frame_idx:06d}.png")
        for frame_idx in input_frame_indices
    ]
    last_input_phases = phase_names_at(label_data, input_end)
    target_triplets = list(segment["triplets"])
    target_components = [triplet_components(triplet) for triplet in target_triplets]
    target_verbs = sorted({item["verb"] for item in target_components})
    target_instruments = sorted({item["instrument"] for item in target_components})
    target_targets = sorted({item["target"] for item in target_components})

    sample_id = f"{video}_seg{int(segment['video_segment_index']):04d}_t{target_start:06d}"
    return {
        "sample_id": sample_id,
        "source_segment_index": int(segment["source_segment_index"]),
        "video_segment_index": int(segment["video_segment_index"]),
        "video": video,
        "target_segment": {
            "start_frame": target_start,
            "end_frame": int(segment["end_frame"]),
            "num_frames": int(segment["num_frames"]),
            "phase": target_phase,
            "phases": list(phases),
            "triplets": target_triplets,
            "components": target_components,
            "verbs": target_verbs,
            "instruments": target_instruments,
            "targets": target_targets,
            "num_triplets": len(target_triplets),
            "length_bin": length_bin(int(segment["num_frames"])),
        },
        "input": {
            "history_frame_count": history_frames,
            "frame_indices": input_frame_indices,
            "frame_paths": input_frame_paths,
            "last_input_frame_phase": list(last_input_phases),
            "previous_segment_count": history_segments,
            "previous_segments": [
                {
                    "source_segment_index": int(prev["source_segment_index"]),
                    "video_segment_index": int(prev["video_segment_index"]),
                    "start_frame": int(prev["start_frame"]),
                    "end_frame": int(prev["end_frame"]),
                    "num_frames": int(prev["num_frames"]),
                    "triplets": list(prev["triplets"]),
                }
                for prev in prev_segments
            ],
        },
        "sampling": {
            "phase_stratum": target_phase,
            "length_bin": length_bin(int(segment["num_frames"])),
            "target_triplet_count_type": "multi" if len(target_triplets) > 1 else "single",
        },
    }


def stratified_sample_phase(
    candidates: list[dict[str, Any]],
    samples_per_phase: int,
    rng: random.Random,
) -> list[dict[str, Any]]:
    by_bin: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for candidate in candidates:
        by_bin[candidate["sampling"]["length_bin"]].append(candidate)
    for rows in by_bin.values():
        rng.shuffle(rows)

    bins = ["4-7", "8-15", ">15"]
    quota = samples_per_phase // len(bins)
    remainder = samples_per_phase % len(bins)
    selected: list[dict[str, Any]] = []
    selected_ids: set[str] = set()

    for idx, bin_name in enumerate(bins):
        target = quota + (1 if idx < remainder else 0)
        take = by_bin[bin_name][:target]
        selected.extend(take)
        selected_ids.update(item["sample_id"] for item in take)

    if len(selected) < samples_per_phase:
        leftovers = [
            item
            for bin_name in bins
            for item in by_bin[bin_name]
            if item["sample_id"] not in selected_ids
        ]
        rng.shuffle(leftovers)
        selected.extend(leftovers[: samples_per_phase - len(selected)])

    if len(selected) > samples_per_phase:
        selected = selected[:samples_per_phase]
    selected.sort(key=lambda item: (item["video"], item["target_segment"]["start_frame"]))
    return selected


def proportional_sample_phase(
    candidates: list[dict[str, Any]],
    proportion: float,
    rng: random.Random,
) -> list[dict[str, Any]]:
    sample_count = round(len(candidates) * proportion)
    selected = rng.sample(candidates, sample_count)
    selected.sort(key=lambda item: (item["video"], item["target_segment"]["start_frame"]))
    return selected


def summarize(samples: list[dict[str, Any]], candidates_by_phase: dict[str, list[dict[str, Any]]]) -> dict[str, Any]:
    phase_counts = Counter(sample["target_segment"]["phase"] for sample in samples)
    length_bins = Counter(sample["target_segment"]["length_bin"] for sample in samples)
    triplet_count_types = Counter(sample["sampling"]["target_triplet_count_type"] for sample in samples)
    verb_counts = Counter(verb for sample in samples for verb in sample["target_segment"]["verbs"])
    triplet_counts = Counter(triplet for sample in samples for triplet in sample["target_segment"]["triplets"])
    video_counts = Counter(sample["video"] for sample in samples)
    return {
        "total_samples": len(samples),
        "phase_counts": dict(sorted(phase_counts.items())),
        "candidate_counts_by_phase": {
            phase: len(candidates_by_phase.get(phase, []))
            for phase in [*PHASES, "phase-crossing"]
        },
        "length_bin_counts": dict(sorted(length_bins.items())),
        "target_triplet_count_type_counts": dict(sorted(triplet_count_types.items())),
        "target_verb_counts": dict(sorted(verb_counts.items())),
        "unique_target_triplets": len(triplet_counts),
        "top_target_triplets": [
            {"triplet": triplet, "count": count}
            for triplet, count in triplet_counts.most_common(30)
        ],
        "video_counts": dict(sorted(video_counts.items())),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--groups-json",
        type=Path,
        default=Path("results/segments_lc_complete.json"),
        help="Segment file of filter_incomplete_segments_lc.py.",
    )
    parser.add_argument(
        "--cholec-root",
        type=Path,
        default=Path("Data/CholecT50/CholecT50"),
        help="Raw CholecT50 root with labels/ and videos/.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("results/stabench_lc.json"),
        help="Output sampled benchmark JSON.",
    )
    parser.add_argument("--min-target-len", type=int, default=4)
    parser.add_argument("--history-frames", type=int, default=8)
    parser.add_argument("--history-segments", type=int, default=4)
    parser.add_argument("--samples-per-phase", type=int, default=150)
    parser.add_argument(
        "--proportion",
        type=float,
        default=None,
        help="Uniformly sample this proportion within each phase (for example, 0.20).",
    )
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument(
        "--all-eligible",
        action="store_true",
        help="Write every eligible candidate instead of phase-stratified sampling.",
    )
    parser.add_argument(
        "--include-phase-crossing",
        action="store_true",
        help="Include phase-crossing target segments as a separate phase-crossing stratum.",
    )
    parser.add_argument(
        "--include-minus-one-targets",
        action="store_true",
        help="Keep targets whose triplet set is only ['-1']. Default: exclude them.",
    )
    args = parser.parse_args()

    if args.proportion is not None and not 0 < args.proportion <= 1:
        raise ValueError("--proportion must be in the interval (0, 1]")

    group_report = load_json(args.groups_json)
    groups = group_report.get("groups", [])
    if not isinstance(groups, list):
        raise ValueError(f"Expected list at groups in {args.groups_json}")

    by_video = sorted_video_segments(groups)
    label_cache: dict[str, dict[str, Any]] = {}
    candidates_by_phase: dict[str, list[dict[str, Any]]] = defaultdict(list)
    rejection_counts: Counter[str] = Counter()

    for video, video_segments in by_video.items():
        label_path = args.cholec_root / "labels" / f"{video}.json"
        if not label_path.exists():
            rejection_counts["missing_label_file"] += len(video_segments)
            continue
        label_cache[video] = load_json(label_path)
        for segment in video_segments:
            if int(segment["num_frames"]) < args.min_target_len:
                rejection_counts["target_too_short"] += 1
                continue
            if not args.include_minus_one_targets and list(segment["triplets"]) == ["-1"]:
                rejection_counts["minus_one_target"] += 1
                continue
            candidate = build_candidate(
                segment=segment,
                video_segments=video_segments,
                label_data=label_cache[video],
                cholec_root=args.cholec_root,
                history_frames=args.history_frames,
                history_segments=args.history_segments,
                include_phase_crossing=args.include_phase_crossing,
            )
            if candidate is None:
                rejection_counts["failed_context_or_phase_filter"] += 1
                continue
            candidates_by_phase[candidate["target_segment"]["phase"]].append(candidate)

    sample_phases = [*PHASES, "phase-crossing"] if args.include_phase_crossing else PHASES
    undersampled_phases: dict[str, int] = {}
    if args.all_eligible:
        samples = [
            candidate
            for phase in sample_phases
            for candidate in candidates_by_phase.get(phase, [])
        ]
        samples.sort(key=lambda item: (item["video"], item["target_segment"]["start_frame"]))
    elif args.proportion is not None:
        rng = random.Random(args.seed)
        samples = []
        for phase in sample_phases:
            samples.extend(
                proportional_sample_phase(candidates_by_phase.get(phase, []), args.proportion, rng)
            )
    else:
        rng = random.Random(args.seed)
        samples = []
        for phase in sample_phases:
            candidates = candidates_by_phase.get(phase, [])
            if len(candidates) < args.samples_per_phase:
                undersampled_phases[phase] = len(candidates)
            samples.extend(stratified_sample_phase(candidates, args.samples_per_phase, rng))

    config = {
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "source_groups_json": str(args.groups_json),
        "cholec_root": str(args.cholec_root),
        "seed": args.seed,
        "min_target_len": args.min_target_len,
        "history_frames": args.history_frames,
        "history_segments": args.history_segments,
        "all_eligible": args.all_eligible,
        "samples_per_phase": None if args.all_eligible or args.proportion is not None else args.samples_per_phase,
        "sampling_proportion": args.proportion,
        "exclude_phase_crossing_targets": not args.include_phase_crossing,
        "exclude_only_minus_one_targets": not args.include_minus_one_targets,
        "phase_context_source": "last_input_frame_phase",
        "sampling_notes": (
            "All eligible segments are included; no sampling."
            if args.all_eligible
            else "Uniform random sampling within each target-phase stratum, preserving phase "
            "proportions from the full eligible set."
            if args.proportion is not None
            else "Hard-stratified by target phase. Within each phase, sampling uses "
            "best-effort balance over target length bins 4-7, 8-15, and >15."
        ),
    }
    output = {
        "config": config,
        "summary": {
            **summarize(samples, candidates_by_phase),
            "source_total_segments": len(groups),
            "rejection_counts": dict(sorted(rejection_counts.items())),
            "undersampled_phases": undersampled_phases,
        },
        "samples": samples,
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as f:
        json.dump(output, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print("STABench LC examples")
    print(f"  source segments: {len(groups)}")
    print(f"  samples: {len(samples)}")
    print(f"  output: {args.output}")
    print(f"  phase_counts: {output['summary']['phase_counts']}")
    print(f"  candidate_counts_by_phase: {output['summary']['candidate_counts_by_phase']}")
    print(f"  length_bin_counts: {output['summary']['length_bin_counts']}")
    print(f"  rejection_counts: {output['summary']['rejection_counts']}")
    if undersampled_phases:
        print(f"  undersampled_phases: {undersampled_phases}")


if __name__ == "__main__":
    main()
