from __future__ import annotations

import argparse
import bisect
import json
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Iterable


DEFAULT_CHOLECT_CANONICAL = Path("data/segments_lc.json")
DEFAULT_PROSTATD_CANONICAL = Path(
    "data/segments_rarp.json"
)
INVALID_COMPONENTS = {"", "-1", "null_instrument", "null_verb", "null_target"}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--results", type=Path, required=True, help="Full prediction JSONL file.")
    parser.add_argument(
        "--duplicate-mode",
        choices=("both", "deduplicate", "duplicate"),
        default="both",
        help="Metric semantics to compute (default: both).",
    )
    parser.add_argument(
        "--dataset",
        choices=("auto", "cholec", "prostatd"),
        default="auto",
        help="Dataset used to select the canonical raw segment file (default: auto).",
    )
    parser.add_argument(
        "--canonical-groups",
        type=Path,
        default=None,
        help="Override the canonical raw segment JSON used to reconstruct t-1 states.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=None,
        help="Output JSON path (default: beside --results with _all_metrics suffix).",
    )
    return parser.parse_args()


def read_jsonl(path: Path) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
    rows: list[dict[str, Any]] = []
    latest: dict[str, dict[str, Any]] = {}
    for line_number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        if not line.strip():
            continue
        row = json.loads(line)
        sample_id = row.get("sample_id")
        if not isinstance(sample_id, str):
            raise ValueError(f"Missing string sample_id at {path}:{line_number}")
        rows.append(row)
        latest[sample_id] = row
    if not rows:
        raise ValueError(f"No result rows found in {path}")
    return rows, latest


def infer_dataset(rows: Iterable[dict[str, Any]]) -> str:
    paths: list[str] = []
    for row in rows:
        context = row.get("input_context") or {}
        paths.extend(str(path) for path in context.get("frame_paths", []) if path)
        paths.extend(str(path) for path in row.get("input_frame_paths_used", []) if path)
    joined = "\n".join(paths).lower()
    if "cholect50" in joined:
        return "cholec"
    if "prostatd" in joined:
        return "prostatd"
    first_video = str(next(iter(rows), {}).get("video", ""))
    if first_video.startswith("VID"):
        return "cholec"
    raise ValueError(
        "Could not infer dataset from result rows. Pass --dataset or --canonical-groups explicitly."
    )


def resolve_canonical_path(args: argparse.Namespace, rows: list[dict[str, Any]]) -> tuple[str, Path]:
    dataset = infer_dataset(rows) if args.dataset == "auto" else args.dataset
    if args.canonical_groups is not None:
        return dataset, args.canonical_groups
    return dataset, DEFAULT_CHOLECT_CANONICAL if dataset == "cholec" else DEFAULT_PROSTATD_CANONICAL


def build_state_lookup(canonical_path: Path) -> dict[str, tuple[list[int], list[dict[str, Any]]]]:
    data = json.loads(canonical_path.read_text(encoding="utf-8"))
    groups = data.get("groups")
    if not isinstance(groups, list):
        raise ValueError(f"Expected a canonical JSON object with a 'groups' list: {canonical_path}")
    by_video: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for group in groups:
        by_video[str(group["video"])].append(group)
    lookup: dict[str, tuple[list[int], list[dict[str, Any]]]] = {}
    for video, groups_for_video in by_video.items():
        groups_for_video.sort(key=lambda group: int(group["start_frame"]))
        lookup[video] = (
            [int(group["start_frame"]) for group in groups_for_video],
            groups_for_video,
        )
    return lookup


def state_at_frame(
    lookup: dict[str, tuple[list[int], list[dict[str, Any]]]], video: str, frame_index: int
) -> list[str] | None:
    if video not in lookup:
        return None
    starts, groups = lookup[video]
    group_index = bisect.bisect_right(starts, frame_index) - 1
    if group_index < 0 or frame_index > int(groups[group_index]["end_frame"]):
        return None
    return [str(value) for value in groups[group_index].get("triplets", [])]


