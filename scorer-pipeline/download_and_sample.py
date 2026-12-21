#!/usr/bin/env python3
"""Download the released scorer assets and build the compact Mirus blueprint bank.

The models are loaded in evaluation mode with their released checkpoints and token
mappings. This pipeline only samples and scores; it never changes model weights.
"""

from __future__ import annotations

import argparse
import importlib
import json
import os
import subprocess
import sys
import tarfile
from pathlib import Path
from typing import Any

import numpy as np
import torch
from huggingface_hub import hf_hub_download, snapshot_download


ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "artifacts"
DEFAULT_OUTPUT = ARTIFACTS / "c1_bloom_bank.json"
MODEL_REPO = "alejandrohdez/alien-models"
DATA_REPO = "alejandrohdez/alien-data"
MODEL_REVISION = "a2017dfad0cccbd69b93580d242022d2170ff614"
DATA_REVISION = "7a285c63365966fc5c18f2df42fc8eb0bd29f37d"
UPSTREAM_REPO = "https://github.com/alejandrohdez00/alien-space-of-science.git"
UPSTREAM_REVISION = "9007d03167cdc0cd4963f1a649b2f7e3f290b6a1"
MODEL_DIR = ROOT / ".model-cache"
DATA_DIR = ROOT / ".data-cache"
SOURCE_DIR = ROOT / ".source-cache" / "alien-space-of-science"


def ensure_upstream_source() -> Path:
    configured = os.environ.get("ALIEN_SOURCE_DIR")
    if configured:
        path = Path(configured).expanduser().resolve()
        if not (path / "generation" / "scoring.py").is_file():
            raise RuntimeError("ALIEN_SOURCE_DIR must point to the released source checkout.")
        return path
    if not (SOURCE_DIR / ".git").is_dir():
        SOURCE_DIR.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(["git", "clone", "--filter=blob:none", UPSTREAM_REPO, str(SOURCE_DIR)], check=True)
    subprocess.run(["git", "-C", str(SOURCE_DIR), "fetch", "--depth", "1", "origin", UPSTREAM_REVISION], check=True)
    subprocess.run(["git", "-C", str(SOURCE_DIR), "checkout", "--detach", UPSTREAM_REVISION], check=True)
    if str(SOURCE_DIR) not in sys.path:
        sys.path.insert(0, str(SOURCE_DIR))
    return SOURCE_DIR


def ensure_assets(token: str | None) -> tuple[Path, Path]:
    model_coherence = MODEL_DIR / "coherence_model" / "model.pt"
    model_blind_spot = MODEL_DIR / "availability_model" / "model.pt"
    if not model_coherence.is_file() or not model_blind_spot.is_file():
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        snapshot_download(
            repo_id=MODEL_REPO,
            repo_type="model",
            revision=MODEL_REVISION,
            allow_patterns=["coherence_model/*", "availability_model/*"],
            local_dir=MODEL_DIR,
            token=token,
        )

    cluster_file = DATA_DIR / "papers" / "clusters_80.json"
    if not cluster_file.is_file():
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        archive = hf_hub_download(
            repo_id=DATA_REPO,
            repo_type="dataset",
            filename="papers.tar.gz",
            revision=DATA_REVISION,
            token=token,
            local_dir=DATA_DIR / "downloads",
        )
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archive, "r:gz") as tar:
            member = next((item for item in tar.getmembers() if item.name.rstrip("/") == "papers/clusters_80.json"), None)
            if member is None:
                raise RuntimeError("The released data archive does not contain papers/clusters_80.json.")
            source = tar.extractfile(member)
            if source is None:
                raise RuntimeError("Could not read the frozen cluster vocabulary from the release archive.")
            cluster_file.parent.mkdir(parents=True, exist_ok=True)
            cluster_file.write_bytes(source.read())

    return MODEL_DIR, cluster_file


def z_normalize(values: np.ndarray) -> np.ndarray:
    mean = float(values.mean()) if len(values) else 0.0
    std = float(values.std()) if len(values) else 0.0
    return np.zeros_like(values, dtype=np.float64) if std <= 0 else (values - mean) / std


