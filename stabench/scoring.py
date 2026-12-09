from __future__ import annotations

import csv
import json
import random
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import evaluate_stabench_results as E
import run_triplet_sap_inference as R

SCORING_MODE = "duplicate"
_DEFAULT_VOCAB = (list(R.INSTRUMENT_LABELS), list(R.VERB_LABELS), list(R.TARGET_LABELS))

DATASETS = {
    "lc": {"bench": Path("data/stabench_lc_frame_labels.json"), "segments": Path("data/segments_lc.json"),
           "max_k": 3, "use_phase": True},
    "rarp": {"bench": Path("data/stabench_rarp_frame_labels.json"), "segments": Path("data/segments_rarp.json"),
             "max_k": 5, "use_phase": False},
}
RISK_TIERS_FILE = Path("data/risk_tiers_lc.csv")
N_BOOT = 2000
SEED = 20261109
METRICS = ("ExactAcc", "AnyHit", "MicroF1", "InstrumentF1", "VerbF1", "TargetF1")
PAIRED_METRICS = ("ExactAcc", "AnyHit", "MicroF1")
TIERS = ("A", "B", "C", "unrated")


def set_vocabulary(data: dict[str, Any]) -> None:
    for dest, default in zip((R.INSTRUMENT_LABELS, R.VERB_LABELS, R.TARGET_LABELS), _DEFAULT_VOCAB):
        dest[:] = list(default)
    R.configure_label_vocabulary(data)


def _items_to_labels(raw: list[Any], max_k: int) -> tuple[list[str], int]:
    labels, invalid = [], 0
    for item in raw[:max_k]:
        normalized = R.normalize_triplet_obj(item)
        if normalized is None:
            invalid += 1
            continue
        labels.append(R.triplet_to_str(normalized))
    return labels, invalid


def parse_answer(text: str, max_k: int) -> tuple[list[str], str, int]:
    if "</think>" in text:
        text = text.rsplit("</think>", 1)[1]
    parsed = R.parse_json_object(text)
    if parsed is None:
        return [], "no_valid_json_object", 0
    raw = parsed.get("triplets")
    if raw is None:
        raw = parsed.get("predicted_triplets") or parsed.get("prediction")
    if isinstance(raw, dict):
        raw = [raw]
    if not isinstance(raw, list):
        return [], "missing_triplets_list", 0
    labels, invalid = _items_to_labels(raw, max_k)
    return labels, ("ok" if labels else "no_valid_triplets_after_normalization"), invalid


def load_rows(files: list[str | Path]) -> dict[str, dict[str, Any]]:
    latest: dict[str, dict[str, Any]] = {}
    for f in files:
        for line in open(f, encoding="utf-8"):
            if line.strip():
                row = json.loads(line)
                latest[row["sample_id"]] = row
    return latest


class Dataset:
    def __init__(self, tag: str):
        cfg = DATASETS[tag]
        self.tag = tag
        self.cfg = cfg
        data = json.loads(cfg["bench"].read_text(encoding="utf-8"))
        self.data = data
        self.samples = data["samples"]
        self.by_id = {s["sample_id"]: s for s in self.samples}
        set_vocabulary(data)
        self.vocab = (list(R.INSTRUMENT_LABELS), list(R.VERB_LABELS), list(R.TARGET_LABELS))

    def newest(self, sid: str) -> list[str]:
        return list(self.by_id[sid]["input"]["previous_segments"][-1]["triplets"])


STAT_KEYS = (["n", "exact", "anyhit", "tp", "fp", "fn"]
             + [f"{c}_{k}" for c in ("instrument", "verb", "target") for k in ("tp", "fp", "fn")])
IDX = {k: i for i, k in enumerate(STAT_KEYS)}


def sample_stats(pred_raw: list[str], gt_raw: list[str]) -> np.ndarray:
    v = np.zeros(len(STAT_KEYS))
    pred, gt = E.bag(pred_raw, SCORING_MODE), E.bag(gt_raw, SCORING_MODE)
    tp, fp, fn = E.counts_for(pred, gt)
    v[IDX["n"]] = 1
    v[IDX["exact"]] = float(pred == gt)
    v[IDX["anyhit"]] = float(tp > 0)
    v[IDX["tp"]], v[IDX["fp"]], v[IDX["fn"]] = tp, fp, fn
    for name, i in (("instrument", 0), ("verb", 1), ("target", 2)):
        a, b, c = E.counts_for(E.component_bag(pred.elements(), i, SCORING_MODE), E.component_bag(gt.elements(), i, SCORING_MODE))
        v[IDX[f"{name}_tp"]], v[IDX[f"{name}_fp"]], v[IDX[f"{name}_fn"]] = a, b, c
    return v


