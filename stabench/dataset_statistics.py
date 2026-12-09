from __future__ import annotations

import csv
import json
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from evaluate_stabench_results import is_non_null_triplet

FILES = {
    "lc": {"bench": Path("data/stabench_lc.json"), "segments": Path("data/segments_lc.json")},
    "rarp": {"bench": Path("data/stabench_rarp.json"), "segments": Path("data/segments_rarp.json")},
}
OUT = Path("results")


def incomplete(group: dict) -> bool:
    triplets = group.get("triplets") or []
    return not triplets or not all(is_non_null_triplet(t) for t in triplets)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    card_rows, freq_rows = [], []
    for tag, f in FILES.items():
        samples = json.loads(f["bench"].read_text(encoding="utf-8"))["samples"]
        groups = json.loads(f["segments"].read_text(encoding="utf-8"))["groups"]
        per_video = Counter(s["video"] for s in samples)
        n_incomplete = sum(incomplete(g) for g in groups)
        print(f"{tag}: {len(samples)} examples from {len(per_video)} videos "
              f"({min(per_video.values())} to {max(per_video.values())} per video); "
              f"{n_incomplete} of {len(groups)} segments contain an incomplete action triplet")

        card = Counter(len(s["target_segment"]["triplets"]) for s in samples)
        for k in sorted(card):
            card_rows.append({"dataset": tag, "triplets_per_target": k, "examples": card[k],
                              "share_percent": 100 * card[k] / len(samples)})

        counts = Counter(t for s in samples for t in s["target_segment"]["triplets"])
        containing = Counter(t for s in samples for t in set(s["target_segment"]["triplets"]))
        total = sum(counts.values())
        for rank, (t, n) in enumerate(sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])), start=1):
            freq_rows.append({"dataset": tag, "rank": rank, "triplet": t, "count": n, "share_percent": 100 * n / total,
                              "examples_containing": containing[t]})
        print(f"  {len(counts)} distinct action triplets, {total} in the target segments (repeats counted)")

    for name, rows in (("dataset_target_cardinality.csv", card_rows), ("dataset_triplet_frequency.csv", freq_rows)):
        with (OUT / name).open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(rows[0]))
            w.writeheader()
            w.writerows(rows)
        print(f"wrote {OUT / name}")


if __name__ == "__main__":
    main()