def resolve_device(requested: str) -> str:
    if requested != "auto":
        if requested == "mps" and not (hasattr(torch.backends, "mps") and torch.backends.mps.is_available()):
            raise RuntimeError("The MPS device was requested, but this PyTorch build cannot access Apple Metal.")
        if requested == "cuda" and not torch.cuda.is_available():
            raise RuntimeError("The CUDA device was requested, but CUDA is unavailable.")
        return requested
    if torch.cuda.is_available():
        return "cuda"
    if hasattr(torch.backends, "mps") and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def cluster_catalog(path: Path) -> dict[int, str]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    clusters = raw.get("clusters", {}) if isinstance(raw, dict) else {}
    catalog: dict[int, str] = {}
    for cluster_id, cluster in clusters.items():
        if isinstance(cluster, dict):
            name = cluster.get("name") or cluster.get("text") or cluster.get("description")
        else:
            name = cluster
        if name:
            catalog[int(cluster_id)] = " ".join(str(name).split())[:180]
    if len(catalog) != 273:
        raise RuntimeError(f"Expected the frozen vocabulary to contain 273 clusters; found {len(catalog)}.")
    return catalog


def domain_for(name: str) -> str:
    text = name.casefold()
    matches = [
        (("crypt", "encrypt", "signature", "hash", "proof"), "Cryptography"),
        (("network", "routing", "protocol", "packet", "wireless"), "Networking"),
        (("privacy", "private", "anonym", "differential"), "Privacy engineering"),
        (("database", "storage", "index", "query", "replica"), "Data systems"),
        (("robot", "sensor", "control", "device", "hardware"), "Embedded systems"),
        (("graph", "optimization", "queue", "scheduling", "operations"), "Operations research"),
        (("formal", "verification", "program analysis", "logic", "type system"), "Program analysis"),
        (("identity", "credential", "authentication", "access control"), "Identity and access"),
        (("machine learning", "neural", "classifier", "representation"), "Machine learning"),
    ]
    for terms, domain in matches:
        if any(term in text for term in terms):
            return domain
    return "Engineering systems"


def make_record(
    row_id: int,
    primitive_ids: tuple[int, ...],
    viability: float,
    blind_spot: float,
    catalog: dict[int, str],
) -> dict[str, Any]:
    names = []
    for cluster_id in primitive_ids:
        name = " ".join(catalog.get(cluster_id, f"Technical mechanism {cluster_id}").split())
        if len(name) > 112:
            boundary = name.rfind(" ", 0, 109)
            name = name[: boundary if boundary > 0 else 109].rstrip(" ,;:") + "…"
        names.append(name)
    core_count = min(3, len(names))
    return {
        "id": f"c1-{len(names)}-{row_id:05d}",
        "primitiveCount": len(names),
        "corePrimitives": names[:core_count],
        "modularExtensions": names[core_count:],
        "viabilityScore": round(50 + 10 * float(viability), 6),
        "blindSpotScore": round(50 + 10 * float(blind_spot), 6),
        "domainTags": sorted({domain_for(name) for name in names}),
    }


