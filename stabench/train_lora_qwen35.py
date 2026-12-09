from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import random
import time
from contextlib import nullcontext
from datetime import timedelta
from pathlib import Path

import torch
import torch.distributed as dist
import torch.nn.functional as F
from PIL import Image

MODEL = "Qwen/Qwen3.5-27B"
REVISION = "fc05daec18b0a78c049392ed2e771dde82bdf654"
TARGET_REGEX = (
    r"model\.language_model\.layers\.\d+\."
    r"(self_attn\.(q_proj|k_proj|v_proj|o_proj)"
    r"|linear_attn\.(in_proj_qkv|in_proj_z|in_proj_a|in_proj_b|out_proj)"
    r"|mlp\.(gate_proj|up_proj|down_proj))"
)


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser()
    ap.add_argument("--train-file", type=Path, required=True)
    ap.add_argument("--output-dir", type=Path, required=True)
    ap.add_argument("--model", default=MODEL)
    ap.add_argument("--revision", default=REVISION)
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--weight-decay", type=float, default=0.0)
    ap.add_argument("--warmup-epochs", type=float, default=0.06,
                    help="warm-up length as a fraction of ONE epoch (fixed, independent of --epochs)")
    ap.add_argument("--lr-schedule", choices=("constant", "cosine"), default="constant")
    ap.add_argument("--resume-from", type=Path, default=None,
                    help="OUTPUT/checkpoints/epochN written by this script; training continues at epoch N+1")
    ap.add_argument("--rank", type=int, default=16)
    ap.add_argument("--alpha", type=int, default=32)
    ap.add_argument("--dropout", type=float, default=0.05)
    ap.add_argument("--grad-accum", type=int, default=2)
    ap.add_argument("--max-grad-norm", type=float, default=1.0)
    ap.add_argument("--seed", type=int, default=20261123)
    ap.add_argument("--max-steps", type=int, default=None, help="debugging: stop after this many optimizer steps")
    ap.add_argument("--limit-examples", type=int, default=0, help="debugging: use the first N training examples")
    ap.add_argument("--longest-first", action="store_true", help="debugging: put the longest examples first")
    ap.add_argument("--num-workers", type=int, default=1)
    ap.add_argument("--no-save", action="store_true", help="debugging: do not save the adapter")
    ap.add_argument("--offload-long", type=int, default=0,
                    help="for sequences longer than this many tokens, keep saved activations in CPU memory "
                         "(memory only; results unchanged). 0 = off")
    ap.add_argument("--max-image-pixels", type=int, default=0,
                    help="downscale frames larger than this many pixels (fallback for GPU memory). 0 = off")
    return ap.parse_args()


class Examples(torch.utils.data.Dataset):
    def __init__(self, records: list[dict], processor, max_pixels: int = 0):
        self.records = records
        self.processor = processor
        self.max_pixels = max_pixels
        self.tok = processor.tokenizer
        self.end_id = self.tok.convert_tokens_to_ids("<|im_end|>")

    def __len__(self) -> int:
        return len(self.records)

    def __getitem__(self, i: int) -> dict:
        r = self.records[i]
        content = [{"type": "text", "text": r["user_prompt"]}] + [{"type": "image"} for _ in r["frame_paths"]]
        messages = [{"role": "system", "content": r["system_prompt"]}, {"role": "user", "content": content}]
        prompt = self.processor.apply_chat_template(
            messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
        )
        images = []
        for p in r["frame_paths"]:
            with Image.open(p) as img:
                img = img.convert("RGB")
            if self.max_pixels and img.width * img.height > self.max_pixels:
                s = (self.max_pixels / (img.width * img.height)) ** 0.5
                img = img.resize((round(img.width * s), round(img.height * s)), Image.Resampling.LANCZOS)
            images.append(img)
        enc = self.processor(text=[prompt], images=images, return_tensors="pt")
        answer = self.tok(r["target_text"], add_special_tokens=False)["input_ids"] + [self.end_id]
        answer = torch.tensor([answer], dtype=enc["input_ids"].dtype)
        n_prompt = enc["input_ids"].shape[1]
        out = {}
        for k, v in enc.items():
            if torch.is_tensor(v) and v.dim() == 2 and v.shape == (1, n_prompt):
                if k == "input_ids":
                    v = torch.cat([v, answer], dim=1)
                elif k == "attention_mask":
                    v = torch.cat([v, torch.ones_like(answer)], dim=1)
                else:
                    v = torch.cat([v, torch.zeros_like(answer)], dim=1)
            out[k] = v
        out["n_answer"] = answer.shape[1]
        out["sample_id"] = r["sample_id"]
        return out


