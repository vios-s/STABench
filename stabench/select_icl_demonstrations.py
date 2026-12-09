from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import random
import statistics as st
import sys
from collections import Counter
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))

from make_fold_split import DATASETS, FOLDS

RESULTS = Path("results")
BENCH = {tag: cfg["bench"] for tag, cfg in DATASETS.items()}
ALPHA = {"history": 1.0, "frames": 0.0, "mix": 0.5}
K = 3
FEATS = RESULTS / "qwen35_frame_features.npy"
FEAT_IDS = RESULTS / "qwen35_frame_features_ids.json"


def random_demos(test_ids: list[str], train: list[dict]) -> dict[str, list[str]]:
    out = {}
    for sid in test_ids:
        rng = random.Random(f"ex7-random-v1|{sid}")
        order = list(range(len(train)))
        rng.shuffle(order)
        picked, videos = [], set()
        for i in order:
            if train[i]["video"] in videos:
                continue
            picked.append(train[i]["sample_id"])
            videos.add(train[i]["video"])
            if len(picked) == K:
                break
        out[sid] = picked
    return out


def stripped_inputs(samples: list[dict], tag: str) -> dict[str, dict]:
    out = {}
    for s in samples:
        inp = s["input"]
        assert "gt_frame_labels" not in inp, "frame labels must not be loaded"
        phase = None
        if tag == "lc":
            v = inp.get("last_input_frame_phase")
            assert v, f"{s['sample_id']}: missing t-1 phase"
            phase = tuple(v) if isinstance(v, list) else (v,)
        segs = [list(seg["triplets"]) for seg in reversed(inp["previous_segments"])]
        out[s["sample_id"]] = {"video": s["video"], "segments": segs, "phase": phase}
    return out


def hist_vec(segs: list[list[str]]) -> tuple[Counter, float]:
    v = Counter()
    for p, seg in enumerate(segs):
        for t in seg:
            v[(p, t)] += 1
    return v, math.sqrt(sum(x * x for x in v.values()))


def zscore(x: np.ndarray) -> np.ndarray:
    sd = x.std()
    return np.zeros_like(x) if sd < 1e-12 else (x - x.mean()) / sd


