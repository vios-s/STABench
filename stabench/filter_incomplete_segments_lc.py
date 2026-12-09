from __future__ import annotations

import argparse
import json
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any


INVALID_COMPONENTS = {"", "-1", "null_instrument", "null_verb", "null_target"}


def triplet_is_non_null(triplet: str) -> bool:
    parts = [part.strip() for part in triplet.split(",")]
    return len(parts) == 3 and all(part not in INVALID_COMPONENTS for part in parts)


def segment_is_non_null(segment: dict[str, Any]) -> bool:
    return all(triplet_is_non_null(str(triplet)) for triplet in segment["triplets"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--input",
        type=Path,
        default=Path("results/segments_lc.json"),
        help="Segment file of build_segments_lc.py.",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("results/segments_lc_complete.json"),
        help="Filtered derivative to write.",
    )
    args = parser.parse_args()

    with args.input.open("r", encoding="utf-8") as handle:
        source = json.load(handle)

    groups = source["groups"]
    retained = [group for group in groups if segment_is_non_null(group)]
    excluded_states = Counter(
        "-1" if "-1" in group["triplets"] else "null_component"
        for group in groups
        if not segment_is_non_null(group)
    )

    output = {
        "summary": {
            "created_at": datetime.now().isoformat(timespec="seconds"),
            "source_file": str(args.input),
            "source_total_groups": len(groups),
            "total_groups": len(retained),
            "removed_groups": len(groups) - len(retained),
            "filter": (
                "Retain only segments for which every triplet has exactly three "
                "components and none is -1, null_instrument, null_verb, or null_target."
            ),
            "excluded_group_counts": dict(sorted(excluded_states.items())),
            "canonical_source_unchanged": True,
        },
        "groups": retained,
    }

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8") as handle:
        json.dump(output, handle, indent=2)
        handle.write("\n")

    print(f"Wrote {len(retained):,} retained segments to {args.output}")
    print(f"Removed {len(groups) - len(retained):,} segments: {dict(excluded_states)}")


if __name__ == "__main__":
    main()
