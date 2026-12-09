from __future__ import annotations

import argparse
from dataclasses import dataclass
import json
import os
from pathlib import Path
import time
from typing import Any, Callable

from run_triplet_sap_inference import (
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
    latest_rows_by_sample_id,
    load_json,
    make_unique_output_path,
    matching_config_path,
    matching_metrics_path,
    needs_retry,
    openrouter_chat_completion,
    parse_prediction,
    phase_context_at_last_input_frame,
    read_jsonl,
    read_text,
    response_cost_usd,
    response_usage,
    safe_name,
    save_metrics,
    select_input_frames,
    select_previous_segments,
    write_jsonl,
)
import run_triplet_sap_text_only_vllm_inference as text_only
import run_triplet_sap_vllm_inference as frames_vllm

BACKEND_DEFAULTS = {
    "vllm": ("http://127.0.0.1:8000/v1/chat/completions", "VLLM_API_KEY"),
    "openrouter": ("https://openrouter.ai/api/v1/chat/completions", "OPENROUTER_API_KEY"),
}
BACKEND_ROW_NAMES = {"vllm": "vllm_openai_compatible", "openrouter": "openrouter"}
MAX_FILENAME_LENGTH = 255


@dataclass
class TextBlockSpec:
    kind: str
    placeholder: str
    file_tag: str
    description: str
    allowed_modes: tuple[str, ...]
    default_user_prompts: dict[tuple[str, str], Path]
    default_system_prompts: dict[tuple[str, str], Path]
    add_arguments: Callable[[argparse.ArgumentParser], None]
    prepare: Callable[[argparse.Namespace, dict[str, Any]], None]
    make_block: Callable[[dict[str, Any], argparse.Namespace, list[int]], tuple[str, dict[str, Any]]]
    filename_tag: Callable[[argparse.Namespace], str]
    config_extras: Callable[[argparse.Namespace], dict[str, Any]]


def fill_block(template: str, placeholder: str, block: str) -> str:
    return template.replace("{" + placeholder + "}", block.replace("{", "{{").replace("}", "}}"))


def render_prompts(
    spec: TextBlockSpec,
    args: argparse.Namespace,
    sample: dict[str, Any],
    system_template: str,
    user_template: str,
    block: str,
) -> tuple[str, str, list[int], list[str]]:
    filled = fill_block(user_template, spec.placeholder, block)
    system_prompt, user_prompt, frame_indices, frame_paths = build_prompts(
        sample,
        system_template,
        filled,
        args.history_frames,
        args.previous_segments,
        args.max_predicted_triplets,
        args.include_phase_context,
    )
    if args.visual_input_mode == "none":
        return system_prompt, user_prompt, [], []
    return system_prompt, user_prompt, frame_indices, frame_paths


