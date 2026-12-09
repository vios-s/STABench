from __future__ import annotations

import argparse
import base64
from collections import Counter, defaultdict
from datetime import datetime
import io
import json
import os
from pathlib import Path
import re
import time
from typing import Any

import requests
from PIL import Image


INSTRUMENT_LABELS = ["grasper", "bipolar", "hook", "scissors", "clipper", "irrigator"]
VERB_LABELS = [
    "grasp",
    "retract",
    "dissect",
    "coagulate",
    "clip",
    "cut",
    "aspirate",
    "irrigate",
    "pack",
]
TARGET_LABELS = [
    "gallbladder",
    "cystic_plate",
    "cystic_duct",
    "cystic_artery",
    "cystic_pedicle",
    "blood_vessel",
    "fluid",
    "abdominal_wall_cavity",
    "liver",
    "adhesion",
    "omentum",
    "peritoneum",
    "gut",
    "specimen_bag",
]

DEFAULT_MAX_PREDICTED_TRIPLETS = 3
DEFAULT_INPUT_FILE = Path(
    "data/stabench_lc.json"
)
DEFAULT_SYSTEM_PROMPT = Path("prompts/triplet_sap_system_prompt.txt")
DEFAULT_USER_PROMPT = Path("prompts/triplet_sap_user_prompt.txt")
REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
MANDATORY_REASONING_PREFIXES = ("google/gemini-3",)
MODELS_NEEDING_PROVIDER_PIN = {"google/gemini-3.5-flash": "google-vertex"}


def safe_name(value: str) -> str:
    value = value.strip().lower()
    value = re.sub(r"[^a-z0-9._-]+", "_", value)
    return value.strip("._-") or "model"


def load_json(path: Path) -> dict[str, Any]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object: {path}")
    return data


def benchmark_config(data: dict[str, Any]) -> dict[str, Any]:
    config = data.get("config", {})
    return config if isinstance(config, dict) else {}


def configure_label_vocabulary(data: dict[str, Any]) -> None:
    vocabulary = benchmark_config(data).get("label_vocabulary")
    if not isinstance(vocabulary, dict):
        return
    for key, destination in (
        ("instruments", INSTRUMENT_LABELS),
        ("verbs", VERB_LABELS),
        ("targets", TARGET_LABELS),
    ):
        values = vocabulary.get(key)
        if not isinstance(values, list) or not values or not all(isinstance(value, str) for value in values):
            raise ValueError(f"Benchmark label_vocabulary.{key} must be a non-empty list of strings.")
        destination[:] = list(values)


def apply_benchmark_defaults(args: argparse.Namespace, data: dict[str, Any]) -> dict[str, Any]:
    config = benchmark_config(data)
    configure_label_vocabulary(data)
    if args.max_predicted_triplets is None:
        value = config.get("max_predicted_triplets", DEFAULT_MAX_PREDICTED_TRIPLETS)
        try:
            args.max_predicted_triplets = int(value)
        except (TypeError, ValueError) as exc:
            raise ValueError("Benchmark max_predicted_triplets must be an integer.") from exc
    if args.max_predicted_triplets < 1:
        raise ValueError("--max-predicted-triplets must be positive.")
    if args.include_phase_context is None:
        args.include_phase_context = bool(config.get("phase_context_available", True))
    return config


def configured_prompt_path(config: dict[str, Any], mode: str, kind: str) -> Path | None:
    prompt_files = config.get("prompt_files")
    if not isinstance(prompt_files, dict):
        return None
    value = prompt_files.get(f"{mode}_{kind}")
    return Path(value) if isinstance(value, str) and value else None


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def make_default_output_path(
    model: str, sample_file: Path, reasoning: bool, output_dir: Path, reasoning_effort: str | None = None
) -> Path:
    timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    if reasoning_effort is not None:
        reasoning_tag = f"reasoning_{reasoning_effort}"
    else:
        reasoning_tag = "reasoning" if reasoning else "no_reasoning"
    sample_tag = safe_name(sample_file.stem)
    return output_dir / f"triplet_sap_{safe_name(model)}_{sample_tag}_{reasoning_tag}_{timestamp}.jsonl"


