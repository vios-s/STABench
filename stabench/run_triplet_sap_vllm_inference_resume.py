import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import run_triplet_sap_vllm_inference as runner


def needs_rerun(row):
    return (not row) or bool(row.get("error"))


def main():
    args = runner.parse_args()
    runner.needs_retry = needs_rerun
    if args.retry_from is not None and not args.retry_from.exists():
        stamp = time.strftime("%Y%m%d_%H%M%S") + f"_{time.time_ns() % 1_000_000:06d}"
        args.output = args.retry_from.with_name(f"{args.retry_from.stem}_retry_{stamp}.jsonl")
        args.retry_from = None
    runner.run(args)


if __name__ == "__main__":
    main()
