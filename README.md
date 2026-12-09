# STABench: surgical action triplet anticipation with vision-language models

STABench asks a vision-language model (VLM) for the **complete set of concurrent surgical action triplets**
(⟨instrument, verb, target⟩) that will be performed in the next surgical segment. It contains 7,120 examples
from two public datasets:

| Procedure | Source dataset | Videos | Examples | Max. triplets per answer |
|---|---|---|---|---|
| Laparoscopic cholecystectomy (LC) | CholecT50 | 50 | 4,193 | 3 |
| Robot-assisted radical prostatectomy (RARP) | ProstaTD v2 | 21 | 2,927 | 5 |

For each example, the VLM receives:
- the eight input frames before the next segment;
- the action triplet sets of the four most recent completed segments (history segments);
- on LC, the surgical phase at the latest frame (ProstaTD v2 has no phases).

It answers with a JSON list of action triplets drawn from a fixed vocabulary.

This repository contains the benchmark files, the prompts and the code for every experiment and analysis in
the paper *Benchmarking vision-language models for surgical action anticipation*:
- zero-shot evaluation of 15 VLMs;
- the rule-based predictors;
- the input ablations;
- thinking, in-context learning and fine-tuning;
- the evaluation metrics, the history-recall analysis and the clinical risk analysis.

## Repository layout

```
data/       STABench files (annotations only, no video frames) and the LC risk tiers
prompts/    system and user prompts of every setting
stabench/   code (run every command from the repository root)
results/    created by the scripts: predictions, splits, features, evaluation outputs
```

| File | Content |
|---|---|
| `data/stabench_lc.json`, `data/stabench_rarp.json` | The benchmark examples. Each one holds the target action triplet set, the input frame paths and indices, the four history segments and, on LC, the phase at the latest frame |
| `data/stabench_lc_frame_labels.json`, `data/stabench_rarp_frame_labels.json` | The same examples plus the annotated action triplets of the eight input frames. They are used only in the frame-labels condition and for the tier-A recall of the risk analysis |
| `data/segments_lc.json`, `data/segments_rarp.json` | Every surgical segment (consecutive frames with the same action triplet set) of the source videos |
| `data/risk_tiers_lc.csv` | Clinical risk tier (A, B or C) of LC action triplets. Every other action triplet is considered low risk (Other) |

## Setup

```bash
pip install -r requirements.txt
```

The paper used Python 3.12, vLLM 0.25.1, PyTorch 2.11, Transformers 5.13.1, PEFT 0.22.0 and
flash-linear-attention 0.6.0 (fine-tuning only), on NVIDIA H100 GPUs.