def matching_config_path(output_path: Path) -> Path:
    return output_path.with_name(f"{output_path.stem}_config.json")


def matching_metrics_path(output_path: Path, metrics_dir: Path) -> Path:
    return metrics_dir / f"{output_path.stem}_metrics.json"


def make_unique_output_path(output_path: Path, metrics_dir: Path) -> Path:
    candidate = output_path
    suffix = 1
    while (
        candidate.exists()
        or matching_config_path(candidate).exists()
        or matching_metrics_path(candidate, metrics_dir).exists()
    ):
        candidate = output_path.with_name(f"{output_path.stem}_{suffix:02d}{output_path.suffix}")
        suffix += 1
    return candidate


def response_usage(response: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(response, dict):
        return {}
    usage = response.get("usage")
    return usage if isinstance(usage, dict) else {}


def response_cost_usd(response: dict[str, Any] | None) -> float | None:
    cost = response_usage(response).get("cost")
    try:
        return float(cost) if cost is not None else None
    except (TypeError, ValueError):
        return None


def row_cost_usd(row: dict[str, Any]) -> float | None:
    cost = row.get("cost_usd")
    try:
        return float(cost) if cost is not None else response_cost_usd(row.get("raw_response"))
    except (TypeError, ValueError):
        return response_cost_usd(row.get("raw_response"))


def format_duration(seconds: float) -> str:
    seconds = max(0, round(seconds))
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours}h{minutes:02d}m"
    if minutes:
        return f"{minutes}m{secs:02d}s"
    return f"{secs}s"


def resize_image_bytes(path: Path, max_side: int | None = None, jpeg_quality: int = 90) -> tuple[bytes, str]:
    if max_side is None:
        with Image.open(path) as img:
            mime = Image.MIME.get(img.format)
        if mime not in {"image/jpeg", "image/png"}:
            raise ValueError(f"Unsupported input image format for {path}: {mime or 'unknown'}")
        return path.read_bytes(), mime
    with Image.open(path) as img:
        img = img.convert("RGB")
        img.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
        return buf.getvalue(), "image/jpeg"


def image_to_data_url(path: Path, max_side: int | None = None) -> str:
    content, mime = resize_image_bytes(path, max_side=max_side)
    encoded = base64.b64encode(content).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def normalize_label(value: Any, allowed: list[str], aliases: dict[str, str] | None = None) -> str | None:
    if value is None:
        return None
    aliases = aliases or {}
    text = str(value).strip().casefold()
    text = text.replace("-", "_").replace(" ", "_")
    text = re.sub(r"_+", "_", text)
    allowed_set = set(allowed)
    if text in aliases and aliases[text] in allowed_set:
        text = aliases[text]
    if text in allowed_set:
        return text
    return None


def normalize_triplet_obj(value: Any) -> dict[str, str] | None:
    if isinstance(value, str):
        parts = [part.strip() for part in value.split(",")]
        if len(parts) != 3:
            return None
        value = {"instrument": parts[0], "verb": parts[1], "target": parts[2]}
    if not isinstance(value, dict):
        return None
    instrument = normalize_label(
        value.get("instrument") or value.get("tool"),
        INSTRUMENT_LABELS,
        aliases={"grasper_forceps": "grasper"},
    )
    verb = normalize_label(
        value.get("verb") or value.get("action"),
        VERB_LABELS,
        aliases={
            "dissection": "dissect",
            "retraction": "retract",
            "clipping": "clip",
            "coagulation": "coagulate",
            "aspiration": "aspirate",
            "irrigation": "irrigate",
            "packaging": "pack",
        },
    )
    target = normalize_label(
        value.get("target"),
        TARGET_LABELS,
        aliases={"cystic_plate_area": "cystic_plate", "specimen_bag_bag": "specimen_bag"},
    )
    if not instrument or not verb or not target:
        return None
    return {"instrument": instrument, "verb": verb, "target": target}