def is_non_null_triplet(triplet: str) -> bool:
    parts = [part.strip() for part in triplet.split(",")]
    return len(parts) == 3 and all(part not in INVALID_COMPONENTS for part in parts)


def input_last_frame_index(row: dict[str, Any]) -> int | None:
    for source in (row, row.get("input_context") or {}):
        indices = source.get("input_frame_indices_used") or source.get("frame_indices")
        if isinstance(indices, list) and indices:
            return int(indices[-1])
    target = row.get("target_segment") or {}
    if target.get("start_frame") is not None:
        return int(target["start_frame"]) - 1
    return None


def target_triplets(row: dict[str, Any]) -> list[str]:
    values = row.get("target_triplets")
    if isinstance(values, list):
        return [str(value) for value in values]
    target = row.get("target_segment") or {}
    values = target.get("triplets")
    if not isinstance(values, list):
        raise ValueError(f"Missing target triplets for sample {row.get('sample_id')}")
    return [str(value) for value in values]


def predicted_triplets(row: dict[str, Any]) -> list[str]:
    values = row.get("pred_triplets", [])
    return [str(value) for value in values] if isinstance(values, list) else []


def bag(values: Iterable[str], mode: str) -> Counter[str]:
    materialized = list(values)
    return Counter(set(materialized)) if mode == "deduplicate" else Counter(materialized)


def component_bag(triplets: Iterable[str], component_index: int, mode: str) -> Counter[str]:
    values: list[str] = []
    for triplet in triplets:
        parts = triplet.split(",")
        if len(parts) == 3:
            values.append(parts[component_index])
    return bag(values, mode)


def counts_for(predicted: Counter[str], ground_truth: Counter[str]) -> tuple[int, int, int]:
    true_positive = sum((predicted & ground_truth).values())
    false_positive = sum((predicted - ground_truth).values())
    false_negative = sum((ground_truth - predicted).values())
    return true_positive, false_positive, false_negative


def f1_from_counts(true_positive: int, false_positive: int, false_negative: int) -> dict[str, float | int]:
    precision = true_positive / (true_positive + false_positive) if true_positive + false_positive else 0.0
    recall = true_positive / (true_positive + false_negative) if true_positive + false_negative else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {
        "tp": true_positive,
        "fp": false_positive,
        "fn": false_negative,
        "precision": precision,
        "recall": recall,
        "f1": f1,
    }


def update_counts(total: list[int], predicted: Counter[str], ground_truth: Counter[str]) -> tuple[int, int, int]:
    counts = counts_for(predicted, ground_truth)
    for index, value in enumerate(counts):
        total[index] += value
    return counts


def signed_changes(current: Counter[str], next_state: Counter[str]) -> Counter[str]:
    additions = next_state - current
    removals = current - next_state
    signed = Counter({f"add:{triplet}": count for triplet, count in additions.items()})
    signed.update({f"remove:{triplet}": count for triplet, count in removals.items()})
    return signed