def build_bank(args: argparse.Namespace) -> list[dict[str, Any]]:
    source = ensure_upstream_source()
    if str(source) not in sys.path:
        sys.path.insert(0, str(source))
    scoring = importlib.import_module("generation.scoring")
    generation = importlib.import_module("generation.generation")
    model_dir, clusters_path = ensure_assets(os.environ.get("HF_TOKEN"))
    catalog = cluster_catalog(clusters_path)
    device = resolve_device(args.device)
    print(f"Using {device} for local inference", file=sys.stderr)
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)

    viability_model, viability_mapping = scoring.load_model(str(model_dir / "coherence_model"))
    blind_model, blind_mapping = scoring.load_availability_model(str(model_dir / "availability_model"))
    author_embeddings, _ = scoring.load_author_embeddings(str(model_dir / "availability_model"), device="cpu")
    viability_model.to(device).eval()
    blind_model.to(device).eval()
    author_embeddings = author_embeddings.to(device)
    mapping = viability_mapping
    if set(map(int, mapping.raw["cluster_to_token_id"])) != set(map(int, blind_mapping.raw["cluster_to_token_id"])):
        raise RuntimeError("The released model vocabularies do not match.")

    per_bucket = max(1, args.candidates // 5)
    candidates: list[dict[str, Any]] = []
    calibration: dict[str, dict[str, float]] = {}
    for k in range(3, 8):
        print(f"Sampling {per_bucket:,} sequences for k={k} with the released viability model", file=sys.stderr)
        generated = generation.generate_sequences(
            viability_model,
            mapping,
            num_samples=per_bucket,
            max_length=k + 1,
            temperature=args.temperature,
            top_k=args.sampler_top_k,
            device=device,
        )
        unique: dict[tuple[int, ...], list[int]] = {}
        for sample in generated:
            cluster_ids = tuple(sorted(set(int(value) for value in sample["clusters"])))
            if len(cluster_ids) == k:
                unique.setdefault(cluster_ids, [int(token) for token in sample["token_ids"]])
        sets = list(unique)
        sequences = [unique[item] for item in sets]
        if not sets:
            print(f"No unique candidates sampled at k={k}; this bucket is empty.", file=sys.stderr)
            continue
        viability_raw = -np.asarray(scoring.score_sequences_batched(viability_model, sequences, mapping, device=device, batch_size=args.batch_size), dtype=np.float64)
        blind_raw = np.asarray(scoring.score_sequences_two_tower(blind_model, sequences, author_embeddings, mapping, device=device, batch_size=args.batch_size, top_k=args.author_top_k), dtype=np.float64)
        blind_spot_raw = -blind_raw
        viability_z = z_normalize(viability_raw)
        blind_spot_z = z_normalize(blind_spot_raw)
        calibration[str(k)] = {
            "viabilityMean": float(viability_raw.mean()),
            "viabilityStd": float(viability_raw.std()),
            "blindSpotMean": float(blind_spot_raw.mean()),
            "blindSpotStd": float(blind_spot_raw.std()),
        }
        for index, primitive_ids in enumerate(sets):
            candidates.append({
                "primitive_ids": primitive_ids,
                "viability": viability_z[index],
                "blind_spot": blind_spot_z[index],
                "rank_score": (1 - args.beta) * viability_z[index] + args.beta * blind_spot_z[index],
            })

    args.calibration = calibration
    if len(candidates) < args.top_k:
        print(f"Only {len(candidates):,} unique combinations were sampled; the bank will contain all of them.", file=sys.stderr)
    candidates.sort(key=lambda item: item["rank_score"], reverse=True)
    chosen = candidates[:args.top_k]
    return [make_record(index + 1, item["primitive_ids"], item["viability"], item["blind_spot"], catalog) for index, item in enumerate(chosen)]


def main() -> int:
    parser = argparse.ArgumentParser(description="Build a compact bank from the researchers' released scorer weights.")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--calibration-output", type=Path, default=ARTIFACTS / "c1_bloom_calibration.json")
    parser.add_argument("--candidates", type=int, default=15_000, help="Total autoregressively sampled sequences, split evenly across lengths 3–7.")
    parser.add_argument("--top-k", type=int, default=10_000)
    parser.add_argument("--beta", type=float, default=0.5)
    parser.add_argument("--device", choices=["auto", "cpu", "mps", "cuda"], default="auto")
    parser.add_argument("--batch-size", type=int, default=64)
    parser.add_argument("--author-top-k", type=int, default=10)
    parser.add_argument("--sampler-top-k", type=int, default=0)
    parser.add_argument("--temperature", type=float, default=1.0)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if args.candidates < 5 or args.top_k < 1 or not 0 <= args.beta <= 1:
        parser.error("candidates must be at least 5, top-k positive, and beta between 0 and 1")
    if args.batch_size < 1 or args.author_top_k < 1 or args.temperature <= 0:
        parser.error("batch-size, author-top-k and temperature must be positive")
    try:
        bank = build_bank(args)
    except Exception as error:  # Keep the web app separate from optional asset setup.
        print(f"Scorer bank was not generated: {error}", file=sys.stderr)
        print("The Mirus web app will use its curated local blueprints until model assets are available.", file=sys.stderr)
        return 1
    args.output.parent.mkdir(parents=True, exist_ok=True)
    encoded = json.dumps(bank, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(encoded) >= 10_000_000:
        print(f"Refusing to write a {len(encoded):,}-byte bank; the size limit is 10,000,000 bytes.", file=sys.stderr)
        return 2
    args.output.write_bytes(encoded)
    args.calibration_output.parent.mkdir(parents=True, exist_ok=True)
    args.calibration_output.write_text(json.dumps(args.calibration, separators=(",", ":")), encoding="utf-8")
    print(f"Wrote {len(bank):,} blueprints ({len(encoded):,} bytes) to {args.output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