def triplet_to_str(triplet: dict[str, str]) -> str:
    return f"{triplet['instrument']},{triplet['verb']},{triplet['target']}"


def sample_target_triplets(sample: dict[str, Any]) -> list[str]:
    return list(sample["target_segment"]["triplets"])


def format_previous_segments(sample: dict[str, Any], previous_segment_count: int) -> str:
    previous = select_previous_segments(sample, previous_segment_count)
    if not previous:
        return "None"
    lines = []
    for idx, segment in enumerate(previous, start=1):
        triplets = " + ".join(segment.get("triplets", []))
        lines.append(
            f"{idx}. frames {segment['start_frame']}-{segment['end_frame']}: {triplets}"
        )
    return "\n".join(lines)


def select_previous_segments(sample: dict[str, Any], previous_segment_count: int) -> list[dict[str, Any]]:
    if previous_segment_count <= 0:
        return []
    return list(sample["input"].get("previous_segments", [])[-previous_segment_count:])


def structured_context_clause(include_phase_context: bool, previous_segment_count: int) -> str:
    if previous_segment_count > 0:
        return " and the structured surgical workflow history"
    if include_phase_context:
        return " and the surgical phase context"
    return ""


def structured_user_context_clause(include_phase_context: bool, previous_segment_count: int) -> str:
    if previous_segment_count > 0:
        return " together with the structured surgical workflow history"
    if include_phase_context:
        return " together with the surgical phase context"
    return ""


def select_input_frames(sample: dict[str, Any], history_frames: int) -> tuple[list[int], list[str]]:
    indices = list(sample["input"]["frame_indices"])
    paths = list(sample["input"]["frame_paths"])
    if history_frames > len(indices):
        raise ValueError(
            f"Requested {history_frames} input frames, but sample only stores {len(indices)}. "
            "Regenerate the sample file with a larger history-frame setting."
        )
    return indices[-history_frames:], paths[-history_frames:]


def build_prompts(
    sample: dict[str, Any],
    system_template: str,
    user_template: str,
    history_frames: int,
    previous_segment_count: int,
    max_predicted_triplets: int,
    include_phase_context: bool = True,
) -> tuple[str, str, list[int], list[str]]:
    frame_indices, frame_paths = select_input_frames(sample, history_frames)
    frame_list = ", ".join(
        f"Frame {idx + 1}=t{frame_id}" for idx, frame_id in enumerate(frame_indices)
    )
    system_prompt = system_template.format(
        instrument_labels=", ".join(INSTRUMENT_LABELS),
        verb_labels=", ".join(VERB_LABELS),
        target_labels=", ".join(TARGET_LABELS),
        max_predicted_triplets=max_predicted_triplets,
        workflow_context_clause=structured_context_clause(
            include_phase_context, previous_segment_count
        ),
        phase_context_instruction=(
            "- the surgical phase at the final input frame (t-1),\n"
            if include_phase_context
            else ""
        ),
        previous_segments_instruction=(
            "- previous completed triplet segments,\n" if previous_segment_count > 0 else ""
        ),
    )
    user_prompt = user_template.format(
        workflow_context_clause=structured_user_context_clause(
            include_phase_context, previous_segment_count
        ),
        phase_context_block=(
            "Surgical phase at the final input frame (t-1):\n"
            f"{phase_context_at_last_input_frame(sample)}\n\n"
            if include_phase_context
            else ""
        ),
        previous_segments_block=(
            "Previously completed segments occurring before the visual input window "
            "(i.e., the earliest input frame), ordered from oldest to newest:\n"
            f"{format_previous_segments(sample, previous_segment_count)}\n\n"
            if previous_segment_count > 0
            else ""
        ),
        frame_list=frame_list,
    ).rstrip("\n")
    return system_prompt, user_prompt, frame_indices, frame_paths


