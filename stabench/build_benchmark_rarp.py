from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor, as_completed
import json
import re
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any


INVALID_LABELS = {
    "",
    "-1",
    "none",
    "null",
    "null_instrument",
    "null_verb",
    "null_target",
    "nan",
}


def canonical_label(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip().casefold().replace("-", "_").replace(" ", "_")
    text = re.sub(r"_+", "_", text)
    if text in INVALID_LABELS or text.startswith("null_"):
        return None
    return text


def is_non_null_triplet(value: str) -> bool:
    parts = value.split(",")
    return len(parts) == 3 and all(canonical_label(part) is not None for part in parts)


def unique_triplets(values: list[str] | tuple[str, ...]) -> list[str]:
    return sorted(set(values))


def state_for_annotation(path: Path) -> tuple[str, ...]:
    annotation = json.loads(path.read_text(encoding="utf-8"))
    state: list[str] = []
    for shape in annotation.get("shapes", []):
        if not isinstance(shape, dict):
            continue
        attributes = shape.get("attributes", {})
        if not isinstance(attributes, dict):
            attributes = {}
        instrument = canonical_label(shape.get("label"))
        verb = canonical_label(attributes.get("Action"))
        target = canonical_label(attributes.get("Target"))
        if instrument is None or verb is None or target is None:
            state.append("-1")
        else:
            state.append(f"{instrument},{verb},{target}")
    return tuple(sorted(state))


def load_video_frames(video_dir: Path) -> list[dict[str, Any]]:
    frames: list[dict[str, Any]] = []
    for annotation_path in video_dir.glob("*.json"):
        try:
            frame_id = int(annotation_path.stem)
        except ValueError:
            continue
        image_path = annotation_path.with_suffix(".jpg")
        if not image_path.is_file():
            raise FileNotFoundError(f"Missing JPEG for annotation: {annotation_path}")
        frames.append(
            {
                "frame_id": frame_id,
                "annotation_path": annotation_path,
                "image_path": image_path,
                "state": state_for_annotation(annotation_path),
            }
        )
    frames.sort(key=lambda item: int(item["frame_id"]))
    if not frames:
        raise ValueError(f"No paired numeric JSON/JPG frames found in {video_dir}")
    return frames


def make_group(
    video: str,
    frames: list[dict[str, Any]],
    start_order: int,
    end_order: int,
    state: tuple[str, ...],
    source_index: int,
    video_index: int,
) -> dict[str, Any]:
    return {
        "source_segment_index": source_index,
        "video_segment_index": video_index,
        "video": video,
        "start_frame": int(frames[start_order]["frame_id"]),
        "end_frame": int(frames[end_order]["frame_id"]),
        "start_frame_order": start_order,
        "end_frame_order": end_order,
        "num_frames": end_order - start_order + 1,
        "triplets": list(state),
        "unique_triplets": unique_triplets(state),
    }


def group_video(video: str, frames: list[dict[str, Any]], source_offset: int) -> list[dict[str, Any]]:
    groups: list[dict[str, Any]] = []
    start_order = 0
    current_state = tuple(frames[0]["state"])
    for order in range(1, len(frames)):
        state = tuple(frames[order]["state"])
        if state == current_state:
            continue
        groups.append(
            make_group(
                video,
                frames,
                start_order,
                order - 1,
                current_state,
                source_offset + len(groups),
                len(groups),
            )
        )
        start_order = order
        current_state = state
    groups.append(
        make_group(
            video,
            frames,
            start_order,
            len(frames) - 1,
            current_state,
            source_offset + len(groups),
            len(groups),
        )
    )
    return groups


def segment_is_non_null(group: dict[str, Any]) -> bool:
    return bool(group["triplets"]) and all(is_non_null_triplet(value) for value in group["triplets"])


def length_bin(num_frames: int) -> str:
    if num_frames <= 7:
        return "4-7"
    if num_frames <= 15:
        return "8-15"
    return ">15"


def prior_segments(
    groups: list[dict[str, Any]], target_index: int, cutoff_order: int, count: int
) -> list[dict[str, Any]]:
    if count == 0:
        return []
    candidates = [
        group
        for group in groups[:target_index]
        if int(group["end_frame_order"]) < cutoff_order and segment_is_non_null(group)
    ]
    return candidates[-count:]


def make_sample(
    group: dict[str, Any],
    video_groups: list[dict[str, Any]],
    frames: list[dict[str, Any]],
    history_frames: int,
    history_segments: int,
    min_target_len: int,
) -> tuple[dict[str, Any] | None, str | None]:
    if not segment_is_non_null(group):
        return None, "null_target"
    if int(group["num_frames"]) < min_target_len:
        return None, "target_too_short"

    target_start_order = int(group["start_frame_order"])
    input_start_order = target_start_order - history_frames
    if input_start_order < 0:
        return None, "insufficient_history_frames"
    previous = prior_segments(
        video_groups,
        int(group["video_segment_index"]),
        input_start_order,
        history_segments,
    )
    if len(previous) < history_segments:
        return None, "insufficient_previous_nonnull_segments"

    history = frames[input_start_order:target_start_order]
    if len(history) != history_frames:
        raise RuntimeError("Unexpected retained-frame history length.")
    target_triplets = list(group["triplets"])
    components = []
    for triplet in target_triplets:
        instrument, verb, target = triplet.split(",")
        components.append({"instrument": instrument, "verb": verb, "target": target})

    video = str(group["video"])
    target_start = int(group["start_frame"])
    sample_id = f"{video}_seg{int(group['video_segment_index']):04d}_t{target_start:06d}"
    return {
        "sample_id": sample_id,
        "source_segment_index": int(group["source_segment_index"]),
        "video_segment_index": int(group["video_segment_index"]),
        "video": video,
        "target_segment": {
            "start_frame": target_start,
            "end_frame": int(group["end_frame"]),
            "start_frame_order": target_start_order,
            "end_frame_order": int(group["end_frame_order"]),
            "num_frames": int(group["num_frames"]),
            "phase": "not_available",
            "phases": [],
            "triplets": target_triplets,
            "raw_state_triplets": list(group["triplets"]),
            "components": components,
            "verbs": sorted({item["verb"] for item in components}),
            "instruments": sorted({item["instrument"] for item in components}),
            "targets": sorted({item["target"] for item in components}),
            "num_triplets": len(target_triplets),
            "length_bin": length_bin(int(group["num_frames"])),
        },
        "input": {
            "history_frame_count": history_frames,
            "frame_indices": [int(frame["frame_id"]) for frame in history],
            "frame_paths": [str(frame["image_path"]) for frame in history],
            "phase_context": None,
            "phase_context_source": "not_available_in_prostatd_v2",
            "last_input_frame_phase": [],
            "previous_segment_count": history_segments,
            "previous_segments": [
                {
                    "source_segment_index": int(previous_group["source_segment_index"]),
                    "video_segment_index": int(previous_group["video_segment_index"]),
                    "start_frame": int(previous_group["start_frame"]),
                    "end_frame": int(previous_group["end_frame"]),
                    "start_frame_order": int(previous_group["start_frame_order"]),
                    "triplets": list(previous_group["triplets"]),
                    "num_frames": int(previous_group["num_frames"]),
                }
                for previous_group in previous
            ],
        },
        "sampling": {
            "phase_stratum": "not_available",
            "length_bin": length_bin(int(group["num_frames"])),
            "target_triplet_count_type": "multi" if len(target_triplets) > 1 else "single",
        },
    }, None


def label_vocabulary(groups: list[dict[str, Any]]) -> dict[str, list[str]]:
    instruments: set[str] = set()
    verbs: set[str] = set()
    targets: set[str] = set()
    for group in groups:
        for triplet in group["unique_triplets"]:
            if not is_non_null_triplet(triplet):
                continue
            instrument, verb, target = triplet.split(",")
            instruments.add(instrument)
            verbs.add(verb)
            targets.add(target)
    return {
        "instruments": sorted(instruments),
        "verbs": sorted(verbs),
        "targets": sorted(targets),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prostatd-root", type=Path, default=Path("Data/ProstaTD/ProstaTDv2_640_cls"))
    parser.add_argument(
        "--groups-output",
        type=Path,
        default=Path("results/segments_rarp.json"),
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("results/stabench_rarp.json"),
    )
    parser.add_argument("--min-target-len", type=int, default=4)
    parser.add_argument("--history-frames", type=int, default=8)
    parser.add_argument("--history-segments", type=int, default=4)
    parser.add_argument("--workers", type=int, default=8, help="Concurrent annotation-reader threads.")
    args = parser.parse_args()
    if args.min_target_len < 1 or args.history_frames < 1 or args.history_segments < 0:
        raise SystemExit("Target length and history frames must be positive; history segments must be non-negative.")
    if args.workers < 1:
        raise SystemExit("--workers must be positive.")

    video_dirs = sorted(path for path in args.prostatd_root.iterdir() if path.is_dir())
    if not video_dirs:
        raise FileNotFoundError(f"No video directories found in {args.prostatd_root}")

    all_groups: list[dict[str, Any]] = []
    frames_by_video: dict[str, list[dict[str, Any]]] = {}
    groups_by_video: dict[str, list[dict[str, Any]]] = {}
    loaded_frames: dict[str, list[dict[str, Any]]] = {}
    with ThreadPoolExecutor(max_workers=args.workers) as executor:
        futures = {executor.submit(load_video_frames, video_dir): video_dir for video_dir in video_dirs}
        for future in as_completed(futures):
            video_dir = futures[future]
            frames = future.result()
            loaded_frames[video_dir.name] = frames
            print(f"Loaded {video_dir.name}: {len(frames):,} retained frames", flush=True)

    for video_dir in video_dirs:
        frames = loaded_frames[video_dir.name]
        groups = group_video(video_dir.name, frames, len(all_groups))
        frames_by_video[video_dir.name] = frames
        groups_by_video[video_dir.name] = groups
        all_groups.extend(groups)
        print(f"Grouped {video_dir.name}: {len(groups):,} segments", flush=True)

    vocabulary = label_vocabulary(all_groups)
    total_frames = sum(len(frames) for frames in frames_by_video.values())
    grouping_rule = (
        "Adjacent retained frames in numeric filename order are merged only when their full "
        "sorted IVT annotation lists, including duplicate multiplicity, are identical."
    )
    groups_report = {
        "summary": {
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "dataset": "ProstaTDv2_cls",
            "prostatd_root": str(args.prostatd_root),
            "raw_data_modified": False,
            "num_videos": len(video_dirs),
            "total_retained_frames": total_frames,
            "total_groups": len(all_groups),
            "min_group_length": min(int(group["num_frames"]) for group in all_groups),
            "max_group_length": max(int(group["num_frames"]) for group in all_groups),
            "groups_per_video": {video: len(groups) for video, groups in groups_by_video.items()},
            "label_vocabulary": vocabulary,
            "grouping_rule": grouping_rule,
        },
        "groups": all_groups,
    }

    samples: list[dict[str, Any]] = []
    rejected: Counter[str] = Counter()
    for video, groups in groups_by_video.items():
        for group in groups:
            sample, reason = make_sample(
                group,
                groups,
                frames_by_video[video],
                args.history_frames,
                args.history_segments,
                args.min_target_len,
            )
            if sample is None:
                rejected[str(reason)] += 1
            else:
                samples.append(sample)
    samples.sort(key=lambda sample: (sample["video"], int(sample["target_segment"]["start_frame_order"])))
    max_triplets = max((sample["target_segment"]["num_triplets"] for sample in samples), default=0)

    benchmark = {
        "config": {
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "dataset": "ProstaTDv2_cls",
            "source_groups_json": str(args.groups_output),
            "prostatd_root": str(args.prostatd_root),
            "raw_data_modified": False,
            "min_target_len": args.min_target_len,
            "history_frames": args.history_frames,
            "history_segments": args.history_segments,
            "phase_context_available": False,
            "phase_context_source": "not_available_in_prostatd_v2",
            "label_vocabulary": vocabulary,
            "max_predicted_triplets": max_triplets,
            "prompt_files": {
                "frames_system": "prompts/triplet_sap_prostatd_system_prompt.txt",
                "frames_user": "prompts/triplet_sap_prostatd_user_prompt.txt",
            },
            "target_label_rule": "The full non-null raw IVT annotation list of the target segment, including duplicate rows representing concurrent interactions.",
            "grouping_rule": grouping_rule,
        },
        "summary": {
            "total_samples": len(samples),
            "source_total_segments": len(all_groups),
            "total_retained_frames": total_frames,
            "video_counts": dict(sorted(Counter(sample["video"] for sample in samples).items())),
            "length_bin_counts": dict(sorted(Counter(sample["target_segment"]["length_bin"] for sample in samples).items())),
            "target_triplet_count_type_counts": dict(
                sorted(Counter(sample["sampling"]["target_triplet_count_type"] for sample in samples).items())
            ),
            "target_triplet_cardinality_counts": dict(
                sorted(Counter(sample["target_segment"]["num_triplets"] for sample in samples).items())
            ),
            "max_target_triplets": max_triplets,
            "rejection_counts": dict(sorted(rejected.items())),
        },
        "samples": samples,
    }

    args.groups_output.parent.mkdir(parents=True, exist_ok=True)
    args.groups_output.write_text(json.dumps(groups_report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(benchmark, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Canonical groups: {len(all_groups):,} -> {args.groups_output}")
    print(f"STABench examples: {len(samples):,} -> {args.output}")
    print(f"Vocabulary: {vocabulary}")
    print(f"Max target triplets: {max_triplets}")
    print(f"Rejections: {dict(sorted(rejected.items()))}")


if __name__ == "__main__":
    main()