def select(strategy: str, tag: str, test_in: dict, train_in: dict, feats: dict | None):
    a = ALPHA[strategy]
    train_ids = sorted(train_in)
    hv = {i: hist_vec(train_in[i]["segments"]) for i in train_ids}
    if feats is not None:
        mu = np.mean([feats[i] for i in train_ids], axis=0)
        def unit(x):
            c = x - mu
            return c / max(np.linalg.norm(c), 1e-12)
        tu = {i: unit(feats[i]) for i in train_ids}
    demos, scores, report = {}, {}, {"pool": [], "sd_H": [], "sd_V": [], "corr_HV": [], "chosen_H": [], "chosen_V": []}
    for sid in sorted(test_in):
        t = test_in[sid]
        pool = [i for i in train_ids if tag == "rarp" or train_in[i]["phase"] == t["phase"]]
        if len({train_in[i]["video"] for i in pool}) < K:
            pool = train_ids
        tv, tn = hist_vec(t["segments"])
        H = np.array([sum(tv[k] * hv[i][0][k] for k in tv if k in hv[i][0]) / (tn * hv[i][1]) for i in pool])
        V = np.zeros(len(pool))
        if feats is not None:
            q = unit(feats[sid])
            V = np.array([float(tu[i] @ q) for i in pool])
        S = a * zscore(H) + (1 - a) * (zscore(V) if feats is not None else 0.0)
        rng = random.Random(f"ex7-{strategy}-v1|{sid}")
        tie = [rng.random() for _ in pool]
        second = H if strategy == "mix" else np.zeros(len(pool))
        order = sorted(range(len(pool)), key=lambda j: (-S[j], -second[j], tie[j]))
        picked, vids = [], set()
        for j in order:
            v = train_in[pool[j]]["video"]
            if v in vids:
                continue
            picked.append(j)
            vids.add(v)
            if len(picked) == K:
                break
        demos[sid] = [pool[j] for j in reversed(picked)]
        scores[sid] = [{"id": pool[j], "H": round(float(H[j]), 4), "V": round(float(V[j]), 4),
                        "S": round(float(S[j]), 4)} for j in picked]
        report["pool"].append(len(pool))
        report["sd_H"].append(float(H.std()))
        if feats is not None:
            report["sd_V"].append(float(V.std()))
            if H.std() > 0 and V.std() > 0:
                report["corr_HV"].append(float(np.corrcoef(H, V)[0, 1]))
        report["chosen_H"] += [float(H[j]) for j in picked]
        report["chosen_V"] += [float(V[j]) for j in picked]
    summ = {k: (round(st.median(v), 4) if v else None) for k, v in report.items()}
    return demos, scores, summ


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--fold", type=int, choices=(1, 2, 3, 4, 5), required=True)
    ap.add_argument("--strategy", choices=("random", *sorted(ALPHA)), required=True)
    args = ap.parse_args()
    k, strategy = args.fold, args.strategy
    feats_all = None
    if strategy in ("frames", "mix"):
        F = np.load(FEATS)
        feats_all = {i: F[n] for n, i in enumerate(json.loads(FEAT_IDS.read_text())["ids"])}
    for tag in ("lc", "rarp"):
        out_path = RESULTS / f"icl_demos_{strategy}_fold{k}_{tag}.json"
        if out_path.exists():
            raise SystemExit(f"Refusing to overwrite {out_path}")
        fold = set(FOLDS[tag][k])
        bench = BENCH[tag]
        test_file = RESULTS / f"{bench.stem}_fold{k}test.json"
        train_file = RESULTS / f"stabench_{tag}_fold{k}train.jsonl"
        train_list = [json.loads(l) for l in train_file.read_text(encoding="utf-8").splitlines() if l.strip()]
        train_recs = {r["sample_id"]: r for r in train_list}
        test = json.loads(test_file.read_text(encoding="utf-8"))["samples"]
        test_ids = [s["sample_id"] for s in test]
        assert {s["video"] for s in test} == fold
        assert not {r["video"] for r in train_list} & fold, "training pool contains a test video"
        payload: dict = {"config": {"strategy": strategy, "k": K, "fold": k, "test_file": str(test_file),
                                    "test_examples": len(test_ids), "pool": str(train_file),
                                    "pool_sha256": hashlib.sha256(train_file.read_bytes()).hexdigest(),
                                    "pool_examples": len(train_list),
                                    "pool_videos": len({r['video'] for r in train_list})}}
        if strategy == "random":
            demos = random_demos(test_ids, train_list)
            assert demos == random_demos(test_ids, train_list), "selection is not reproducible"
            payload["config"].update(seed_rule="random.Random('ex7-random-v1|' + test sample_id)",
                                     rule="3 demonstrations from 3 different training videos; prompt order = draw order")
        else:
            samples = json.loads(bench.read_text(encoding="utf-8"))["samples"]
            test_s = [s for s in samples if s["video"] in fold]
            train_s = [s for s in samples if s["video"] not in fold]
            assert set(train_recs) == {s["sample_id"] for s in train_s}, "training pool differs from the training file"
            test_in, train_in = stripped_inputs(test_s, tag), stripped_inputs(train_s, tag)
            feats = None if feats_all is None else {i: feats_all[i] for i in list(test_in) + list(train_in)}
            demos, scores, summ = select(strategy, tag, test_in, train_in, feats)
            blind = copy.deepcopy(test_s)
            rng = random.Random(1)
            pool_trip = sorted({t for s in train_s for t in s["target_segment"]["triplets"]})
            for s in blind:
                s["target_segment"] = {"triplets": rng.sample(pool_trip, 2), "phase": "LEAKTEST"}
                s["input"]["phase_context"] = "LEAKTEST"
            assert select(strategy, tag, stripped_inputs(blind, tag), train_in, feats)[0] == demos, \
                "selection changed when test answers were scrambled"
            assert select(strategy, tag, test_in, train_in, feats)[0] == demos, "selection is not reproducible"
            payload["config"].update(
                alpha_history=ALPHA[strategy],
                ties=f"random with seed 'ex7-{strategy}-v1|<test id>' (mix: higher H first)",
                order="demos listed in prompt order: 3rd, 2nd, best (best last)",
                features_sha256=hashlib.sha256(FEATS.read_bytes()).hexdigest() if feats is not None else None)
            payload["report"] = summ
            payload["scores_best_first"] = scores
        assert set(demos) == set(test_ids)
        test_frames = {p for s in test for p in s["input"]["frame_paths"]}
        for sid, ids in demos.items():
            assert len(ids) == K and len({train_recs[i]["video"] for i in ids}) == K
            assert all(train_recs[i]["video"] not in fold for i in ids)
            assert not any(set(train_recs[i]["frame_paths"]) & test_frames for i in ids)
        payload["leakage_checks"] = {"demos_from_training_videos_only": True, "three_distinct_videos": True,
                                     "no_shared_frame_files_with_test": True, "reproducible": True,
                                     "answer_blind_selection_identical": strategy != "random" or "not applicable"}
        payload["demos"] = demos
        out_path.write_text(json.dumps(payload, indent=1), encoding="utf-8")
        print(f"fold {k} {tag} {strategy}: {len(demos)} test examples, "
              f"{len({i for v in demos.values() for i in v})} distinct demonstrations -> {out_path.name}")


if __name__ == "__main__":
    main()
