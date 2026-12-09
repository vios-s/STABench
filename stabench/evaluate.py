from __future__ import annotations

import argparse
import csv
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))

import scoring as S
from make_fold_split import FOLDS


def reference_predictors(ds: S.Dataset, folds: bool) -> tuple[S.Scored, S.Scored]:
    copylast = S.Scored("CopyLast", ds, S.copylast_preds(ds))
    if folds:
        hf_preds: dict[str, list[str]] = {}
        for videos in FOLDS[ds.tag].values():
            test_ids = {sid for sid, s in ds.by_id.items() if s["video"] in videos}
            p = S.history_frequency_fold_preds(ds, set(ds.by_id) - test_ids)
            hf_preds.update({i: p[i] for i in test_ids})
        hf = S.Scored("History-frequency (fitted on the other folds)", ds, hf_preds)
    else:
        hf = S.Scored("History-frequency", ds, S.history_frequency_preds(ds))
    return copylast, hf


def evaluate(tag: str, files: list[Path], name: str, folds: bool) -> list[dict[str, Any]]:
    ds = S.Dataset(tag)
    copylast, hf = reference_predictors(ds, folds)
    vlm = None
    if files:
        vlm = S.scored_from_files(name, ds, files)
        ids = [sid for sid in ds.by_id if sid in vlm.present and sid not in vlm.errors]
        if not ids:
            raise SystemExit("No answered example of this benchmark in the prediction files.")
    else:
        ids = list(ds.by_id)

    rows = [{"predictor": "Random (mean of 5 seeds)", **S.describe_random(ds, ids)},
            {"predictor": copylast.name, **S.describe(copylast, ids, ds, {"HF": hf}),
             **S.history_recall(copylast, ids, ds)},
            {"predictor": hf.name, **S.describe(hf, ids, ds, {"CopyLast": copylast}), **S.history_recall(hf, ids, ds)}]
    if vlm is not None:
        rows.append({"predictor": name, "parse_outcomes": dict(vlm.fmt),
                     **S.describe(vlm, ids, ds, {"CopyLast": copylast, "HF": hf}), **S.history_recall(vlm, ids, ds)})

    if tag == "lc":
        tiers = S.load_risk_tiers()
        rows.insert(0, {"predictor": "True next action triplets (all examples)", **S.target_tier_shares(ds, tiers)})
        for row in rows[2:]:
            sc = {copylast.name: copylast, hf.name: hf}.get(row["predictor"], vlm)
            row.update(S.risk_errors(sc, ds, tiers, ids))
            row.update(S.tier_a_recall_precision(sc, ds, tiers, ids))
    for row in rows:
        row["dataset"] = tag
    return rows


def show(rows: list[dict[str, Any]]) -> None:
    pct = lambda r, m: f"{100 * r[m]:5.1f} [{100 * r[m + '_lo']:5.1f}, {100 * r[m + '_hi']:5.1f}]"
    f3 = lambda r, m: f"{r[m]:.3f} [{r[m + '_lo']:.3f}, {r[m + '_hi']:.3f}]"
    for r in rows:
        if "MicroF1" not in r:
            continue
        print(f"\n{r['predictor']}  (n = {r['n']} examples, {r['videos']} videos)")
        print(f"  ExactAcc (%) {pct(r, 'ExactAcc')}   AnyHit (%) {pct(r, 'AnyHit')}   MicroF1 {f3(r, 'MicroF1')}")
        print(f"  Instrument F1 {f3(r, 'InstrumentF1')}   Verb F1 {f3(r, 'VerbF1')}   Target F1 {f3(r, 'TargetF1')}")
        for ref, label in (("CopyLast", "CopyLast"), ("HF", "history-frequency")):
            if f"dMicroF1_vs_{ref}" in r:
                parts = []
                for m in S.PAIRED_METRICS:
                    k = f"d{m}_vs_{ref}"
                    scale = 100 if m != "MicroF1" else 1
                    parts.append(f"d{m} {scale * r[k]:+.3f} [{scale * r[k + '_lo']:+.3f}, {scale * r[k + '_hi']:+.3f}] "
                                 f"p {S.p_report(r[k + '_p'])}")
                print(f"  vs {label}: " + "; ".join(parts))
        if "history_recall" in r:
            print(f"  History recall (%) {pct(r, 'history_recall')}   Non-history recall (%) {pct(r, 'non_history_recall')}")
        if "tierA_recall" in r:
            shares = ", ".join(f"{t if t != 'unrated' else 'Other'} {100 * r[f'wrong_share_{t}']:.1f}" for t in S.TIERS)
            print(f"  Wrong predictions by tier (%): {shares}")
            print(f"  Tier-A recall (%) {pct(r, 'tierA_recall')}   Tier-A precision (%) {pct(r, 'tierA_precision')}")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", choices=("lc", "rarp"), required=True)
    ap.add_argument("--predictions", type=Path, nargs="*", default=[], help="JSONL file(s) of one run.")
    ap.add_argument("--name", default="VLM", help="Name of the run in the output.")
    ap.add_argument("--folds", action="store_true",
                    help="Fit history-frequency on the other four folds of each test example.")
    ap.add_argument("--output", type=Path, default=None, help="Optional CSV with every value.")
    args = ap.parse_args()

    rows = evaluate(args.dataset, args.predictions, args.name, args.folds)
    show(rows)
    if args.output is not None:
        keys: list[str] = []
        for r in rows:
            keys += [k for k in r if k not in keys]
        args.output.parent.mkdir(parents=True, exist_ok=True)
        with args.output.open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=keys)
            w.writeheader()
            w.writerows(rows)
        print(f"\nwrote {args.output}")


if __name__ == "__main__":
    main()