def f1(tp, fp, fn):
    tp, fp, fn = np.asarray(tp, float), np.asarray(fp, float), np.asarray(fn, float)
    denom = 2 * tp + fp + fn
    return np.where(denom > 0, 2 * tp / np.where(denom > 0, denom, 1), 0.0)


def metrics_from_sums(S: np.ndarray) -> dict[str, np.ndarray]:
    g = lambda k: S[..., IDX[k]]
    n = np.where(g("n") > 0, g("n"), 1)
    return {
        "ExactAcc": g("exact") / n,
        "AnyHit": g("anyhit") / n,
        "MicroF1": f1(g("tp"), g("fp"), g("fn")),
        "InstrumentF1": f1(g("instrument_tp"), g("instrument_fp"), g("instrument_fn")),
        "VerbF1": f1(g("verb_tp"), g("verb_fp"), g("verb_fn")),
        "TargetF1": f1(g("target_tp"), g("target_fp"), g("target_fn")),
    }


class Bootstrap:
    def __init__(self, videos: list[str]):
        self.videos = sorted(set(videos))
        rng = np.random.default_rng(SEED + len(self.videos))
        self.W = rng.multinomial(len(self.videos), [1 / len(self.videos)] * len(self.videos), size=N_BOOT)

    def video_sums(self, ids: list[str], stats: dict[str, np.ndarray], video_of: dict[str, str]) -> np.ndarray:
        pos = {v: i for i, v in enumerate(self.videos)}
        width = len(next(iter(stats.values())))
        M = np.zeros((len(self.videos), width))
        for sid in ids:
            M[pos[video_of[sid]]] += stats[sid]
        return M


def ci(values: np.ndarray) -> tuple[float, float]:
    lo, hi = np.percentile(values, [2.5, 97.5])
    return float(lo), float(hi)


def p_two_sided(diff: np.ndarray) -> float:
    p = 2 * min(np.mean(diff <= 0), np.mean(diff >= 0))
    return float(max(min(p, 1.0), 1 / N_BOOT))


def p_report(p: float) -> str:
    return "<0.001" if p <= 0.001 else f"{p:.3f}"


def copylast_preds(ds: Dataset) -> dict[str, list[str]]:
    return {sid: ds.newest(sid) for sid in ds.by_id}


def random_preds(ds: Dataset, seed: int) -> tuple[dict[str, list[str]], int]:
    segs = json.loads(Path(ds.cfg["segments"]).read_text(encoding="utf-8"))
    pool = sorted({t for g in segs["groups"] for t in g.get("triplets", []) if E.is_non_null_triplet(t)})
    rng = random.Random(seed)
    out = {}
    for s in ds.samples:
        k = rng.randint(1, ds.cfg["max_k"])
        out[s["sample_id"]] = rng.sample(pool, k)
    return out, len(pool)


def _hf_keys(s: dict[str, Any], use_phase: bool, k_max: int) -> list[tuple]:
    segs = [tuple(sorted(seg["triplets"])) for seg in s["input"]["previous_segments"]]
    phase = (("phase", str(s["input"].get("last_input_frame_phase"))),) if use_phase else ()
    out = []
    if use_phase:
        out += [phase + tuple(segs[-k:]) for k in range(min(k_max, len(segs)), 0, -1)]
    out += [tuple(segs[-k:]) for k in range(min(k_max, len(segs)), 0, -1)]
    return out


def history_frequency_preds(ds: Dataset, k_max: int = 1) -> dict[str, list[str]]:
    use_phase = ds.cfg["use_phase"]
    total: dict[Any, Counter] = defaultdict(Counter)
    per_video: dict[str, dict[Any, Counter]] = defaultdict(lambda: defaultdict(Counter))
    for s in ds.samples:
        tgt = tuple(sorted(s["target_segment"]["triplets"]))
        for key in _hf_keys(s, use_phase, k_max):
            total[key][tgt] += 1
            per_video[s["video"]][key][tgt] += 1
    preds = {}
    for s in ds.samples:
        own = per_video[s["video"]]
        for key in _hf_keys(s, use_phase, k_max):
            counts = +(total[key] - own.get(key, Counter()))
            if sum(counts.values()) >= 1:
                preds[s["sample_id"]] = list(sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[0][0])
                break
        else:
            preds[s["sample_id"]] = ds.newest(s["sample_id"])
    return preds


