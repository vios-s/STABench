from __future__ import annotations

import argparse
import copy
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import run_triplet_sap_inference as R
from run_triplet_sap_vllm_inference import default_prompt_paths

RESULTS = Path("results")
HISTORY_FRAMES = 8
PREVIOUS_SEGMENTS = 4

DATASETS = {
    "lc": {"bench": Path("data/stabench_lc.json")},
    "rarp": {"bench": Path("data/stabench_rarp.json")},
}

FOLDS = {
    "lc": {
        1: ["VID79", "VID02", "VID51", "VID06", "VID25", "VID14", "VID66", "VID23", "VID50", "VID111"],
        2: ["VID80", "VID32", "VID05", "VID15", "VID40", "VID47", "VID26", "VID48", "VID70", "VID96"],
        3: ["VID31", "VID57", "VID36", "VID18", "VID52", "VID68", "VID10", "VID08", "VID73", "VID103"],
        4: ["VID42", "VID29", "VID60", "VID27", "VID65", "VID75", "VID22", "VID49", "VID12", "VID110"],
        5: ["VID78", "VID43", "VID62", "VID35", "VID74", "VID01", "VID56", "VID04", "VID13", "VID92"],
    },
    "rarp": {
        1: ["esadv1", "psiv1", "psiv4", "pwhv8"],
        2: ["esadv2", "psiv7", "pwhv4", "pwhv9"],
        3: ["esadv3", "psiv14", "pwhv1", "psiv2"],
        4: ["esadv4", "psiv15", "pwhv2", "pwhv7"],
        5: ["psiv3", "psiv21", "pwhv3", "pwhv5", "pwhv6"],
    },
}


def target_text(triplets: list[str]) -> str:
    objs = []
    for t in triplets:
        i, v, g = [p.strip() for p in t.split(",")]
        objs.append({"instrument": i, "verb": v, "target": g})
    return json.dumps({"triplets": objs}, indent=2, ensure_ascii=False)


def paths(k: int) -> tuple[dict, Path]:
    out = {}
    for tag, cfg in DATASETS.items():
        bench = cfg["bench"]
        out[tag] = {"test": RESULTS / f"{bench.stem}_fold{k}test.json",
                    "train": RESULTS / f"stabench_{tag}_fold{k}train.jsonl"}
    return out, RESULTS / f"stabench_fold{k}_split_summary.json"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fold", type=int, choices=(1, 2, 3, 4, 5), required=True)
    k = ap.parse_args().fold

    outputs, summary_path = paths(k)
    existing = [p for o in outputs.values() for p in o.values() if p.exists()] + ([summary_path] if summary_path.exists() else [])
    if existing:
        raise SystemExit(f"Refusing to overwrite: {existing}")
    RESULTS.mkdir(parents=True, exist_ok=True)

    summary: dict = {"fold": k, "fold_videos": {t: FOLDS[t][k] for t in FOLDS}, "history_frames": HISTORY_FRAMES,
                     "previous_segments": PREVIOUS_SEGMENTS, "datasets": {}}
    for tag, cfg in DATASETS.items():
        data = R.load_json(cfg["bench"])
        videos = {s["video"] for s in data["samples"]}
        all_fold_videos = [v for f in FOLDS[tag].values() for v in f]
        if len(all_fold_videos) != len(set(all_fold_videos)) or set(all_fold_videos) != videos:
            raise SystemExit(f"{tag}: folds 1-5 do not partition the benchmark videos "
                             f"(missing {sorted(videos - set(all_fold_videos))}, extra {sorted(set(all_fold_videos) - videos)})")

        ns = argparse.Namespace(max_predicted_triplets=None, include_phase_context=None)
        config = R.apply_benchmark_defaults(ns, data)
        default_system, default_user = default_prompt_paths("frames")
        system_file = R.configured_prompt_path(config, "frames", "system") or default_system
        user_file = R.configured_prompt_path(config, "frames", "user") or default_user
        system_template, user_template = R.read_text(system_file), R.read_text(user_file)

        fold = set(FOLDS[tag][k])
        test_samples, train_records = [], []
        for s in data["samples"]:
            system_prompt, user_prompt, _, frame_paths = R.build_prompts(
                s, system_template, user_template, HISTORY_FRAMES, PREVIOUS_SEGMENTS,
                ns.max_predicted_triplets, ns.include_phase_context,
            )
            if s["video"] in fold:
                test_samples.append(s)
            else:
                triplets = list(s["target_segment"]["triplets"])
                train_records.append({
                    "dataset": tag, "sample_id": s["sample_id"], "video": s["video"],
                    "system_prompt": system_prompt, "user_prompt": user_prompt,
                    "frame_paths": list(frame_paths), "target_triplets": triplets,
                    "target_text": target_text(triplets),
                })

        train_videos = sorted({r["video"] for r in train_records})
        test_videos = sorted({s["video"] for s in test_samples})
        assert set(test_videos) == fold, (tag, sorted(fold - set(test_videos)))
        assert not set(train_videos) & set(test_videos), "video overlap between train and test"
        assert len(train_records) + len(test_samples) == len(data["samples"])

        test_data = copy.deepcopy({key: v for key, v in data.items() if key != "samples"})
        test_data[f"fold{k}_split"] = {
            "note": f"Held-out fold-{k} test subset. Samples are copied unchanged from the source benchmark file.",
            "source_benchmark": str(cfg["bench"]), "test_videos": test_videos, "sample_count": len(test_samples),
        }
        test_data["samples"] = test_samples
        outputs[tag]["test"].write_text(json.dumps(test_data, ensure_ascii=False, indent=2), encoding="utf-8")
        with outputs[tag]["train"].open("w", encoding="utf-8") as fh:
            for r in train_records:
                fh.write(json.dumps(r, ensure_ascii=False) + "\n")
        summary["datasets"][tag] = {
            "benchmark": str(cfg["bench"]), "system_prompt_file": str(system_file), "user_prompt_file": str(user_file),
            "n_total": len(data["samples"]), "n_test": len(test_samples), "n_train": len(train_records),
            "test_videos": test_videos, "train_videos": train_videos,
            "test_file": str(outputs[tag]["test"]), "train_file": str(outputs[tag]["train"]),
        }
        print(f"fold {k} {tag}: test {len(test_samples)} ({len(test_videos)} videos), "
              f"train {len(train_records)} ({len(train_videos)} videos)")
    summary_path.write_text(json.dumps(summary, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