def evaluate(rows: list[dict[str, Any]], lookup: dict[str, tuple[list[int], list[dict[str, Any]]]], mode: str) -> dict[str, Any]:
    triplet_counts = [0, 0, 0]
    component_counts = {name: [0, 0, 0] for name in ("instrument", "verb", "target")}
    persistence_counts = [0, 0, 0]
    change_counts = [0, 0, 0]
    macro_f1s: list[float] = []
    exact = any_hit = valid = 0
    transition_evaluable = 0
    skipped_missing_state = skipped_null_state = 0

    for row in rows:
        gt_raw = target_triplets(row)
        pred_raw = predicted_triplets(row)
        gt = bag(gt_raw, mode)
        pred = bag(pred_raw, mode)
        if pred_raw:
            valid += 1
        exact += pred == gt
        true_positive, _, _ = update_counts(triplet_counts, pred, gt)
        any_hit += true_positive > 0
        macro_f1s.append(f1_from_counts(*counts_for(pred, gt))["f1"])

        for name, index in (("instrument", 0), ("verb", 1), ("target", 2)):
            update_counts(component_counts[name], component_bag(pred.elements(), index, mode), component_bag(gt.elements(), index, mode))

        frame_index = input_last_frame_index(row)
        previous_state_raw = (
            state_at_frame(lookup, str(row.get("video", "")), frame_index)
            if frame_index is not None
            else None
        )
        if previous_state_raw is None:
            skipped_missing_state += 1
            continue
        if not all(is_non_null_triplet(triplet) for triplet in previous_state_raw):
            skipped_null_state += 1
            continue

        transition_evaluable += 1
        previous_state = bag(previous_state_raw, mode)
        gt_keep = previous_state & gt
        pred_keep = previous_state & pred
        update_counts(persistence_counts, pred_keep, gt_keep)
        update_counts(change_counts, signed_changes(previous_state, pred), signed_changes(previous_state, gt))

    metrics: dict[str, Any] = {
        "samples": len(rows),
        "valid_predictions": valid,
        "invalid_predictions": len(rows) - valid,
        "exact_acc": exact / len(rows) if rows else 0.0,
        "any_hit": any_hit / len(rows) if rows else 0.0,
        "macro_f1": sum(macro_f1s) / len(rows) if rows else 0.0,
        "micro_f1": f1_from_counts(*triplet_counts),
        "component_f1": {
            name: f1_from_counts(*counts) for name, counts in component_counts.items()
        },
        "persistence_f1": f1_from_counts(*persistence_counts),
        "change_f1": f1_from_counts(*change_counts),
        "transition_evaluation": {
            "evaluable_samples": transition_evaluable,
            "skipped_missing_t_minus_1_state": skipped_missing_state,
            "skipped_null_t_minus_1_state": skipped_null_state,
        },
    }
    return metrics


def semantics_description(mode: str) -> str:
    if mode == "deduplicate":
        return (
            "Each per-sample triplet collection is converted to a set. Component collections are "
            "also sets, matching the prior set-based evaluator."
        )
    return (
        "Each per-sample triplet collection is treated as a multiset. Identical triplet rows and "
        "their component occurrences contribute according to their multiplicity."
    )


def main() -> None:
    args = parse_args()
    input_rows, latest_by_sample_id = read_jsonl(args.results)
    rows = list(latest_by_sample_id.values())
    dataset, canonical_path = resolve_canonical_path(args, rows)
    lookup = build_state_lookup(canonical_path)
    modes = ("deduplicate", "duplicate") if args.duplicate_mode == "both" else (args.duplicate_mode,)

    report = {
        "results_file": str(args.results),
        "dataset": dataset,
        "canonical_groups": str(canonical_path),
        "resume_handling": {
            "input_jsonl_rows": len(input_rows),
            "unique_sample_ids_evaluated": len(rows),
            "superseded_rows_ignored": len(input_rows) - len(rows),
            "policy": "The final occurrence of each sample_id in the JSONL is evaluated.",
        },
        "metrics": {
            mode: {"semantics": semantics_description(mode), **evaluate(rows, lookup, mode)}
            for mode in modes
        },
    }

    output = args.output or args.results.with_name(args.results.stem + "_all_metrics.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Dataset: {dataset}")
    print(f"Unique samples evaluated: {len(rows)} (from {len(input_rows)} JSONL rows)")
    for mode in modes:
        metrics = report["metrics"][mode]
        print(
            f"{mode}: ExactAcc={metrics['exact_acc']:.4f}; AnyHit={metrics['any_hit']:.4f}; "
            f"MacroF1={metrics['macro_f1']:.4f}; MicroF1={metrics['micro_f1']['f1']:.4f}; "
            f"PersistenceF1={metrics['persistence_f1']['f1']:.4f}; "
            f"ChangeF1={metrics['change_f1']['f1']:.4f}"
        )
    print(f"Wrote: {output}")


if __name__ == "__main__":
    main()