def history_frequency_fold_preds(ds: Dataset, train_ids: set[str], k_max: int = 1) -> dict[str, list[str]]:
    use_phase = ds.cfg["use_phase"]
    total = defaultdict(Counter)
    for s in ds.samples:
        if s["sample_id"] in train_ids:
            tgt = tuple(sorted(s["target_segment"]["triplets"]))
            for key in _hf_keys(s, use_phase, k_max):
                total[key][tgt] += 1
    preds = {}
    for s in ds.samples:
        if s["sample_id"] in train_ids:
            continue
        for key in _hf_keys(s, use_phase, k_max):
            if total.get(key):
                preds[s["sample_id"]] = list(sorted(total[key].items(), key=lambda kv: (-kv[1], kv[0]))[0][0])
                break
        else:
            preds[s["sample_id"]] = ds.newest(s["sample_id"])
    return preds


class Scored:
    def __init__(self, name: str, ds: Dataset, preds: dict[str, list[str]], errors: set[str] | None = None):
        self.name, self.ds, self.preds = name, ds, preds
        self.errors = errors or set()
        self.stats = {sid: sample_stats(preds.get(sid, []), list(s["target_segment"]["triplets"]))
                      for sid, s in ds.by_id.items()}
        self.present = set(preds)

    def sums(self, ids):
        return sum((self.stats[sid] for sid in ids), np.zeros(len(STAT_KEYS)))


def scored_from_files(name: str, ds: Dataset, files: list[str | Path]) -> Scored:
    rows = {sid: r for sid, r in load_rows(files).items() if sid in ds.by_id}
    set_vocabulary(ds.data)
    preds, fmt = {}, Counter()
    errors = {sid for sid, r in rows.items() if r.get("error")}
    for sid, r in rows.items():
        if r.get("error"):
            preds[sid] = []
            fmt["request_error"] += 1
            continue
        labels, status, _ = parse_answer(r.get("response_text") or "", ds.cfg["max_k"])
        preds[sid] = labels
        fmt[status] += 1
    sc = Scored(name, ds, preds, errors)
    sc.fmt = fmt
    return sc


def describe(sc: Scored, ids: list[str], ds: Dataset, refs: dict[str, Scored] | None = None) -> dict[str, Any]:
    vo = {s: ds.by_id[s]["video"] for s in ids}
    boot = Bootstrap(sorted(set(vo.values())))
    Mv = boot.video_sums(ids, sc.stats, vo)
    point, dist = metrics_from_sums(Mv.sum(0)), metrics_from_sums(boot.W @ Mv)
    row = {"n": len(ids), "videos": len(boot.videos)}
    for m in METRICS:
        row[m] = float(point[m])
        row[m + "_lo"], row[m + "_hi"] = ci(dist[m])
    for rname, ref in (refs or {}).items():
        Mr = boot.video_sums(ids, ref.stats, vo)
        rp, rd = metrics_from_sums(Mr.sum(0)), metrics_from_sums(boot.W @ Mr)
        for m in PAIRED_METRICS:
            d = dist[m] - rd[m]
            row[f"d{m}_vs_{rname}"] = float(point[m] - rp[m])
            row[f"d{m}_vs_{rname}_lo"], row[f"d{m}_vs_{rname}_hi"] = ci(d)
            row[f"d{m}_vs_{rname}_p"] = p_two_sided(d)
    return row


def describe_random(ds: Dataset, ids: list[str], seeds=range(5)) -> dict[str, Any]:
    vo = {s: ds.by_id[s]["video"] for s in ids}
    boot = Bootstrap(sorted(set(vo.values())))
    pts, dists = [], []
    for seed in seeds:
        Mv = boot.video_sums(ids, Scored(f"Random seed {seed}", ds, random_preds(ds, seed)[0]).stats, vo)
        pts.append(metrics_from_sums(Mv.sum(0)))
        dists.append(metrics_from_sums(boot.W @ Mv))
    row = {"n": len(ids), "videos": len(boot.videos)}
    for m in METRICS:
        row[m] = float(np.mean([p[m] for p in pts]))
        row[m + "_lo"], row[m + "_hi"] = ci(np.mean([x[m] for x in dists], axis=0))
    return row