def phase_context_at_last_input_frame(sample: dict[str, Any]) -> str:
    value = sample.get("input", {}).get("last_input_frame_phase")
    if isinstance(value, list):
        phases = [str(phase) for phase in value if str(phase)]
        if phases:
            return ", ".join(phases)
    if isinstance(value, str) and value:
        return value

    return "unknown"


def openrouter_chat_completion(
    *,
    sample: dict[str, Any],
    model: str,
    api_key: str,
    base_url: str,
    system_prompt: str,
    user_prompt: str,
    frame_paths: list[str],
    resize_max_side: int | None,
    timeout: int,
    temperature: float,
    max_tokens: int,
    reasoning: bool,
    reasoning_effort: str | None = None,
    provider_only: list[str] | None = None,
) -> dict[str, Any]:
    content: list[dict[str, Any]] = [{"type": "text", "text": user_prompt}]
    for path_str in frame_paths:
        content.append(
            {
                "type": "image_url",
                "image_url": {"url": image_to_data_url(Path(path_str), max_side=resize_max_side)},
            }
        )
    payload: dict[str, Any] = {
        "model": model,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": content},
        ],
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if reasoning:
        payload["reasoning"] = {"enabled": True}
    if reasoning_effort is not None:
        payload["reasoning"] = {"effort": reasoning_effort}
    if provider_only:
        payload["provider"] = {"only": list(provider_only), "allow_fallbacks": False}
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://github.com/vios-s/STABench",
        "X-Title": "STABench",
    }
    response = requests.post(base_url, headers=headers, data=json.dumps(payload), timeout=timeout)
    try:
        body = response.json()
    except ValueError:
        body = {"raw_text": response.text}
    if response.status_code >= 400:
        raise RuntimeError(f"OpenRouter error {response.status_code}: {body}")
    return body


def extract_response_text(response: dict[str, Any]) -> str:
    choices = response.get("choices")
    if not isinstance(choices, list) or not choices:
        return ""
    message = choices[0].get("message", {})
    content = message.get("content", "")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        return "\n".join(item.get("text", "") for item in content if isinstance(item, dict))
    return str(content)


def parse_json_object(text: str) -> dict[str, Any] | None:
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        pass
    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    if not match:
        return None
    try:
        parsed = json.loads(match.group(0))
    except json.JSONDecodeError:
        return None
    return parsed if isinstance(parsed, dict) else None


def parse_prediction(response_text: str, max_predicted_triplets: int) -> tuple[list[str], list[dict[str, str]], dict[str, Any] | None, str | None]:
    parsed = parse_json_object(response_text)
    if parsed is None:
        return [], [], None, "no_valid_json_object"

    raw_triplets = parsed.get("triplets")
    if raw_triplets is None:
        raw_triplets = parsed.get("predicted_triplets") or parsed.get("prediction")
    if isinstance(raw_triplets, dict):
        raw_triplets = [raw_triplets]
    if not isinstance(raw_triplets, list):
        return [], [], parsed, "missing_triplets_list"

    components: list[dict[str, str]] = []
    labels: list[str] = []
    seen: set[str] = set()
    for item in raw_triplets[:max_predicted_triplets]:
        normalized = normalize_triplet_obj(item)
        if normalized is None:
            continue
        label = triplet_to_str(normalized)
        if label in seen:
            continue
        seen.add(label)
        components.append(normalized)
        labels.append(label)
    error = None if labels else "no_valid_triplets_after_normalization"
    return labels, components, parsed, error