def send_request(
    args: argparse.Namespace,
    api_key: str | None,
    sample: dict[str, Any],
    system_prompt: str,
    user_prompt: str,
    frame_paths: list[str],
) -> dict[str, Any]:
    if args.visual_input_mode == "frames" and args.backend == "openrouter":
        return openrouter_chat_completion(
            sample=sample,
            model=args.model,
            api_key=api_key or "",
            base_url=args.base_url,
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            frame_paths=frame_paths,
            resize_max_side=args.resize_max_side,
            timeout=args.timeout,
            temperature=args.temperature,
            max_tokens=args.max_tokens,
            reasoning=args.reasoning,
        )
    sampling = dict(
        model=args.model,
        base_url=args.base_url,
        api_key=api_key,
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
    if args.visual_input_mode == "none":
        messages = text_only.build_text_messages(args.model, system_prompt, user_prompt)
        return text_only.vllm_chat_completion(messages=messages, **sampling)
    messages = frames_vllm.build_vllm_messages(
        model=args.model,
        mode="frames",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        frame_paths=frame_paths,
        video_path=None,
        resize_max_side=args.resize_max_side,
    )
    return frames_vllm.vllm_chat_completion(messages=messages, **sampling)


def make_default_output_path(spec: TextBlockSpec, args: argparse.Namespace) -> Path:
    timestamp = time.strftime("%Y%m%d_%H%M%S") + f"_{time.time_ns() % 1_000_000:06d}"
    mode_tag = "text_only" if args.visual_input_mode == "none" else "frames"
    history_frames = 0 if args.visual_input_mode == "none" else args.history_frames
    phase_tag = "with_phase" if args.include_phase_context else "no_phase"
    thinking_tag = "thinking" if args.enable_thinking else "no_thinking"
    reasoning_tag = "reasoning" if args.reasoning else "no_reasoning"
    sampling_tags = [f"t{args.temperature:g}", f"mt{args.max_tokens}"]
    for name, value in (
        ("tp", args.top_p),
        ("tk", args.top_k),
        ("mp", args.min_p),
        ("pp", args.presence_penalty),
        ("rp", args.repetition_penalty),
    ):
        if value is not None:
            sampling_tags.append(f"{name}{value:g}")
    prompt_tag = ""
    if args.custom_system_prompt:
        prompt_tag += f"_sp_{safe_name(args.system_prompt_file.stem)[:24]}"
    if args.custom_user_prompt:
        prompt_tag += f"_up_{safe_name(args.user_prompt_file.stem)[:24]}"
    return args.output_dir / (
        f"triplet_sap_{spec.file_tag}_{mode_tag}_{args.backend}_{safe_name(args.model)}_{args.dataset_tag}_"
        f"hf{history_frames}_hs{args.previous_segments}{spec.filename_tag(args)}_{phase_tag}_"
        f"{thinking_tag}_{reasoning_tag}{prompt_tag}_{'_'.join(sampling_tags)}_{timestamp}.jsonl"
    )


def check_output_name_lengths(output_path: Path, metrics_dir: Path) -> None:
    names = [
        output_path.name,
        matching_config_path(output_path).name,
        matching_metrics_path(output_path, metrics_dir).name,
    ]
    longest = max(names, key=len)
    if len(longest) > MAX_FILENAME_LENGTH:
        raise SystemExit(
            f"Output file name would be {len(longest)} characters (limit {MAX_FILENAME_LENGTH}): "
            f"{longest}\nPass a shorter --output path."
        )


def save_config(
    spec: TextBlockSpec,
    args: argparse.Namespace,
    output_path: Path,
    sample_count: int,
    system_template: str,
    user_template: str,
) -> Path:
    config = {
        "created_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
        "pipeline": f"{spec.kind}_stp",
        "text_block_kind": spec.kind,
        "text_block_placeholder": spec.placeholder,
        "backend": BACKEND_ROW_NAMES[args.backend],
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
        "history_frames": 0 if args.visual_input_mode == "none" else args.history_frames,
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
        **spec.config_extras(args),
    }
    path = matching_config_path(output_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return path


def run(spec: TextBlockSpec, args: argparse.Namespace) -> None:
    if args.previous_segments < 0:
        raise SystemExit("--previous-segments must be non-negative")
    if args.visual_input_mode not in spec.allowed_modes:
        raise SystemExit(f"--visual-input-mode must be one of {spec.allowed_modes}")
    default_url, default_key_env = BACKEND_DEFAULTS[args.backend]
    args.base_url = args.base_url or default_url
    args.api_key_env = args.api_key_env if args.api_key_env is not None else default_key_env
    if args.backend == "openrouter" and args.visual_input_mode == "frames":
        unsupported = [
            name for name in ("top_p", "top_k", "min_p", "presence_penalty", "repetition_penalty")
            if getattr(args, name) is not None
        ]
        if unsupported or args.enable_thinking:
            raise SystemExit(
                "OpenRouter frame requests follow run_triplet_sap_inference.py, which sends only "
                f"temperature and max_tokens; remove {unsupported + (['--enable-thinking'] if args.enable_thinking else [])}."
            )

    data = load_json(args.input_file)
    config = apply_benchmark_defaults(args, data)
    if args.include_phase_context and not bool(config.get("phase_context_available", True)):
        raise SystemExit("This benchmark has no phase labels; do not pass --include-phase-context.")
    args.dataset_tag = "rarp" if text_only.is_prostatd_benchmark(config) else "lc"
    spec.prepare(args, data)

    args.custom_system_prompt = args.system_prompt_file is not None
    args.custom_user_prompt = args.user_prompt_file is not None
    if args.system_prompt_file is None:
        args.system_prompt_file = spec.default_system_prompts.get((args.dataset_tag, args.visual_input_mode)) or (
            configured_prompt_path(config, "frames", "system") or frames_vllm.FRAME_SYSTEM_PROMPT
        )
    if args.user_prompt_file is None:
        args.user_prompt_file = spec.default_user_prompts[(args.dataset_tag, args.visual_input_mode)]
    system_template = read_text(args.system_prompt_file)
    user_template = read_text(args.user_prompt_file)
    token = "{" + spec.placeholder + "}"
    if user_template.count(token) != 1:
        raise SystemExit(f"{args.user_prompt_file} must contain {token} exactly once.")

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
        args.output = make_unique_output_path(make_default_output_path(spec, args), args.metrics_dir)
    elif not args.evaluate_only and not args.retry_failed:
        args.output = make_unique_output_path(args.output, args.metrics_dir)
    if not args.evaluate_only:
        check_output_name_lengths(args.output, args.metrics_dir)

    samples = data.get("samples", [])
    if not isinstance(samples, list):
        raise ValueError(f"Expected samples list in {args.input_file}")
    if args.phase:
        samples = [sample for sample in samples if sample["target_segment"].get("phase") == args.phase]
    if args.start:
        samples = samples[args.start :]
    if args.limit is not None:
        samples = samples[: args.limit]

    if args.build_only:
        print(f"Loaded {len(samples)} samples from {args.input_file}")
        print(f"Backend: {args.backend} ({args.base_url}) | visual input: {args.visual_input_mode}")
        print(f"System prompt file: {args.system_prompt_file}")
        print(f"User prompt file: {args.user_prompt_file}")
        print(f"Output would be: {args.output}")
        if samples:
            sample = samples[0]
            selected = (
                select_input_frames(sample, args.history_frames)[0] if args.visual_input_mode == "frames" else []
            )
            block, _ = spec.make_block(sample, args, selected)
            system_prompt, user_prompt, _, frame_paths = render_prompts(
                spec, args, sample, system_template, user_template, block
            )
            print(f"\n===== Example: {sample['sample_id']} ({len(frame_paths)} images) =====")
            print("----- SYSTEM -----")
            print(system_prompt)
            print("----- USER -----")
            print(user_prompt)
        return

    if retry_source_rows is not None:
        write_jsonl(args.output, retry_source_rows)
    if args.evaluate_only:
        metrics = compute_metrics(read_jsonl(args.output))
        print(json.dumps(metrics, indent=2, ensure_ascii=False))
        if args.save_metrics:
            print(f"Metrics saved to: {save_metrics(metrics, args.output, args.metrics_dir)}")
        return

    api_key = os.environ.get(args.api_key_env) if args.api_key_env else None
    if args.backend == "openrouter" and not api_key:
        raise SystemExit(f"Missing API key: set environment variable {args.api_key_env}")
    config_path = save_config(spec, args, args.output, len(samples), system_template, user_template)
    existing_rows = read_jsonl(args.output)
    existing_by_sample_id = {row.get("sample_id"): row for row in latest_rows_by_sample_id(existing_rows)}
    if args.retry_failed:
        to_run = [s for s in samples if needs_retry(existing_by_sample_id.get(s.get("sample_id"), {}))]
    else:
        to_run = [
            s for s in samples if not (args.skip_existing and s.get("sample_id") in existing_by_sample_id)
        ]
    print(f"Backend: {args.backend} ({args.base_url})")
    print(f"Visual input: {args.visual_input_mode} | text block: {spec.kind}")
    print(f"Samples loaded: {len(samples)}")
    print(f"Samples to run: {len(to_run)}")
    print(f"Output: {args.output}")
    print(f"Config: {config_path}")

    run_started = time.time()
    cumulative_cost = 0.0
    running_rows = list(existing_rows)
    history_frames_used = 0 if args.visual_input_mode == "none" else args.history_frames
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
            "prediction_point_used": sample["target_segment"]["start_frame"],
            "sampling": sample.get("sampling", {}),
            "model": args.model,
            "reasoning_enabled": args.reasoning,
            "thinking_enabled": args.enable_thinking,
            "backend": BACKEND_ROW_NAMES[args.backend],
            "visual_input_mode": args.visual_input_mode,
            "history_frames_used": history_frames_used,
            "input_video_path_used": None,
            "text_block_kind": spec.kind,
        }
        try:
            selected = (
                select_input_frames(sample, args.history_frames)[0] if args.visual_input_mode == "frames" else []
            )
            block, extras = spec.make_block(sample, args, selected)
            system_prompt, user_prompt, frame_indices, frame_paths = render_prompts(
                spec, args, sample, system_template, user_template, block
            )
            response = send_request(args, api_key, sample, system_prompt, user_prompt, frame_paths)
            response_text = extract_response_text(response)
            pred_triplets, pred_components, parsed, parse_error = parse_prediction(
                response_text, args.max_predicted_triplets
            )
            row = {
                **row_base,
                **extras,
                "text_block": block,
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
                "cost_usd": response_cost_usd(response),
                "latency_seconds": time.time() - started,
                "error": None,
            }
        except Exception as exc:
            row = {
                **row_base,
                "text_block": None,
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
        if row["cost_usd"] is not None:
            cumulative_cost += float(row["cost_usd"])
        exact = set(row["pred_triplets"]) == set(row["target_triplets"])
        any_hit = bool(set(row["pred_triplets"]) & set(row["target_triplets"]))
        running_metrics = compute_metrics(running_rows)
        eta_seconds = ((time.time() - run_started) / index) * (len(to_run) - index)
        cost_text = f", run_cost=${cumulative_cost:.4f}" if args.backend == "openrouter" else ""
        print(
            f"[{index}/{len(to_run)}] {sample['sample_id']}: "
            f"target={row['target_triplets']}, pred={row['pred_triplets']}, "
            f"exact={exact}, any_hit={any_hit}, time={row['latency_seconds']:.1f}s{cost_text}, "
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


def build_parser(spec: TextBlockSpec) -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(allow_abbrev=False, description=spec.description, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--input-file", type=Path, required=True)
    parser.add_argument("--visual-input-mode", choices=spec.allowed_modes, default=spec.allowed_modes[0],
                        help="none: text only (the block replaces the frames); frames: block plus the frames.")
    parser.add_argument("--backend", choices=("vllm", "openrouter"), default="vllm")
    parser.add_argument("--model", required=True)
    parser.add_argument("--base-url", default=None, help="Default: local vLLM, or OpenRouter with --backend openrouter.")
    parser.add_argument("--api-key-env", default=None, help="Default: VLLM_API_KEY, or OPENROUTER_API_KEY.")
    parser.add_argument("--system-prompt-file", type=Path, default=None,
                        help="Default: the new no-image system prompt in mode none; the main system prompt in mode frames.")
    parser.add_argument("--user-prompt-file", type=Path, default=None,
                        help="Default: the new LC or ProstaTD template that contains the block placeholder.")
    parser.add_argument("--history-frames", type=int, default=8, help="Images sent in frames mode.")
    parser.add_argument("--previous-segments", type=int, default=4)
    parser.add_argument("--include-phase-context", action=argparse.BooleanOptionalAction, default=None,
                        help="Include the phase at t-1 (default: on for LC, off for ProstaTD).")
    parser.add_argument("--max-predicted-triplets", type=int, default=None)
    parser.add_argument("--reasoning", action="store_true")
    parser.add_argument("--enable-thinking", action=argparse.BooleanOptionalAction, default=False,
                        help="Qwen/Hulu-Med chat-template thinking (vLLM only); disabled by default.")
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
    parser.add_argument("--retry-failed", action="store_true",
                        help="Retry rows with an API/parse error or no valid triplet; requires --output.")
    parser.add_argument("--retry-from", type=Path, default=None,
                        help="Copy an existing JSONL into a new timestamped file and retry failed/missing IDs.")
    parser.add_argument("--build-only", action="store_true",
                        help="Print the rendered prompts of the first selected sample; no requests or file writes.")
    parser.add_argument("--evaluate-only", action="store_true")
    parser.add_argument("--output", type=Path, default=None)
    parser.add_argument("--output-dir", type=Path, default=Path("results"))
    parser.add_argument("--metrics-dir", type=Path, default=Path("results"))
    parser.add_argument("--save-metrics", action=argparse.BooleanOptionalAction, default=True)
    spec.add_arguments(parser)
    return parser
