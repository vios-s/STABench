from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import time
from typing import Any

import run_triplet_sap_inference as base_runner
from run_triplet_sap_inference import (
    append_jsonl,
    benchmark_config,
    configure_label_vocabulary,
    extract_response_text,
    format_duration,
    latest_rows_by_sample_id,
    load_json,
    make_unique_output_path,
    matching_config_path,
    read_jsonl,
    read_text,
    response_cost_usd,
    response_usage,
    safe_name,
    select_input_frames,
    write_jsonl,
)
import run_triplet_sap_vllm_inference as frames_vllm

PROMPTS = Path("prompts")
SYSTEM_PROMPT = PROMPTS / "frame_captioning_system_prompt.txt"
USER_PROMPTS = {
    ("lc", "no_vocab"): PROMPTS / "frame_captioning_lc_no_vocab_user_prompt.txt",
    ("rarp", "no_vocab"): PROMPTS / "frame_captioning_prostatd_no_vocab_user_prompt.txt",
}
BACKEND_DEFAULTS = {
    "vllm": ("http://127.0.0.1:8000/v1/chat/completions", "VLLM_API_KEY"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY"),
}
THINK_BLOCK = re.compile(r"<think>.*?</think>", flags=re.DOTALL)


def is_prostatd(config: dict[str, Any]) -> bool:
    return str(config.get("dataset", "")).lower().startswith("prostatd")


def caption_ok(row: dict[str, Any]) -> bool:
    return bool(row.get("caption")) and not row.get("error")


def fill_vocabulary(template: str) -> str:
    text = template
    for placeholder, labels in (
        ("{instrument_labels}", base_runner.INSTRUMENT_LABELS),
        ("{verb_labels}", base_runner.VERB_LABELS),
        ("{target_labels}", base_runner.TARGET_LABELS),
    ):
        text = text.replace(placeholder, ", ".join(labels))
    return text


def clean_caption(response: dict[str, Any], text: str) -> str:
    choices = response.get("choices") if isinstance(response, dict) else None
    finish = choices[0].get("finish_reason") if isinstance(choices, list) and choices else None
    if finish == "length":
        raise ValueError("caption cut off at --max-tokens (finish_reason=length)")
    if "<think>" in text and "</think>" not in text:
        raise ValueError("unterminated <think> block in caption")
    caption = THINK_BLOCK.sub("", text).strip()
    if not caption:
        raise ValueError("empty caption")
    return caption


def default_output(args: argparse.Namespace) -> Path:
    timestamp = time.strftime("%Y%m%d_%H%M%S") + f"_{time.time_ns() % 1_000_000:06d}"
    prompt_tag = (
        f"_up_{safe_name(args.user_prompt_file.stem)[:24]}" if args.custom_user_prompt else f"_{args.caption_prompt}"
    )
    return args.output_dir / (
        f"frame_captions_{args.backend}_{safe_name(args.model)}_{args.dataset_tag}_hf{args.history_frames}"
        f"{prompt_tag}_t{args.temperature:g}_mt{args.max_tokens}_{timestamp}.jsonl"
    )


def save_config(args: argparse.Namespace, sample_count: int, system_prompt: str, user_prompt: str) -> Path:
    config = {
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "pipeline": "frame_captioning",
        "backend": args.backend,
        "model": args.model,
        "base_url": args.base_url,
        "api_key_env": args.api_key_env,
        "sample_file": str(args.input_file),
        "sample_count": sample_count,
        "output": str(args.output),
        "history_frames": args.history_frames,
        "temperature": args.temperature,
        "max_tokens": args.max_tokens,
        "resize_max_side": args.resize_max_side,
        "reasoning_enabled": args.reasoning,
        "thinking_enabled": args.enable_thinking,
        "retry_source": str(args.retry_from) if args.retry_from is not None else None,
        "caption_prompt": args.caption_prompt,
        "system_prompt_file": str(args.system_prompt_file),
        "user_prompt_file": str(args.user_prompt_file),
        "system_prompt": system_prompt,
        "user_prompt": user_prompt,
        "user_prompt_template": args.user_prompt_template,
        "instrument_labels": list(base_runner.INSTRUMENT_LABELS),
        "verb_labels": list(base_runner.VERB_LABELS),
        "target_labels": list(base_runner.TARGET_LABELS),
    }
    path = matching_config_path(args.output)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path


def run(args: argparse.Namespace) -> None:
    default_url, default_key_env = BACKEND_DEFAULTS[args.backend]
    args.base_url = args.base_url or default_url
    args.api_key_env = args.api_key_env if args.api_key_env is not None else default_key_env

    data = load_json(args.input_file)
    config = benchmark_config(data)
    configure_label_vocabulary(data)
    args.dataset_tag = "rarp" if is_prostatd(config) else "lc"
    args.custom_user_prompt = args.user_prompt_file is not None
    if args.custom_user_prompt:
        args.caption_prompt = "custom"
    args.system_prompt_file = args.system_prompt_file or SYSTEM_PROMPT
    args.user_prompt_file = args.user_prompt_file or USER_PROMPTS[(args.dataset_tag, args.caption_prompt)]
    system_prompt = read_text(args.system_prompt_file).rstrip("\n")
    args.user_prompt_template = read_text(args.user_prompt_file).rstrip("\n")
    user_prompt = fill_vocabulary(args.user_prompt_template)

    samples = data.get("samples", [])
    if not isinstance(samples, list):
        raise SystemExit(f"Expected a samples list in {args.input_file}")
    if args.start:
        samples = samples[args.start :]
    if args.limit is not None:
        samples = samples[: args.limit]

    retry_rows: list[dict[str, Any]] | None = None
    if args.retry_from is not None:
        if not args.retry_from.exists():
            raise SystemExit(f"Retry source does not exist: {args.retry_from}")
        retry_rows = read_jsonl(args.retry_from)
        old_prompts = {(row.get("system_prompt"), row.get("user_prompt")) for row in retry_rows if row.get("user_prompt")}
        if old_prompts - {(system_prompt, user_prompt)}:
            raise SystemExit(
                f"{args.retry_from} was captioned with a different prompt than the current one "
                f"(--caption-prompt {args.caption_prompt}: {args.user_prompt_file}). "
                "Resume it with the prompt it was made with, or start a new run without --retry-from."
            )
        if args.output is None:
            timestamp = time.strftime("%Y%m%d_%H%M%S") + f"_{time.time_ns() % 1_000_000:06d}"
            args.output = args.retry_from.with_name(f"{args.retry_from.stem}_retry_{timestamp}.jsonl")
    if args.output is None:
        args.output = default_output(args)
    args.output = make_unique_output_path(args.output, args.output.parent)

    if args.build_only:
        print(f"Loaded {len(samples)} samples from {args.input_file}")
        print(f"Backend: {args.backend} ({args.base_url}) | model: {args.model}")
        print(f"Caption prompt: {args.caption_prompt} ({args.user_prompt_file})")
        print(f"Output would be: {args.output}")
        if samples:
            indices, paths = select_input_frames(samples[0], args.history_frames)
            print(f"\n===== Example: {samples[0]['sample_id']} ({len(paths)} images: {indices}) =====")
            print("----- SYSTEM -----")
            print(system_prompt)
            print("----- USER -----")
            print(user_prompt)
        return

    api_key = os.environ.get(args.api_key_env) if args.api_key_env else None
    if args.backend == "openrouter" and not api_key:
        raise SystemExit(f"Missing API key: set environment variable {args.api_key_env}")
    if retry_rows is not None:
        write_jsonl(args.output, retry_rows)
    config_path = save_config(args, len(samples), system_prompt, user_prompt)
    done = {row.get("sample_id") for row in latest_rows_by_sample_id(read_jsonl(args.output)) if caption_ok(row)}
    to_run = [s for s in samples if s["sample_id"] not in done]
    print(f"Backend: {args.backend} ({args.base_url}) | model: {args.model}")
    print(f"Caption prompt: {args.caption_prompt} ({args.user_prompt_file})")
    print(f"Samples loaded: {len(samples)} | to caption: {len(to_run)}")
    print(f"Output: {args.output}")
    print(f"Config: {config_path}")

    started_all = time.time()
    cost = 0.0
    for index, sample in enumerate(to_run, start=1):
        started = time.time()
        row: dict[str, Any] = {
            "sample_id": sample["sample_id"],
            "video": sample["video"],
            "model": args.model,
            "backend": args.backend,
            "frame_indices": [],
            "frame_paths": [],
            "system_prompt": system_prompt,
            "user_prompt": user_prompt,
            "caption": None,
            "response_text": None,
            "raw_response": None,
            "usage": {},
            "cost_usd": None,
            "error": None,
        }
        try:
            indices, paths = select_input_frames(sample, args.history_frames)
            row["frame_indices"], row["frame_paths"] = indices, paths
            missing = [p for p in paths if not Path(p).is_file()]
            if missing:
                raise FileNotFoundError(f"missing {len(missing)} frame(s): {missing[:2]}")
            messages = frames_vllm.build_vllm_messages(
                model=args.model,
                mode="frames",
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                frame_paths=paths,
                video_path=None,
                resize_max_side=args.resize_max_side,
            )
            response = frames_vllm.vllm_chat_completion(
                model=args.model,
                base_url=args.base_url,
                api_key=api_key,
                messages=messages,
                timeout=args.timeout,
                temperature=args.temperature,
                max_tokens=args.max_tokens,
                top_p=None,
                top_k=None,
                min_p=None,
                presence_penalty=None,
                repetition_penalty=None,
                reasoning=args.reasoning,
                enable_thinking=args.enable_thinking,
            )
            row["raw_response"] = response
            row["usage"] = response_usage(response)
            row["cost_usd"] = response_cost_usd(response)
            row["response_text"] = extract_response_text(response)
            row["caption"] = clean_caption(response, row["response_text"])
        except Exception as exc:
            row["error"] = str(exc)
        row["latency_seconds"] = round(time.time() - started, 2)
        row["captioned_at"] = time.strftime("%Y-%m-%dT%H:%M:%S")
        append_jsonl(args.output, row)
        if row["cost_usd"] is not None:
            cost += float(row["cost_usd"])
        eta = ((time.time() - started_all) / index) * (len(to_run) - index)
        status = f"error={row['error']}" if row["error"] else f"caption_chars={len(row['caption'])}"
        cost_text = f", run_cost=${cost:.4f}" if args.backend == "openrouter" else ""
        print(f"[{index}/{len(to_run)}] {sample['sample_id']}: time={row['latency_seconds']:.1f}s{cost_text}, "
              f"eta={format_duration(eta)}, {status}")
        if args.sleep > 0:
            time.sleep(args.sleep)

    rows = latest_rows_by_sample_id(read_jsonl(args.output))
    ok = sum(1 for row in rows if caption_ok(row))
    print(f"Done: {ok} of {len(samples)} samples have a caption in {args.output}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(allow_abbrev=False, description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input-file", type=Path, required=True, help="Benchmark input JSON.")
    parser.add_argument("--backend", choices=("vllm", "openrouter"), default="vllm")
    parser.add_argument("--model", required=True)
    parser.add_argument("--base-url", default=None, help="Default: local vLLM, or OpenRouter with --backend openrouter.")
    parser.add_argument("--api-key-env", default=None, help="Default: VLLM_API_KEY, or OPENROUTER_API_KEY.")
    parser.add_argument("--system-prompt-file", type=Path, default=None)
    parser.add_argument("--caption-prompt", choices=("no_vocab",), default="no_vocab",
                        help="no_vocab: the caption prompt does not list the label vocabulary (as in the paper). "
                             "The LC or ProstaTD version is chosen from the input metadata.")
    parser.add_argument("--user-prompt-file", type=Path, default=None,
                        help="Custom user prompt; overrides --caption-prompt.")
    parser.add_argument("--history-frames", type=int, default=8, help="Caption the last N stored input frames.")
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--max-tokens", type=int, default=4096)
    parser.add_argument("--resize-max-side", type=int, default=None)
    parser.add_argument("--reasoning", action="store_true")
    parser.add_argument("--enable-thinking", action=argparse.BooleanOptionalAction, default=False,
                        help="Qwen/Hulu-Med chat-template thinking; disabled by default.")
    parser.add_argument("--timeout", type=int, default=300)
    parser.add_argument("--sleep", type=float, default=0.0)
    parser.add_argument("--start", type=int, default=0)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--retry-from", type=Path, default=None,
                        help="Copy an existing caption JSONL into a new file and caption only the missing/failed samples.")
    parser.add_argument("--build-only", action="store_true", help="Print the prompts and the first sample's frames.")
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--output-dir", type=Path, default=Path("results/captions"))
    return parser.parse_args()


if __name__ == "__main__":
    run(parse_args())