def main() -> None:
    args = parse_args()
    dist.init_process_group("nccl", timeout=timedelta(minutes=60))
    rank, world = dist.get_rank(), dist.get_world_size()
    local_rank = int(os.environ["LOCAL_RANK"])
    torch.cuda.set_device(local_rank)
    device = torch.device("cuda", local_rank)
    random.seed(args.seed)
    torch.manual_seed(args.seed)

    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForImageTextToText, AutoProcessor
    import transformers

    out_dir = args.output_dir
    if rank == 0:
        out_dir.mkdir(parents=True, exist_ok=True)
    log_path = out_dir / "train_log.jsonl"

    def log(msg: str) -> None:
        if rank == 0:
            line = f"[{time.strftime('%H:%M:%S')}] {msg}"
            print(line, flush=True)
            with (out_dir / "train_stdout.txt").open("a") as fh:
                fh.write(line + "\n")

    records = [json.loads(l) for l in args.train_file.read_text(encoding="utf-8").splitlines() if l.strip()]
    if args.limit_examples:
        records = records[: args.limit_examples]
    sha = hashlib.sha256(args.train_file.read_bytes()).hexdigest()
    processor = AutoProcessor.from_pretrained(args.model, revision=args.revision)
    data = Examples(records, processor, args.max_image_pixels)

    model, loading = AutoModelForImageTextToText.from_pretrained(
        args.model, revision=args.revision, dtype=torch.bfloat16, attn_implementation="sdpa",
        device_map={"": local_rank}, output_loading_info=True,
    )
    missing = list(loading.get("missing_keys", []))
    unexpected = list(loading.get("unexpected_keys", []))
    log(f"loading: {len(missing)} missing keys {missing[:5]}; {len(unexpected)} unexpected keys "
        f"(only mtp.* expected) {sorted({k.split('.')[0] for k in unexpected})}; "
        f"mismatched {len(loading.get('mismatched_keys', []))}")
    assert not missing, f"missing weights: {missing[:10]}"
    assert all(k.startswith("mtp.") for k in unexpected), f"unexpected weights: {unexpected[:10]}"
    model.config.use_cache = False
    for p in model.parameters():
        p.requires_grad_(False)
    model.gradient_checkpointing_enable(gradient_checkpointing_kwargs={"use_reentrant": False})
    lora = LoraConfig(
        r=args.rank, lora_alpha=args.alpha, lora_dropout=args.dropout,
        target_modules=TARGET_REGEX, bias="none",
    )
    model = get_peft_model(model, lora)
    model.train()
    trainable = [p for p in model.parameters() if p.requires_grad]
    for p in trainable:
        dist.broadcast(p.data, src=0)
    torch.manual_seed(args.seed + rank)
    n_trainable = sum(p.numel() for p in trainable)
    n_lora_modules = sum(1 for n, _ in model.named_modules() if n.endswith(".lora_A"))
    try:
        from transformers.models.qwen3_5 import modeling_qwen3_5 as mq
        fast = (f"fla chunk_gated_delta_rule {'used' if mq.chunk_gated_delta_rule is not None else 'NOT available'}, "
                f"causal_conv1d {'used' if mq.causal_conv1d_fn is not None else 'not installed (torch conv1d)'}")
    except Exception as exc:
        fast = f"unknown ({exc})"
    import triton
    log(f"world {world}; transformers {transformers.__version__}; torch {torch.__version__}; "
        f"triton {triton.__version__} ({triton.__file__}); "
        f"FLA_DISABLE_BACKEND_DISPATCH={os.environ.get('FLA_DISABLE_BACKEND_DISPATCH')}; "
        f"linear-attention fast path: {fast}")
    log(f"train file {args.train_file} ({len(records)} examples, sha256 {sha[:16]}); "
        f"LoRA modules {n_lora_modules}; trainable parameters {n_trainable:,}")
    assert n_lora_modules == 496, f"expected 496 LoRA modules, found {n_lora_modules}"

    opt = torch.optim.AdamW(trainable, lr=args.lr, weight_decay=args.weight_decay, betas=(0.9, 0.999))
    per_rank = len(records) // world
    steps_per_epoch = per_rank // args.grad_accum
    total_steps = steps_per_epoch * args.epochs
    if args.max_steps is not None:
        total_steps = min(total_steps, args.max_steps)
    warmup = max(1, int(round(args.warmup_epochs * steps_per_epoch)))

    def lr_at(step: int) -> float:
        if step < warmup:
            return args.lr * (step + 1) / warmup
        if args.lr_schedule == "constant":
            return args.lr
        full = steps_per_epoch * args.epochs
        progress = (step - warmup) / max(1, full - warmup)
        return args.lr * 0.5 * (1.0 + math.cos(math.pi * min(1.0, progress)))

    start_epoch, step = 0, 0
    if args.resume_from is not None:
        from peft import set_peft_model_state_dict
        from safetensors.torch import load_file
        state = torch.load(args.resume_from / "trainer_state.pt", map_location="cpu", weights_only=False)
        assert state["world"] == world and state["steps_per_epoch"] == steps_per_epoch, "world size or data changed"
        assert state["train_sha256"] == sha, "training file changed since the checkpoint"
        assert state["lr_schedule"] == args.lr_schedule == "constant", "only constant-LR runs extend exactly"
        saved = load_file(str(args.resume_from / "adapter" / "adapter_model.safetensors"))
        res = set_peft_model_state_dict(model, saved)
        assert not getattr(res, "unexpected_keys", []), f"adapter keys not loaded: {res.unexpected_keys[:5]}"
        loaded = {n: p for n, p in model.named_parameters() if p.requires_grad}
        assert len(loaded) == len(saved), (len(loaded), len(saved))
        for k, v in saved.items():
            name = k.replace(".weight", ".default.weight")
            assert torch.equal(loaded[name].detach().cpu().to(v.dtype), v), f"mismatch after loading {k}"
        opt.load_state_dict(state["optimizer"])
        start_epoch, step = state["epoch"], state["step"]
        rng = torch.load(args.resume_from / f"rng_rank{rank}.pt", weights_only=False)
        torch.set_rng_state(rng["cpu"])
        torch.cuda.set_rng_state(rng["cuda"], device)
        random.setstate(rng["python"])
        log(f"resumed from {args.resume_from}: completed epochs {start_epoch}, step {step}")

    if rank == 0:
        (out_dir / f"train_args_from_epoch{start_epoch}.json").write_text(json.dumps({
            **{k: str(v) for k, v in vars(args).items()}, "world": world, "train_sha256": sha,
            "n_train": len(records), "steps_per_epoch": steps_per_epoch, "total_steps": total_steps,
            "warmup_steps": warmup, "lr_schedule": args.lr_schedule, "resume_from": str(args.resume_from),
            "trainable_parameters": n_trainable, "target_regex": TARGET_REGEX,
            "transformers": transformers.__version__, "torch": torch.__version__,
        }, indent=2))
    log(f"steps per epoch {steps_per_epoch}, total steps {total_steps}, warmup {warmup}; "
        f"offload_long {args.offload_long}; max_image_pixels {args.max_image_pixels}; "
        f"PYTORCH_CUDA_ALLOC_CONF={os.environ.get('PYTORCH_CUDA_ALLOC_CONF')}")

    size_by_video: dict[str, tuple[int, int]] = {}
    lengths = []
    for r in records:
        if r["video"] not in size_by_video:
            with Image.open(r["frame_paths"][0]) as img:
                size_by_video[r["video"]] = img.size
        w, h = size_by_video[r["video"]]
        lengths.append(len(r["frame_paths"]) * (w // 32) * (h // 32) + (len(r["user_prompt"]) + len(r["system_prompt"])) // 4)
    t_start, step0 = time.time(), step
    for epoch in range(start_epoch, args.epochs):
        g = torch.Generator().manual_seed(args.seed + epoch)
        order = torch.randperm(len(records), generator=g).tolist()
        if args.longest_first and epoch == 0:
            longest = sorted(range(len(records)), key=lambda i: -lengths[i])[:world * args.grad_accum * 2]
            order = longest + [i for i in order if i not in set(longest)]
        mine = order[rank::world][: steps_per_epoch * args.grad_accum]
        loader = torch.utils.data.DataLoader(
            torch.utils.data.Subset(data, mine), batch_size=None, shuffle=False,
            num_workers=args.num_workers, prefetch_factor=2 if args.num_workers else None,
        )
        micro = 0
        acc_loss = torch.zeros((), device=device)
        t_step = time.time()
        max_len = 0
        for item in loader:
            n_answer = item.pop("n_answer")
            item.pop("sample_id")
            batch = {k: (v.to(device) if torch.is_tensor(v) else v) for k, v in item.items()}
            labels = batch["input_ids"][:, -n_answer:]
            max_len = max(max_len, batch["input_ids"].shape[1])
            long_seq = args.offload_long and batch["input_ids"].shape[1] > args.offload_long
            with (torch.autograd.graph.save_on_cpu(pin_memory=False) if long_seq else nullcontext()):
                out = model(**batch, use_cache=False, logits_to_keep=n_answer + 1)
                logits = out.logits[:, :-1, :].float()
                loss = F.cross_entropy(logits.reshape(-1, logits.shape[-1]), labels.reshape(-1))
            (loss / args.grad_accum).backward()
            acc_loss += loss.detach()
            micro += 1
            if micro % args.grad_accum:
                continue
            for p in trainable:
                if p.grad is not None:
                    dist.all_reduce(p.grad, op=dist.ReduceOp.AVG)
            grad_norm = torch.nn.utils.clip_grad_norm_(trainable, args.max_grad_norm)
            for group in opt.param_groups:
                group["lr"] = lr_at(step)
            opt.step()
            opt.zero_grad(set_to_none=True)
            mean_loss = acc_loss / args.grad_accum
            dist.all_reduce(mean_loss, op=dist.ReduceOp.AVG)
            ml = torch.tensor([max_len], device=device)
            dist.all_reduce(ml, op=dist.ReduceOp.MAX)
            mem = torch.tensor([torch.cuda.max_memory_allocated(device) / 2**30], device=device)
            dist.all_reduce(mem, op=dist.ReduceOp.MAX)
            step += 1
            dt = time.time() - t_step
            if rank == 0:
                rec = {"step": step, "epoch": epoch, "loss": round(mean_loss.item(), 5),
                       "lr": lr_at(step - 1), "grad_norm": round(float(grad_norm), 4),
                       "sec": round(dt, 2), "max_seq_len": int(ml.item()),
                       "max_mem_gb": round(mem.item(), 1), "elapsed_min": round((time.time() - t_start) / 60, 1)}
                with log_path.open("a") as fh:
                    fh.write(json.dumps(rec) + "\n")
                if step <= 10 or step % 10 == 0:
                    eta = (time.time() - t_start) / max(1, step - step0) * (total_steps - step) / 60
                    log(f"step {step}/{total_steps} loss {rec['loss']:.4f} lr {rec['lr']:.2e} "
                        f"gnorm {rec['grad_norm']:.3f} {dt:.1f}s maxlen {rec['max_seq_len']} "
                        f"mem {rec['max_mem_gb']}GB eta {eta:.0f} min")
            acc_loss.zero_()
            max_len = 0
            t_step = time.time()
            if step >= total_steps:
                break
        if not args.no_save and step == steps_per_epoch * (epoch + 1):
            ck = out_dir / "checkpoints" / f"epoch{epoch + 1}"
            if rank == 0:
                ck.mkdir(parents=True, exist_ok=True)
                model.save_pretrained(ck / "adapter")
                torch.save({"optimizer": opt.state_dict(), "epoch": epoch + 1, "step": step,
                            "world": world, "steps_per_epoch": steps_per_epoch, "train_sha256": sha,
                            "lr_schedule": args.lr_schedule, "lr": args.lr, "warmup": warmup,
                            "args": {k: str(v) for k, v in vars(args).items()}}, ck / "trainer_state.pt")
            dist.barrier()
            torch.save({"cpu": torch.get_rng_state(), "cuda": torch.cuda.get_rng_state(device),
                        "python": random.getstate()}, ck / f"rng_rank{rank}.pt")
            dist.barrier()
            log(f"saved checkpoint {ck}")
        dist.barrier()
        if step >= total_steps:
            break
    log(f"done: {step} steps in {(time.time() - t_start) / 60:.1f} min")
    dist.destroy_process_group()


if __name__ == "__main__":
    main()