**Video frames.** The benchmark files store frame paths relative to the repository root. Download the source
datasets from their providers, under their licences:
- [CholecT50](https://github.com/CAMMA-public/cholect50): frames at `Data/CholecT50/CholecT50/videos/VID01/000294.png`, labels at `Data/CholecT50/CholecT50/labels/`.
- [ProstaTD v2](https://github.com/chen-yiliang/ProstaTD): the 640×640 classification release, frames at `Data/ProstaTD/ProstaTDv2_640_cls/esadv1/566.jpg`.

## Benchmark construction (optional)

The shipped files can be rebuilt from the source annotations, and the rebuild gives identical examples:

```bash
python3 stabench/build_segments_lc.py --output results/segments_lc.json
python3 stabench/filter_incomplete_segments_lc.py --input results/segments_lc.json --output results/segments_lc_complete.json
python3 stabench/build_benchmark_lc.py --groups-json results/segments_lc_complete.json --all-eligible --include-phase-crossing --output results/stabench_lc.json
python3 stabench/build_benchmark_rarp.py --groups-output results/segments_rarp.json --output results/stabench_rarp.json
python3 stabench/add_frame_labels.py --input-file data/stabench_lc.json --output results/stabench_lc_frame_labels.json
python3 stabench/dataset_statistics.py
```

## Zero-shot evaluation

All runners write one JSONL row per example (prompts, raw answer, parsed prediction) to `results/`, with an automatic file name, and never overwrite an earlier file. To finish an interrupted run, repeat the command
with `--retry-from <file of that run>`: the finished rows are copied to a new file and only the missing or failed examples are run again. 
For Qwen3.5-27B thinking runs use `run_triplet_sap_vllm_inference_resume.py` with the same arguments instead, which reruns only missing examples and request errors.
The default setting uses 8 input frames, 4 history segments, the phase on LC and at most 4,096 output tokens.

VLMs of the paper:

| Group | Model IDs |
|---|---|
| Closed-source general-purpose (OpenRouter) | `google/gemini-3.5-flash`, `google/gemini-3.6-flash`, `anthropic/claude-sonnet-5`, `openai/gpt-5.6-luna`, `openai/gpt-5.6-terra` |
| Open-source general-purpose (Hugging Face) | `Qwen/Qwen3.5-4B`, `Qwen/Qwen3.5-9B`, `Qwen/Qwen3.5-27B`, `OpenGVLab/InternVL3_5-8B-Instruct`, `allenai/Molmo2-O-7B`, `Qwen/Qwen2.5-VL-7B-Instruct` |
| Open-source medical (Hugging Face) | `ZJU-AI4H/Hulu-Med-Flash-Preview-27B`, `google/medgemma-27b-it`, `UII-AI/uAI-NEXUS-MedVLM-1.0a-7B-RL` (MedGRPO-7B), `nvidia/Qwen2.5-VL-7B-Surg-CholecT50` |

**Closed-source VLMs (OpenRouter).** Set your key in the environment:

```bash
export OPENROUTER_API_KEY=...
python3 stabench/run_triplet_sap_inference_reasoning_effort.py --input-file data/stabench_lc.json --model google/gemini-3.6-flash --reasoning-effort minimal
python3 stabench/run_triplet_sap_inference_reasoning_effort.py --input-file data/stabench_lc.json --model openai/gpt-5.6-terra --reasoning-effort none --provider-only openai
python3 stabench/run_triplet_sap_inference_reasoning_effort.py --input-file data/stabench_lc.json --model anthropic/claude-sonnet-5
```

Gemini 3.5 Flash additionally needs `--provider-only google-vertex`.

**Open-source VLMs (vLLM).** Serve the model, then run the client against it:

```bash
vllm serve OpenGVLab/InternVL3_5-8B-Instruct --port 8000 --limit-mm-per-prompt.image 32
python3 stabench/run_triplet_sap_vllm_inference.py --input-file data/stabench_lc.json --model OpenGVLab/InternVL3_5-8B-Instruct --base-url http://127.0.0.1:8000/v1/chat/completions
```

Thinking mode is off by default (`--enable-thinking` turns it on for chat templates that support it). Use `--start` and `--limit` to split a run into parallel parts.

## Input ablations

| Condition | How |
|---|---|
| Number of history segments M | `--previous-segments M` (0 to 4) |
| Number of input frames N | `--history-frames N` (1 to 8); for N = 0 use the no-frames runner (don't set --history-frames 0) |
| Phase removed (LC) | `--no-include-phase-context` |
| No frames | `run_triplet_sap_text_only_vllm_inference.py`, same arguments except `--history-frames`, `--resize-max-side` and `--visual-input-mode` |
| Frame labels | `run_triplet_sap_gt_state_inference.py --input-file data/stabench_<lc,rarp>_frame_labels.json` |
| Self-caption | `run_frame_captioning.py`, then `run_triplet_sap_caption_inference.py --captions-file <captions JSONL>`, both with the same VLM |

For closed-source VLMs, run the condition runners through the reasoning-effort wrapper, e.g.

```bash
python3 stabench/run_openrouter_reasoning_effort.py --reasoning-effort minimal stabench/run_triplet_sap_text_only_vllm_inference.py --model google/gemini-3.6-flash --input-file data/stabench_lc.json
```

## Thinking

Closed-source VLMs: run `run_triplet_sap_inference_reasoning_effort.py` without `--reasoning-effort`, which uses the provider's default thinking effort.

Qwen3.5-27B: thinking on, with its recommended sampling settings and an output limit as large as the context allows. The answer after the reasoning trace is scored.

```bash
python3 stabench/run_triplet_sap_vllm_inference.py --input-file data/stabench_lc.json --model Qwen/Qwen3.5-27B --enable-thinking --temperature 1 --top-p 0.95 --top-k 20 --min-p 0 --presence-penalty 1.5 --repetition-penalty 1 --max-tokens 245056 --timeout 7200
```

The paper used 245,056 output tokens on LC and 258,048 on RARP: the 262,144-token context minus the longest prompt.

## In-context learning (Qwen3.5-27B)

Each test example gets three solved training examples from three different videos of the other four folds.
Repeat for `--fold 1` to `5`:

```bash
python3 stabench/make_fold_split.py --fold 1
python3 stabench/embed_frames_qwen35.py
python3 stabench/select_icl_demonstrations.py --fold 1 --strategy mix
vllm serve Qwen/Qwen3.5-27B --port 8000 --limit-mm-per-prompt.image 32
python3 stabench/run_icl_vllm.py --demos results/icl_demos_mix_fold1_lc.json --train-file results/stabench_lc_fold1train.jsonl --demo-max-image-pixels 409920 --model Qwen/Qwen3.5-27B --input-file results/stabench_lc_fold1test.json --base-url http://127.0.0.1:8000/v1/chat/completions --temperature 0 --max-tokens 32768 --timeout 1800
```

`embed_frames_qwen35.py` only needs to run once (one GPU), and only for the frames and mix strategies.
`--strategy` is one of `random`, `history`, `frames` or `mix`.

## Fine-tuning (Qwen3.5-27B)

LoRA (rank 16, alpha 32, dropout 0.05) on every linear layer of the language model, vision encoder and connector frozen, 3 epochs, on 8 GPUs. Repeat for each fold and procedure (RARP without `--max-image-pixels`). Skip `make_fold_split.py` if the fold was already made for in-context learning; it refuses to overwrite existing split files.

```bash
python3 stabench/make_fold_split.py --fold 1
python -m torch.distributed.run --nproc_per_node 8 stabench/train_lora_qwen35.py --train-file results/stabench_lc_fold1train.jsonl --output-dir checkpoints/lc_fold1 --epochs 3 --max-image-pixels 409920
vllm serve Qwen/Qwen3.5-27B --revision fc05daec18b0a78c049392ed2e771dde82bdf654 --port 8000 --enable-lora --max-lora-rank 16 --lora-modules Qwen/lc-fold1=checkpoints/lc_fold1/checkpoints/epoch3/adapter
python3 stabench/run_triplet_sap_vllm_inference.py --model Qwen/lc-fold1 --input-file results/stabench_lc_fold1test.json --base-url http://127.0.0.1:8000/v1/chat/completions --temperature 0 --max-tokens 32768 --timeout 1200
```

Keep the `Qwen/` prefix in the adapter name: the runner switches Qwen3.5's thinking off only for model names starting with `Qwen/`, and the fine-tuned VLM was trained and evaluated with thinking off.

Installing flash-linear-attention speeds up Qwen3.5's linear-attention layers.
## Evaluation

`evaluate.py` re-parses every saved answer and scores it with the paper's rules (`scoring.py`).

It reports, with 95% confidence intervals from a video-level bootstrap:
- ExactAcc, AnyHit, MicroF1 and instrument, verb and target F1;
- paired differences and p-values against CopyLast and history-frequency;
- history recall and non-history recall;
- on LC, the clinical risk analysis.

Random, CopyLast and history-frequency are scored on the same examples.

```bash
python3 stabench/evaluate.py --dataset lc --predictions results/<run>.jsonl --name "InternVL3.5-8B" --output results/eval_internvl_lc.csv
python3 stabench/evaluate.py --dataset lc --folds --predictions results/<fold 1 run>.jsonl ... results/<fold 5 run>.jsonl
python3 stabench/evaluate.py --dataset rarp
```

Pass every part file of a run to `--predictions`. 
Use `--folds` for in-context learning and fine-tuning runs, so that history-frequency is fitted on the training folds of each test example. 
Without `--predictions`, only the rule-based predictors are scored on all examples.

## Licence

- **Code:** MIT licence (`LICENSE`).
- **Benchmark files in `data/`:** derived from CholecT50 and ProstaTD v2, released under CC BY-NC-SA 4.0 like their sources (`data/LICENSE`).
- **Video frames:** not included. Obtain them from the original datasets under their own terms.

## Citation

The citation will be added when the paper is published.