def history_counts(ds: Dataset, preds: dict[str, list[str]], ids: list[str]) -> dict[str, np.ndarray]:
    out = {}
    for s in ids:
        ex = ds.by_id[s]
        hist = {t for seg in ex["input"]["previous_segments"] for t in seg["triplets"]}
        tgt, p = ex["target_segment"]["triplets"], Counter(preds.get(s, []))
        gi, go = Counter(t for t in tgt if t in hist), Counter(t for t in tgt if t not in hist)
        out[s] = np.array([sum(gi.values()), sum((gi & p).values()), sum(go.values()), sum((go & p).values())], float)
    return out


def history_recall(sc: Scored, ids: list[str], ds: Dataset) -> dict[str, Any]:
    C = history_counts(ds, sc.preds, ids)
    vo = {s: ds.by_id[s]["video"] for s in ids}
    boot = Bootstrap(sorted(set(vo.values())))
    Mv = boot.video_sums(ids, C, vo)
    S, Bs = Mv.sum(0), boot.W @ Mv
    row = {"history_targets": int(S[0]), "non_history_targets": int(S[2])}
    for key, (h, t) in {"history_recall": (1, 0), "non_history_recall": (3, 2)}.items():
        row[key] = S[h] / S[t]
        row[key + "_lo"], row[key + "_hi"] = ci(Bs[:, h] / Bs[:, t])
    return row


def load_risk_tiers(path: Path = RISK_TIERS_FILE) -> dict[str, str]:
    with path.open(newline="", encoding="utf-8") as fh:
        return {r["action_triplet"]: r["tier"] for r in csv.DictReader(fh)}


def risk_errors(sc: Scored, ds: Dataset, tiers: dict[str, str], ids: list[str]) -> dict[str, Any]:
    fp, tp, npred = Counter(), Counter(), 0
    for sid in ids:
        s = ds.by_id[sid]
        p, g = Counter(sc.preds.get(sid, [])), Counter(s["target_segment"]["triplets"])
        npred += sum(p.values())
        for k, n in (p - g).items():
            fp[tiers.get(k, "unrated")] += n
        for k, n in (p & g).items():
            tp[tiers.get(k, "unrated")] += n
    out: dict[str, Any] = {"predicted_triplets": npred, "wrong_predictions": sum(fp.values())}
    for t in TIERS:
        out[f"wrong_share_{t}"] = fp[t] / max(sum(fp.values()), 1)
    return out


def target_tier_shares(ds: Dataset, tiers: dict[str, str]) -> dict[str, float]:
    c = Counter(tiers.get(t, "unrated") for s in ds.samples for t in s["target_segment"]["triplets"])
    return {f"wrong_share_{t}": c[t] / sum(c.values()) for t in TIERS}


def tier_a_counts(sc: Scored, ds: Dataset, tiers: dict[str, str], ids: list[str]) -> dict[str, np.ndarray]:
    out = {}
    for sid in ids:
        s = ds.by_id[sid]
        p, g = Counter(sc.preds.get(sid, [])), Counter(s["target_segment"]["triplets"])
        current = set(s["input"]["gt_frame_labels"][-1]["triplets"])
        onset = Counter({k: n for k, n in g.items() if tiers.get(k) == "A" and k not in current})
        pa = Counter({k: n for k, n in p.items() if tiers.get(k) == "A"})
        out[sid] = np.array([sum((onset & p).values()), sum(onset.values()), sum((pa & g).values()), sum(pa.values())], float)
    return out


def tier_a_recall_precision(sc: Scored, ds: Dataset, tiers: dict[str, str], ids: list[str]) -> dict[str, Any]:
    C = tier_a_counts(sc, ds, tiers, ids)
    vo = {s: ds.by_id[s]["video"] for s in ids}
    boot = Bootstrap(sorted(set(vo.values())))
    Mv = boot.video_sums(ids, C, vo)
    tot, S = Mv.sum(0), boot.W @ Mv
    rec, prec = S[:, 0] / np.maximum(S[:, 1], 1), S[:, 2] / np.maximum(S[:, 3], 1)
    return {"tierA_onsets": int(tot[1]), "tierA_recall": tot[0] / max(tot[1], 1),
            "tierA_recall_lo": ci(rec)[0], "tierA_recall_hi": ci(rec)[1], "tierA_predicted": int(tot[3]),
            "tierA_precision": tot[2] / max(tot[3], 1), "tierA_precision_lo": ci(prec)[0], "tierA_precision_hi": ci(prec)[1]}
