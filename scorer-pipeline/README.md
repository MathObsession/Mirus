# Mirus Scorer Pipeline

This pipeline samples candidate combinations with the released autoregressive model, scores them with the released dual encoder, normalizes each score within its primitive-count bucket, and writes a compact JSON bank for the web app. On Apple Silicon, `--device auto` uses PyTorch's Metal Performance Shaders (MPS) backend when available.

The script pins the upstream MIT repository revision used for its model-loading and inference functions. It downloads the released `coherence_model`, `availability_model`, and `papers/clusters_80.json` when they are not already cached. `HF_TOKEN` is optional for public artifacts. Set `ALIEN_SOURCE_DIR` to an existing upstream checkout to avoid cloning it again.

## Run

```bash
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r scorer-pipeline/requirements.txt
python3 scorer-pipeline/download_and_sample.py --device auto
```

The default run samples 15,000 sequences across lengths 3–7 and exports up to 10,000 combinations to `artifacts/c1_bloom_bank.json`. It also writes per-length raw-score calibration to `artifacts/c1_bloom_calibration.json` for optional live Custom Spark scoring. To keep the bank below 10 MB, stored primitive blurbs are clipped to 112 characters after ranking; scoring and calibration use the full released model outputs. The bank stops rather than writes at or above 10 MB and contains only the seven Mirus fields. `--device cpu` works on any supported machine; use `--device mps` to force Apple Silicon acceleration or `--device cuda` for NVIDIA hardware. For a quick local check before the full run, use `--candidates 100 --top-k 100`.

Model checkpoints are loaded in evaluation mode. This repository does not alter model parameters, build replacement checkpoints, or call external language models during candidate sampling and ranking. If model artifacts are unavailable, the web app continues using its curated local blueprint fixtures.

The upstream source is available at [alejandrohdez00/alien-space-of-science](https://github.com/alejandrohdez00/alien-space-of-science) under MIT. This project uses the released model and data artifacts from the [Alien Models](https://huggingface.co/alejandrohdez/alien-models) and [Alien Data](https://huggingface.co/datasets/alejandrohdez/alien-data) repositories without modifying their weights.
