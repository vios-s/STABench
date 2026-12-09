from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import time
from typing import Any

import requests

from run_triplet_sap_inference import (
    DEFAULT_INPUT_FILE,
    DEFAULT_MAX_PREDICTED_TRIPLETS,
    INSTRUMENT_LABELS,
    TARGET_LABELS,
    VERB_LABELS,
    append_jsonl,
    apply_benchmark_defaults,
    build_prompts,
    compute_metrics,
    configured_prompt_path,
    extract_response_text,
    format_duration,
    image_to_data_url,
    latest_rows_by_sample_id,
    load_json,
    make_unique_output_path,
    matching_config_path,
    matching_metrics_path,
    needs_retry,
    parse_prediction,
    phase_context_at_last_input_frame,
    read_jsonl,
    read_text,
    response_usage,
    safe_name,
    save_metrics,
    select_previous_segments,
    write_jsonl,
)


FRAME_SYSTEM_PROMPT = Path("prompts/triplet_sap_system_prompt.txt")
FRAME_USER_PROMPT = Path("prompts/triplet_sap_user_prompt.txt")


def default_prompt_paths(mode: str) -> tuple[Path, Path]:
    if mode != "frames":
        raise ValueError("Only --visual-input-mode frames is supported")
    return FRAME_SYSTEM_PROMPT, FRAME_USER_PROMPT


def is_prostatd_benchmark(config: dict[str, Any]) -> bool:
    return str(config.get("dataset", "")).lower().startswith("prostatd")


def prompt_tag_for_filename(system_prompt_file: Path | None) -> str:
    return safe_name(system_prompt_file.stem)[:32] if system_prompt_file is not None else ""


def make_default_output_path(
    model: str,
    sample_file: Path,
    mode: str,
    reasoning: bool,
    enable_thinking: bool,
    system_prompt_file: Path | None,
    history_frames: int,
    previous_segments: int,
    include_phase_context: bool,
    temperature: float,
    max_tokens: int,
    top_p: float | None,
    top_k: int | None,
    min_p: float | None,
    presence_penalty: float | None,
    repetition_penalty: float | None,
    output_dir: Path,
) -> Path:
    timestamp = time.strftime("%Y%m%d_%H%M%S") + f"_{time.time_ns() % 1_000_000:06d}"
    reasoning_tag = "reasoning" if reasoning else "no_reasoning"
    thinking_tag = "thinking" if enable_thinking else "no_thinking"
    phase_tag = "with_phase" if include_phase_context else "no_phase"
    sampling_tags = [f"t{temperature:g}", f"mt{max_tokens}"]
    for name, value in (
        ("tp", top_p),
        ("tk", top_k),
        ("mp", min_p),
        ("pp", presence_penalty),
        ("rp", repetition_penalty),
    ):
        if value is not None:
            sampling_tags.append(f"{name}{value:g}")
    prompt_tag = prompt_tag_for_filename(system_prompt_file)
    prompt_variant_tag = f"_prompt_{prompt_tag}" if prompt_tag else ""
    return output_dir / (
        f"triplet_sap_vllm_{mode}_{safe_name(model)}_{safe_name(sample_file.stem)}_"
        f"hf{history_frames}_hs{previous_segments}_{phase_tag}_{thinking_tag}_{reasoning_tag}"
        f"{prompt_variant_tag}_"
        f"{'_'.join(sampling_tags)}_{timestamp}.jsonl"
    )


def build_vllm_messages(
    *,
    model: str,
    mode: str,
    system_prompt: str,
    user_prompt: str,
    frame_paths: list[str],
    video_path: Path | None,
    resize_max_side: int | None,
) -> list[dict[str, Any]]:
    text_prompt = user_prompt
    if "molmo" in model.lower():
        text_prompt = f"{system_prompt}\n\n{user_prompt}"

    content: list[dict[str, Any]] = [{"type": "text", "text": text_prompt}]
    if mode == "frames":
        for path_str in frame_paths:
            content.append(
                {
                    "type": "image_url",
                    "image_url": {"url": image_to_data_url(Path(path_str), max_side=resize_max_side)},
                }
            )
    else:
        raise ValueError("Only --visual-input-mode frames is supported")
    user_message = {"role": "user", "content": content}
    if "molmo" in model.lower():
        return [user_message]
    return [{"role": "system", "content": system_prompt}, user_message]