def read_jsonl(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    rows: list[dict[str, Any]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def append_jsonl(path: Path, row: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def write_jsonl(path: Path, rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for row in rows:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def latest_rows_by_sample_id(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    latest: dict[str, dict[str, Any]] = {}
    for row in rows:
        sample_id = row.get("sample_id")
        if isinstance(sample_id, str):
            latest[sample_id] = row
    return list(latest.values())


def needs_retry(row: dict[str, Any]) -> bool:
    return bool(row.get("error") or row.get("parse_error") or not row.get("pred_triplets"))


def f1_from_counts(tp: int, fp: int, fn: int) -> dict[str, float]:
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {"precision": precision, "recall": recall, "f1": f1}


def component_values(triplets: set[str], component_idx: int) -> set[str]:
    values = set()
    for triplet in triplets:
        parts = triplet.split(",")
        if len(parts) == 3:
            values.add(parts[component_idx])
    return values


def compute_metrics(rows: list[dict[str, Any]]) -> dict[str, Any]:
    rows = latest_rows_by_sample_id(rows)
    total = len(rows)
    exact = 0
    any_triplet_hits = 0
    valid = 0
    sample_triplet_f1s = []
    triplet_tp = triplet_fp = triplet_fn = 0
    hit_counts_by_target_size: dict[int, Counter[str]] = defaultdict(Counter)
    component_scores = {
        "instrument": {"tp": 0, "fp": 0, "fn": 0},
        "verb": {"tp": 0, "fp": 0, "fn": 0},
        "target": {"tp": 0, "fp": 0, "fn": 0},
    }

    for row in rows:
        gt = set(row.get("target_triplets", []))
        pred = set(row.get("pred_triplets", []))
        if pred:
            valid += 1
        if pred == gt:
            exact += 1
        tp = len(gt & pred)
        target_size = len(gt)
        hit_counts_by_target_size[target_size]["total"] += 1
        if tp:
            any_triplet_hits += 1
            hit_counts_by_target_size[target_size]["hits"] += 1
        fp = len(pred - gt)
        fn = len(gt - pred)
        triplet_tp += tp
        triplet_fp += fp
        triplet_fn += fn
        sample_triplet_f1s.append(f1_from_counts(tp, fp, fn)["f1"])
        for name, idx in (("instrument", 0), ("verb", 1), ("target", 2)):
            gt_values = component_values(gt, idx)
            pred_values = component_values(pred, idx)
            component_scores[name]["tp"] += len(gt_values & pred_values)
            component_scores[name]["fp"] += len(pred_values - gt_values)
            component_scores[name]["fn"] += len(gt_values - pred_values)

    costs = [cost for row in rows if (cost := row_cost_usd(row)) is not None]
    latencies = [float(row["latency_seconds"]) for row in rows if row.get("latency_seconds") is not None]
    metrics: dict[str, Any] = {
        "total_rows": total,
        "valid_predictions": valid,
        "invalid_predictions": total - valid,
        "triplet_exact_match_accuracy": exact / total if total else 0.0,
        "any_triplet_hit_rate": any_triplet_hits / total if total else 0.0,
        "any_triplet_hit_rate_by_unique_target_triplet_count": {
            str(size): {
                "samples": counts["total"],
                "hits": counts["hits"],
                "hit_rate": counts["hits"] / counts["total"] if counts["total"] else 0.0,
            }
            for size, counts in sorted(hit_counts_by_target_size.items())
        },
        "sample_macro_triplet_set_f1": sum(sample_triplet_f1s) / total if total else 0.0,
        "micro_triplet_set": f1_from_counts(triplet_tp, triplet_fp, triplet_fn),
        "prediction_triplet_count_distribution": dict(Counter(len(row.get("pred_triplets", [])) for row in rows)),
        "target_triplet_count_distribution": dict(Counter(len(row.get("target_triplets", [])) for row in rows)),
        "cost_usd": {
            "known_cost_rows": len(costs),
            "total": sum(costs),
            "mean_per_sample": sum(costs) / len(costs) if costs else 0.0,
        },
        "latency_seconds": {
            "measured_rows": len(latencies),
            "total": sum(latencies),
            "mean_per_sample": sum(latencies) / len(latencies) if latencies else 0.0,
        },
    }
    for name, values in component_scores.items():
        metrics[f"micro_{name}"] = f1_from_counts(values["tp"], values["fp"], values["fn"])
    return metrics


def save_metrics(metrics: dict[str, Any], output_path: Path, metrics_dir: Path) -> Path:
    metrics_path = matching_metrics_path(output_path, metrics_dir)
    metrics_path.parent.mkdir(parents=True, exist_ok=True)
    with metrics_path.open("w", encoding="utf-8") as f:
        json.dump(metrics, f, indent=2, ensure_ascii=False)
        f.write("\n")
    return metrics_path


def save_config(args: argparse.Namespace, output_path: Path, sample_count: int, system_template: str, user_template: str) -> Path:
    config = {
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "model": args.model,
        "reasoning_enabled": args.reasoning,
        "reasoning_effort": args.reasoning_effort,
        "provider_only": args.provider_only,
        "provider_allow_fallbacks": False if args.provider_only else None,
        "runner": "stabench/run_triplet_sap_inference_reasoning_effort.py",
        "sample_file": str(args.input_file),
        "sample_count": sample_count,
        "output": str(output_path),
        "config_output": str(matching_config_path(output_path)),
        "metrics_output": str(matching_metrics_path(output_path, args.metrics_dir)),
        "base_url": args.base_url,
        "api_key_env": args.api_key_env,
        "history_frames": args.history_frames,
        "previous_segments": args.previous_segments,
        "phase_context_included": args.include_phase_context,
        "phase_context_source": "last_input_frame_phase (t-1)" if args.include_phase_context else None,
        "max_predicted_triplets": args.max_predicted_triplets,
        "null_labels_excluded_from_prediction_vocabulary": True,
        "temperature": args.temperature,
        "max_tokens": args.max_tokens,
        "resize_max_side": args.resize_max_side,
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
    with path.open("w", encoding="utf-8") as f:
        json.dump(config, f, indent=2, ensure_ascii=False)
        f.write("\n")
    return path


def run(args: argparse.Namespace) -> None:
    if args.previous_segments < 0:
        raise SystemExit("--previous-segments must be non-negative")
    if args.reasoning and args.reasoning_effort is not None:
        raise SystemExit("Use either --reasoning or --reasoning-effort, not both.")
    if args.reasoning_effort == "none" and args.model.startswith(MANDATORY_REASONING_PREFIXES):
        raise SystemExit(
            f"{args.model} has mandatory reasoning on OpenRouter and rejects effort 'none'; "
            "use --reasoning-effort minimal."
        )
    pin = MODELS_NEEDING_PROVIDER_PIN.get(args.model)
    if pin is not None and (args.provider_only or []) != [pin]:
        raise SystemExit(
            f"{args.model} must be pinned with --provider-only {pin}: other providers route it to a newer model."
        )
    if not args.evaluate_only and args.reasoning_effort is None:
        print("Warning: no --reasoning-effort given; the provider default applies (as in the original runner).")
    retry_source_rows: list[dict[str, Any]] | None = None
    if args.retry_from is not None:
        if not args.retry_from.exists():
            raise SystemExit(f"Retry source does not exist: {args.retry_from}")
        source_config_path = matching_config_path(args.retry_from)
        if not source_config_path.exists():
            raise SystemExit(f"Retry source has no config file: {source_config_path}")
        source_config = load_json(source_config_path)
        for key, current in (
            ("model", args.model),
            ("reasoning_effort", args.reasoning_effort),
            ("provider_only", args.provider_only),
        ):
            if source_config.get(key) != current:
                raise SystemExit(
                    f"{args.retry_from} was made with {key}={source_config.get(key)!r}, "
                    f"but this run uses {key}={current!r}. Refusing to mix them in one file."
                )
        args.retry_failed = True
        retry_source_rows = read_jsonl(args.retry_from)
        if args.output is None:
            timestamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
            retry_base = args.retry_from.with_name(
                f"{args.retry_from.stem}_retry_{timestamp}{args.retry_from.suffix}"
            )
            args.output = make_unique_output_path(retry_base, args.metrics_dir)

    if args.retry_failed and args.output is None:
        raise SystemExit("--retry-failed requires --output, or use --retry-from with an existing JSONL result file")

    if args.output is None:
        if args.evaluate_only:
            raise SystemExit("--output is required with --evaluate-only")
        args.output = make_unique_output_path(
            make_default_output_path(
                args.model, args.input_file, args.reasoning, args.output_dir, args.reasoning_effort
            ),
            args.metrics_dir,
        )
    elif not args.evaluate_only and not args.retry_failed:
        args.output = make_unique_output_path(args.output, args.metrics_dir)

    if retry_source_rows is not None:
        write_jsonl(args.output, retry_source_rows)

    if args.evaluate_only:
        rows = read_jsonl(args.output)
        metrics = compute_metrics(rows)
        print(json.dumps(metrics, indent=2, ensure_ascii=False))
        if args.save_metrics:
            print(f"Metrics saved to: {save_metrics(metrics, args.output, args.metrics_dir)}")
        return

    data = load_json(args.input_file)
    config = apply_benchmark_defaults(args, data)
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
        args.system_prompt_file = configured_prompt_path(config, "frames", "system") or DEFAULT_SYSTEM_PROMPT
    if args.user_prompt_file is None:
        args.user_prompt_file = configured_prompt_path(config, "frames", "user") or DEFAULT_USER_PROMPT
    system_template = read_text(args.system_prompt_file)
    user_template = read_text(args.user_prompt_file)
    if args.build_only:
        print(f"Loaded {len(samples)} samples from {args.input_file}")
        return

    api_key = os.environ.get(args.api_key_env)
    if not api_key:
        raise SystemExit(f"Missing API key: set environment variable {args.api_key_env}")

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
        existing = set(existing_by_sample_id)
        to_run = [sample for sample in samples if not (args.skip_existing and sample.get("sample_id") in existing)]
    print(f"Samples loaded: {len(samples)}")
    print(f"Samples to run: {len(to_run)}")
    print(f"Output: {args.output}")
    print(f"Config: {config_path}")

    run_started = time.time()
    cumulative_cost_usd = 0.0
    running_rows = list(existing_rows)
    for idx, sample in enumerate(to_run, start=1):
        started = time.time()
        row_base: dict[str, Any] = {
            "sample_id": sample["sample_id"],
            "source_segment_index": sample["source_segment_index"],
            "video_segment_index": sample["video_segment_index"],
            "video": sample["video"],
            "target_segment": sample["target_segment"],
            "target_triplets": sample_target_triplets(sample),
            "input_context": sample["input"],
            "phase_context_used": (
                phase_context_at_last_input_frame(sample) if args.include_phase_context else None
            ),
            "sampling": sample.get("sampling", {}),
            "model": args.model,
            "reasoning_enabled": args.reasoning,
            "reasoning_effort": args.reasoning_effort,
            "provider_only": args.provider_only,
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
            response = openrouter_chat_completion(
                sample=sample,
                model=args.model,
                api_key=api_key,
                base_url=args.base_url,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                frame_paths=frame_paths,
                resize_max_side=args.resize_max_side,
                timeout=args.timeout,
                temperature=args.temperature,
                max_tokens=args.max_tokens,
                reasoning=args.reasoning,
                reasoning_effort=args.reasoning_effort,
                provider_only=args.provider_only,
            )
            response_text = extract_response_text(response)
            pred_triplets, pred_components, parsed, parse_error = parse_prediction(
                response_text, args.max_predicted_triplets
            )
            cost_usd = response_cost_usd(response)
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
                "cost_usd": cost_usd,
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
        if row["cost_usd"] is not None:
            cumulative_cost_usd += float(row["cost_usd"])
        correct = set(row["pred_triplets"]) == set(row["target_triplets"])
        any_hit = bool(set(row["pred_triplets"]) & set(row["target_triplets"]))
        running_metrics = compute_metrics(running_rows)
        elapsed_per_sample = row["latency_seconds"]
        mean_elapsed = (time.time() - run_started) / idx
        eta_seconds = mean_elapsed * (len(to_run) - idx)
        cost_text = "n/a" if row["cost_usd"] is None else f"${row['cost_usd']:.6f}"
        reasoning_tokens = (row["usage"].get("completion_tokens_details") or {}).get("reasoning_tokens")
        provider = (row["raw_response"] or {}).get("provider")
        print(
            f"    provider={provider}, reasoning_tokens={reasoning_tokens}, "
            f"completion_tokens={row['usage'].get('completion_tokens')}"
        )
        print(
            f"[{idx}/{len(to_run)}] {sample['sample_id']}: "
            f"target={row['target_triplets']}, pred={row['pred_triplets']}, "
            f"exact={correct}, any_hit={any_hit}, cost={cost_text}, run_cost=${cumulative_cost_usd:.6f}, "
            f"time={elapsed_per_sample:.1f}s, eta={format_duration(eta_seconds)}, "
            f"running_exact={running_metrics['triplet_exact_match_accuracy']:.3f}, "
            f"running_any_hit={running_metrics['any_triplet_hit_rate']:.3f}, "
            f"error={row['error'] or row['parse_error']}"
        )
        if args.sleep > 0:
            time.sleep(args.sleep)

    rows = read_jsonl(args.output)
    metrics = compute_metrics(rows)
    print(json.dumps(metrics, indent=2, ensure_ascii=False))
    if args.save_metrics:
        print(f"Metrics saved to: {save_metrics(metrics, args.output, args.metrics_dir)}")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(allow_abbrev=False, description=__doc__)
    parser.add_argument(
        "--input-file",
        type=Path,
        default=DEFAULT_INPUT_FILE,
        help="Experiment-input segment JSON.",
    )
    parser.add_argument("--model", default="openai/gpt-5.6-sol", help="OpenRouter model id.")
    parser.add_argument("--base-url", default="https://openrouter.ai/api/v1/chat/completions")
    parser.add_argument("--api-key-env", default="OPENROUTER_API_KEY")
    parser.add_argument("--system-prompt-file", type=Path, default=None)
    parser.add_argument("--user-prompt-file", type=Path, default=None)
    parser.add_argument("--history-frames", type=int, default=8, help="Use the last N stored input frames.")
    parser.add_argument("--previous-segments", type=int, default=4, help="Use the last K stored previous segments.")
    parser.add_argument(
        "--include-phase-context",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="Include the phase of the final input frame (t-1) in the prompt.",
    )
    parser.add_argument(
        "--max-predicted-triplets",
        type=int,
        default=None,
        help="Maximum output triplets. Defaults to the benchmark recommendation, or 3 for CholecT50.",
    )
    parser.add_argument("--reasoning", action="store_true", help="Enable OpenRouter reasoning field.")
    parser.add_argument(
        "--reasoning-effort",
        choices=REASONING_EFFORTS,
        default=None,
        help='Send "reasoning": {"effort": E}. none = reasoning off (GPT-5.6); minimal = lowest for Gemini 3.x.',
    )
    parser.add_argument(
        "--provider-only",
        nargs="+",
        default=None,
        help="Only use these OpenRouter provider slugs, with no fallback (e.g. google-vertex).",
    )
    parser.add_argument("--temperature", type=float, default=0.0)
    parser.add_argument("--max-tokens", type=int, default=4096)
    parser.add_argument("--resize-max-side", type=int, default=None)
    parser.add_argument("--timeout", type=int, default=120)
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
        help="Create a timestamped retry result from this existing JSONL, preserving prior rows and retrying failed IDs.",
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
