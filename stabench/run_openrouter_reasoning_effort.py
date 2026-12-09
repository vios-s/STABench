from __future__ import annotations

import argparse
import atexit
import importlib
import json
import os
from pathlib import Path
import re
import sys
import time
from typing import Any

import requests

REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"]
OPENROUTER_PREFIX = "https://openrouter.ai/"
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
LOG_FILE = Path("results/openrouter_reasoning_effort_runs.jsonl")
DRY_FLAGS = {"--build-only", "--evaluate-only"}
RUNNERS = {
    "run_triplet_sap_text_only_vllm_inference.py": "text_only",
    "run_triplet_sap_gt_state_inference.py": "text_block",
    "run_triplet_sap_caption_inference.py": "text_block",
    "run_frame_captioning.py": "captioning",
}


def option_value(args: list[str], name: str) -> str | None:
    for idx, arg in enumerate(args):
        if arg == name and idx + 1 < len(args):
            return args[idx + 1]
        if arg.startswith(name + "="):
            return arg.split("=", 1)[1]
    return None


def install_effort(effort: str) -> dict[str, Any]:
    original_post = requests.post
    state: dict[str, Any] = {"requests_with_effort": 0, "output": None}

    def post_with_effort(url: Any, *args: Any, **kwargs: Any) -> Any:
        if not str(url).startswith(OPENROUTER_PREFIX):
            raise SystemExit(
                f"Refusing to send a request to {url}: this wrapper only adds the reasoning effort "
                "to OpenRouter requests. Pass the OpenRouter URL or backend to the runner."
            )
        if isinstance(kwargs.get("data"), (str, bytes)):
            payload = json.loads(kwargs["data"])
            body_key = "data"
        elif isinstance(kwargs.get("json"), dict):
            payload = dict(kwargs["json"])
            body_key = "json"
        else:
            raise SystemExit("Unexpected request format: expected a JSON body in data= or json=.")
        if "reasoning" in payload:
            raise SystemExit(
                f'The runner already sends "reasoning": {payload["reasoning"]}; remove its --reasoning flag.'
            )
        payload["reasoning"] = {"effort": effort}
        kwargs[body_key] = json.dumps(payload) if body_key == "data" else payload
        state["requests_with_effort"] += 1
        return original_post(url, *args, **kwargs)

    requests.post = post_with_effort
    return state


def retag(path: Path, old: str, new: str) -> Path:
    if path.name.count(old) != 1:
        raise SystemExit(f'Cannot tag the reasoning effort: expected one "{old}" in {path.name}.')
    return path.with_name(path.name.replace(old, new))


def append_log(entry: dict[str, Any]) -> None:
    LOG_FILE.parent.mkdir(parents=True, exist_ok=True)
    with LOG_FILE.open("a", encoding="utf-8") as handle:
        handle.write(json.dumps(entry, ensure_ascii=False) + "\n")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--reasoning-effort", required=True, choices=REASONING_EFFORTS)
    parser.add_argument("script", type=Path, help="One of the supported runner scripts.")
    parser.add_argument("script_args", nargs=argparse.REMAINDER, help="Arguments passed to the runner.")
    ns = parser.parse_args()

    script: Path = ns.script
    if not script.exists():
        raise SystemExit(f"Runner does not exist: {script}")
    kind = RUNNERS.get(script.name)
    if kind is None:
        raise SystemExit(f"Unsupported runner {script.name}; supported: {', '.join(RUNNERS)}.")
    script_args = list(ns.script_args)
    if kind == "text_only":
        if option_value(script_args, "--base-url") is None:
            script_args += ["--base-url", OPENROUTER_URL]
        if option_value(script_args, "--api-key-env") is None:
            script_args += ["--api-key-env", "OPENROUTER_API_KEY"]
    elif option_value(script_args, "--backend") is None:
        script_args += ["--backend", "openrouter"]
    effort = ns.reasoning_effort
    tag = f"reasoning_{effort}"
    if "--reasoning" in script_args:
        raise SystemExit("Remove --reasoning: the wrapper sets the reasoning field itself.")
    dry = any(arg in DRY_FLAGS for arg in script_args)
    key_env = option_value(script_args, "--api-key-env") or "OPENROUTER_API_KEY"
    if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", key_env):
        raise SystemExit(
            "--api-key-env takes the NAME of the environment variable that holds the key, not the key "
            "itself. Remove the key from the command, run  export OPENROUTER_API_KEY=<your key>  in this "
            "terminal, and pass  --api-key-env OPENROUTER_API_KEY."
        )
    if key_env == "VLLM_API_KEY":
        raise SystemExit("Use OPENROUTER_API_KEY: this wrapper only sends requests to OpenRouter.")
    if not dry and not os.environ.get(key_env):
        raise SystemExit(f"{key_env} is not set in this terminal. Run  export {key_env}=<your key>  first.")
    for name in ("--output", "--retry-from"):
        given = option_value(script_args, name)
        if given is not None and not dry and tag not in Path(given).name:
            raise SystemExit(f'The {name} file name must contain "{tag}".')

    state = install_effort(effort)

    sys.path.insert(0, str(script.resolve().parent))
    sys.argv = [str(script), *script_args]
    module = importlib.import_module(script.stem)

    def remember(path: Path) -> Path:
        state["output"] = str(path)
        return path

    if kind == "text_only":
        original = module.make_default_output_path
        module.make_default_output_path = lambda args: remember(
            retag(original(args), "_no_reasoning_", f"_{tag}_"))
        entry = lambda: module.run(module.parse_args())
    elif kind == "text_block":
        engine = module.engine
        original = engine.make_default_output_path
        engine.make_default_output_path = lambda spec, args: remember(
            retag(original(spec, args), "_no_reasoning_", f"_{tag}_"))
        entry = lambda: engine.run(module.SPEC, engine.build_parser(module.SPEC).parse_args())
    else:
        original = module.default_output

        def captions_name(args: argparse.Namespace) -> Path:
            marker = f"_t{args.temperature:g}_mt{args.max_tokens}_"
            return remember(retag(original(args), marker, f"_{tag}{marker}"))

        module.default_output = captions_name
        entry = lambda: module.run(module.parse_args())

    if not dry:
        started = time.strftime("%Y-%m-%dT%H:%M:%S")
        append_log({
            "event": "start", "time": started, "pid": os.getpid(), "reasoning_effort": effort,
            "script": str(script), "args": ["<redacted>" if "sk-" in arg else arg for arg in script_args],
        })
        atexit.register(lambda: append_log({
            "event": "exit", "time": time.strftime("%Y-%m-%dT%H:%M:%S"), "pid": os.getpid(),
            "started": started, "script": str(script), "reasoning_effort": effort,
            "output_default_name": state["output"], "requests_with_effort": state["requests_with_effort"],
        }))

    entry()


if __name__ == "__main__":
    main()