def vllm_chat_completion(
    *,
    model: str,
    base_url: str,
    api_key: str | None,
    messages: list[dict[str, Any]],
    timeout: int,
    temperature: float,
    max_tokens: int,
    top_p: float | None,
    top_k: int | None,
    min_p: float | None,
    presence_penalty: float | None,
    repetition_penalty: float | None,
    reasoning: bool,
    enable_thinking: bool,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    optional_sampling_parameters = {
        "top_p": top_p,
        "top_k": top_k,
        "min_p": min_p,
        "presence_penalty": presence_penalty,
        "repetition_penalty": repetition_penalty,
    }
    payload.update(
        {name: value for name, value in optional_sampling_parameters.items() if value is not None}
    )
    if model.lower().startswith("qwen/") or "hulu-med" in model.lower():
        payload["chat_template_kwargs"] = {"enable_thinking": enable_thinking}
    if reasoning:
        payload["reasoning"] = {"enabled": True}
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"
    response = requests.post(base_url, headers=headers, data=json.dumps(payload), timeout=timeout)
    try:
        body = response.json()
    except ValueError:
        body = {"raw_text": response.text}
    if response.status_code >= 400:
        raise RuntimeError(f"vLLM error {response.status_code}: {body}")
    return body


def save_config(
    args: argparse.Namespace,
    output_path: Path,
    sample_count: int,
    system_template: str,
    user_template: str,
) -> Path:
    config = {
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "backend": "vllm_openai_compatible",
        "model": args.model,
        "reasoning_enabled": args.reasoning,
        "thinking_enabled": args.enable_thinking,
        "sample_file": str(args.input_file),
        "sample_count": sample_count,
        "output": str(output_path),
        "config_output": str(matching_config_path(output_path)),
        "metrics_output": str(matching_metrics_path(output_path, args.metrics_dir)),
        "base_url": args.base_url,
        "api_key_env": args.api_key_env,
        "visual_input_mode": args.visual_input_mode,
        "history_frames": args.history_frames,
        "previous_segments": args.previous_segments,
        "phase_context_included": args.include_phase_context,
        "phase_context_source": "last_input_frame_phase (t-1)" if args.include_phase_context else None,
        "max_predicted_triplets": args.max_predicted_triplets,
        "null_labels_excluded_from_prediction_vocabulary": True,
        "temperature": args.temperature,
        "max_tokens": args.max_tokens,
        "top_p": args.top_p,
        "top_k": args.top_k,
        "min_p": args.min_p,
        "presence_penalty": args.presence_penalty,
        "repetition_penalty": args.repetition_penalty,
        "resize_max_side": args.resize_max_side if args.visual_input_mode == "frames" else None,
        "retry_failed": args.retry_failed,
        "retry_source": str(args.retry_from) if args.retry_from is not None else None,
        "system_prompt_file": str(args.system_prompt_file),
        "user_prompt_file": str(args.user_prompt_file),
        "system_prompt_template": system_template,
        "user_prompt_template": user_template,
        "instrument_labels": INSTRUMENT_LABELS,
        "verb_labels": VERB_LABELS,
        "target_labels": TARGET_LABELS,
    }
    path = matching_config_path(output_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path


def run(args: argparse.Namespace) -> None:
    if args.previous_segments < 0:
        raise SystemExit("--previous-segments must be non-negative")
    data = load_json(args.input_file)
    config = apply_benchmark_defaults(args, data)
    retry_source_rows: list[dict[str, Any]] | None = None
    if args.retry_from is not None:
        if not args.retry_from.exists():
            raise SystemExit(f"Retry source does not exist: {args.retry_from}")
        args.retry_failed = True
        retry_source_rows = read_jsonl(args.retry_from)
        if args.output is None:
            timestamp = time.strftime("%Y%m%d_%H%M%S") + f"_{time.time_ns() % 1_000_000:06d}"
            retry_base = args.retry_from.with_name(f"{args.retry_from.stem}_retry_{timestamp}.jsonl")
            args.output = make_unique_output_path(retry_base, args.metrics_dir)

    if args.retry_failed and args.output is None:
        raise SystemExit("--retry-failed requires --output, or use --retry-from with an existing JSONL result file")

    if args.output is None:
        if args.evaluate_only:
            raise SystemExit("--output is required with --evaluate-only")
        args.output = make_unique_output_path(
            make_default_output_path(
                args.model,
                args.input_file,
                args.visual_input_mode,
                args.reasoning,
                args.enable_thinking,
                args.system_prompt_file,
                args.history_frames,
                args.previous_segments,
                args.include_phase_context,
                args.temperature,
                args.max_tokens,
                args.top_p,
                args.top_k,
                args.min_p,
                args.presence_penalty,
                args.repetition_penalty,
                args.output_dir,
            ),
            args.metrics_dir,
        )
    elif not args.evaluate_only and not args.retry_failed:
        args.output = make_unique_output_path(args.output, args.metrics_dir)

    if retry_source_rows is not None:
        write_jsonl(args.output, retry_source_rows)

    if args.evaluate_only:
        metrics = compute_metrics(read_jsonl(args.output))
        print(json.dumps(metrics, indent=2, ensure_ascii=False))
        if args.save_metrics:
            print(f"Metrics saved to: {save_metrics(metrics, args.output, args.metrics_dir)}")
        return

    samples = data.get("samples", [])
    if not isinstance(samples, list):
        raise ValueError(f"Expected samples list in {args.input_file}")
    if args.phase:
        samples = [sample for sample in samples if sample["target_segment"].get("phase") == args.phase]
    if args.start:
        samples = samples[args.start :]
    if args.limit is not None:
        samples = samples[: args.limit]

    if args.system_prompt_file is None:
        default_system, _ = default_prompt_paths(args.visual_input_mode)
        args.system_prompt_file = (
            configured_prompt_path(config, args.visual_input_mode, "system") or default_system
        )
    if args.user_prompt_file is None:
        _, default_user = default_prompt_paths(args.visual_input_mode)
        args.user_prompt_file = configured_prompt_path(config, args.visual_input_mode, "user") or default_user
    system_template = read_text(args.system_prompt_file)
    user_template = read_text(args.user_prompt_file)
    if args.build_only:
        print(f"Loaded {len(samples)} samples from {args.input_file}")
        return

    api_key = os.environ.get(args.api_key_env) if args.api_key_env else None
    config_path = save_config(args, args.output, len(samples), system_template, user_template)
    existing_rows = read_jsonl(args.output)
    latest_existing_rows = latest_rows_by_sample_id(existing_rows)
    existing_by_sample_id = {row.get("sample_id"): row for row in latest_existing_rows}
    if args.retry_failed:
        to_run = [
            sample
            for sample in samples
            if needs_retry(existing_by_sample_id.get(sample.get("sample_id"), {}))
        ]
    else:
        existing_ids = set(existing_by_sample_id)
        to_run = [sample for sample in samples if not (args.skip_existing and sample.get("sample_id") in existing_ids)]
    print(f"Backend: local vLLM ({args.base_url})")
    print(f"Visual input: {args.visual_input_mode}")
    print(f"Samples loaded: {len(samples)}")
    print(f"Samples to run: {len(to_run)}")
    print(f"Output: {args.output}")
    print(f"Config: {config_path}")

    run_started = time.time()
    running_rows = list(existing_rows)
    for index, sample in enumerate(to_run, start=1):
        started = time.time()
        row_base: dict[str, Any] = {
            "sample_id": sample["sample_id"],
            "source_segment_index": sample["source_segment_index"],
            "video_segment_index": sample["video_segment_index"],
            "video": sample["video"],
            "target_segment": sample["target_segment"],
            "target_triplets": list(sample["target_segment"]["triplets"]),
            "input_context": sample["input"],
            "phase_context_used": (
                phase_context_at_last_input_frame(sample) if args.include_phase_context else None
            ),
            "sampling": sample.get("sampling", {}),
            "model": args.model,
            "reasoning_enabled": args.reasoning,
            "thinking_enabled": args.enable_thinking,
            "backend": "vllm_openai_compatible",
            "visual_input_mode": args.visual_input_mode,
        }
        try:
            system_prompt, user_prompt, frame_indices, frame_paths = build_prompts(
                sample,
                system_template,
                user_template,
                args.history_frames,
                args.previous_segments,
                args.max_predicted_triplets,
                args.include_phase_context,
            )
            messages = build_vllm_messages(
                model=args.model,
                mode=args.visual_input_mode,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                frame_paths=frame_paths,
                video_path=None,
                resize_max_side=args.resize_max_side,
            )
            response = vllm_chat_completion(
                model=args.model,
                base_url=args.base_url,
                api_key=api_key,
                messages=messages,
                timeout=args.timeout,
                temperature=args.temperature,
                max_tokens=args.max_tokens,
                top_p=args.top_p,
                top_k=args.top_k,
                min_p=args.min_p,
                presence_penalty=args.presence_penalty,
                repetition_penalty=args.repetition_penalty,
                reasoning=args.reasoning,
                enable_thinking=args.enable_thinking,
            )
            response_text = extract_response_text(response)
            pred_triplets, pred_components, parsed, parse_error = parse_prediction(
                response_text, args.max_predicted_triplets
            )
            row = {
                **row_base,
                "input_frame_indices_used": frame_indices,
                "input_frame_paths_used": frame_paths,
                "previous_segments_used": select_previous_segments(sample, args.previous_segments),
                "system_prompt": system_prompt,
                "user_prompt": user_prompt,
                "response_text": response_text,
                "parsed_response": parsed,
                "pred_triplets": pred_triplets,
                "pred_components": pred_components,
                "parse_error": parse_error,
                "raw_response": response,
                "usage": response_usage(response),
                "cost_usd": None,
                "latency_seconds": time.time() - started,
                "error": None,
            }
        except Exception as exc:
            row = {
                **row_base,
                "input_frame_indices_used": [],
                "input_frame_paths_used": [],
                "previous_segments_used": [],
                "system_prompt": None,
                "user_prompt": None,
                "response_text": "",
                "parsed_response": None,
                "pred_triplets": [],
                "pred_components": [],
                "parse_error": None,
                "raw_response": None,
                "usage": {},
                "cost_usd": None,
                "latency_seconds": time.time() - started,
                "error": str(exc),
            }
        append_jsonl(args.output, row)
        running_rows.append(row)
        exact = set(row["pred_triplets"]) == set(row["target_triplets"])
        any_hit = bool(set(row["pred_triplets"]) & set(row["target_triplets"]))
        running_metrics = compute_metrics(running_rows)
        eta_seconds = ((time.time() - run_started) / index) * (len(to_run) - index)
        print(
            f"[{index}/{len(to_run)}] {sample['sample_id']}: "
            f"target={row['target_triplets']}, pred={row['pred_triplets']}, "
            f"exact={exact}, any_hit={any_hit}, time={row['latency_seconds']:.1f}s, "
            f"eta={format_duration(eta_seconds)}, "
            f"running_exact={running_metrics['triplet_exact_match_accuracy']:.3f}, "
            f"running_any_hit={running_metrics['any_triplet_hit_rate']:.3f}, "
            f"error={row['error'] or row['parse_error']}"
        )
        if args.sleep > 0:
            time.sleep(args.sleep)

    metrics = compute_metrics(read_jsonl(args.output))
    print(json.dumps(metrics, indent=2, ensure_ascii=False))
    if args.save_metrics:
        print(f"Metrics saved to: {save_metrics(metrics, args.output, args.metrics_dir)}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(allow_abbrev=False, description=__doc__)
    parser.add_argument("--input-file", type=Path, default=DEFAULT_INPUT_FILE)
    parser.add_argument("--visual-input-mode", choices=("frames",), default="frames")
    parser.add_argument("--model", default="Qwen/Qwen3-VL-8B-Instruct")
    parser.add_argument("--base-url", default="http://127.0.0.1:8000/v1/chat/completions")
    parser.add_argument("--api-key-env", default="VLLM_API_KEY")
    parser.add_argument(
        "--system-prompt-file",
        type=Path,
        default=None,
        help="Path to a custom system-prompt text file; its file stem is included in the autogenerated result filename.",
    )
    parser.add_argument("--user-prompt-file", type=Path, default=None)
    parser.add_argument("--history-frames", type=int, default=8)
    parser.add_argument("--previous-segments", type=int, default=4)
    parser.add_argument(
        "--include-phase-context",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Include the phase of the final input frame (t-1) in the prompt.",
    )
    parser.add_argument("--max-predicted-triplets", type=int, default=None)
    parser.add_argument("--reasoning", action="store_true")
    parser.add_argument(
        "--enable-thinking",
        action=argparse.BooleanOptionalAction,
        default=False,
        help="Enable the chat-template thinking mode (e.g. Qwen3.5); disabled by default.",
    )
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--max-tokens", type=int, default=4096)
    parser.add_argument("--top-p", type=float, default=None)
    parser.add_argument("--top-k", type=int, default=None)
    parser.add_argument("--min-p", type=float, default=None)
    parser.add_argument("--presence-penalty", type=float, default=None)
    parser.add_argument("--repetition-penalty", type=float, default=None)
    parser.add_argument("--resize-max-side", type=int, default=None)
    parser.add_argument("--timeout", type=int, default=300)
    parser.add_argument("--sleep", type=float, default=0.0)
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--start", type=int, default=0)
    parser.add_argument("--phase", default=None)
    parser.add_argument("--skip-existing", action=argparse.BooleanOptionalAction, default=True)
    parser.add_argument(
        "--retry-failed",
        action="store_true",
        help="Retry only existing rows with an API/parse error or no valid predicted triplet; requires --output.",
    )
    parser.add_argument(
        "--retry-from",
        type=Path,
        default=None,
        help="Create a timestamped retry result from an existing JSONL, preserving prior rows and retrying failed/missing IDs.",
    )
    parser.add_argument("--build-only", action="store_true")
    parser.add_argument("--evaluate-only", action="store_true")
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--output-dir", type=Path, default=Path("results"))
    parser.add_argument("--metrics-dir", type=Path, default=Path("results"))
    parser.add_argument("--save-metrics", action=argparse.BooleanOptionalAction, default=True)
    return parser.parse_args()


if __name__ == "__main__":
    run(parse_args())
