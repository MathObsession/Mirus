"""Live scoring adapter around the released, frozen researcher checkpoints."""

from __future__ import annotations

import json
import hashlib
import os
import random
import re
import sys
from functools import lru_cache
from pathlib import Path

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
_RESTRICTED = ("idea atom", "atom", "alien space", "coherence", "cognitive availability", "unavailability")


def _safe_name(value: str) -> str:
    for phrase in _RESTRICTED:
        value = re.sub(re.escape(phrase), "Technical Primitive", value, flags=re.IGNORECASE)
    return value


def _compact_primitive_name(value: str) -> str:
    """Turn a cluster description into a short label suitable for a project brief."""
    cleaned = _safe_name(value).strip()
    label = re.split(r"\s*(?:—|–|:|;)\s*", cleaned, maxsplit=1)[0]
    label = re.split(r"[,()]", label, maxsplit=1)[0].strip()
    label = re.sub(r"^(?:the|a|an)\s+", "", label, flags=re.IGNORECASE)
    label = re.sub(r"^(?:because|although|whereas|while|when|since|by)\s+", "", label, flags=re.IGNORECASE)
    label = re.split(
        r"\b(?:is|are|was|were|can|could|will|would|has|have|had|enables?|transforms?|shifts?|uses?|provides?|ensures?|supports?|allows?|improves?|involves?|leverages?|combines?|using|enabling|ensuring|providing|transforming)\b",
        label,
        maxsplit=1,
        flags=re.IGNORECASE,
    )[0].strip()
    words = label.split()
    if len(words) > 7:
        label = " ".join(words[:5])
        label_words = label.split()
        while label_words and label_words[-1].casefold() in {"a", "an", "and", "as", "at", "by", "for", "from", "in", "of", "on", "or", "the", "to", "with"}:
            label_words.pop()
        label = " ".join(label_words)
    label = label.strip(" .,:;—–-\t")
    return label[:72] or "Engineering mechanism"


def _topic_family(topic: str) -> str:
    if re.search(r"\b(?:health|healthcare|medical|medicine|clinic|hospital|patient|doctor|nurse|pharmacy|medication|symptom|appointment|care team|wellness)\b", topic, flags=re.IGNORECASE):
        return "healthcare"
    if re.search(r"\b(?:math|mathematics|algebra|calculus|geometry|equation|formula|fraction|theorem|statistics|numerical|student|teacher|homework|exam)\b", topic, flags=re.IGNORECASE):
        return "mathematics"
    if re.search(r"\b(?:app|software|code|coding|developer|programming|website|web|api|debug|test|build|deploy|repository|github|frontend|backend|javascript|typescript|python|react|database|cli|saas|plugin)\b", topic, flags=re.IGNORECASE):
        return "developer"
    return "general"


def _names_for_topic(cluster_ids: list[int], catalog: dict[int, str], topic: str) -> tuple[list[str], list[str]]:
    source_names = [catalog[cluster_id] for cluster_id in cluster_ids]
    domain_tags = sorted({_domain(name) for name in source_names})
    family = _topic_family(topic)
    common_patterns = (
        (r"counterfactual|mutation|perturb|scenario", "Scenario mutation tests"),
        (r"differential|comparison|contrastive", "Differential output checks"),
        (r"privacy|security|crypt|auth|permission|access control|consent", "Privacy and access boundary"),
        (r"temporal|event|sequence|history|state|workflow", "Replayable workflow history"),
        (r"activation|causal|trace|debug|localization|execution path", "Execution trace analysis"),
        (r"graph|dependency|network|routing", "Dependency impact graph"),
        (r"sandbox|container|isolation|environment|execution", "Isolated task runner"),
        (r"reliability|resilience|latency|scalability|resource|queue", "Health and workload monitoring"),
        (r"prompt|language|text|generation|model|neural|artificial intelligence", "Generated output validation"),
        (r"test|evaluation|verification|benchmark|quality|metric|accuracy", "Acceptance test suite"),
        (r"formal|logic|proof|invariant|specification", "Rule and policy checks"),
    )
    family_patterns = {
        "developer": (common_patterns, ("Project state store", "Input validation layer", "Change review view", "Background job queue", "Searchable project index", "Permission boundary", "Replayable build log")),
        "healthcare": (
            (
                (r"patient|clinical|care|medical", "Care timeline"),
                (r"medication|prescription|dose", "Medication schedule rules"),
                (r"appointment|calendar|visit", "Appointment coordination"),
                (r"symptom|intake|form", "Patient intake workflow"),
                (r"measurement|lab|vital|trend", "Measurement trend view"),
                (r"reminder|follow.?up", "Follow-up checklist"),
                *common_patterns,
            ),
            ("Patient intake workflow", "Care timeline", "Medication schedule rules", "Consent and privacy boundary", "Measurement trend view", "Appointment coordination", "Follow-up checklist"),
        ),
        "mathematics": (
            (
                (r"equation|expression|symbol|algebra|formula", "Expression parser"),
                (r"proof|logic|theorem", "Proof step checker"),
                (r"graph|geometry|plot", "Graphing workspace"),
                (r"hint|tutor|instruction", "Hint ladder"),
                (r"example|worked|dataset", "Worked example library"),
                (r"error|mistake|diagnos", "Mistake classifier"),
                (r"progress|practice|student", "Practice progress tracker"),
                *common_patterns,
            ),
            ("Expression parser", "Step-by-step checker", "Graphing workspace", "Hint ladder", "Worked example library", "Mistake classifier", "Practice progress tracker"),
        ),
        "general": (common_patterns, ("Input parser", "Rule validator", "Searchable workspace", "Event timeline", "Comparison view", "Background task queue", "Access boundary")),
    }
    patterns, fallbacks = family_patterns[family]
    names = []
    used: set[str] = set()
    for index, source_name in enumerate(source_names):
        lowered = source_name.casefold()
        label = next((product_name for pattern, product_name in patterns if re.search(pattern, lowered)), fallbacks[index % len(fallbacks)])
        if label in used:
            unused_fallback = next((fallback for fallback in fallbacks if fallback not in used), None)
            label = unused_fallback or label
        if label in used:
            suffix = 2
            while f"{label} {suffix}" in used:
                suffix += 1
            label = f"{label} {suffix}"
        names.append(label[:72])
        used.add(label[:72])
    return names, domain_tags


@lru_cache(maxsize=1)
def load_runtime():
    source = Path(os.environ.get("ALIEN_SOURCE_DIR", ROOT / ".source-cache" / "alien-space-of-science")).expanduser()
    models = Path(os.environ.get("C1_BLOOM_MODELS_DIR", ROOT / ".model-cache")).expanduser()
    clusters_file = Path(os.environ.get("C1_BLOOM_CLUSTERS_PATH", ROOT / ".data-cache" / "papers" / "clusters_80.json")).expanduser()
    if not (source / "generation" / "scoring.py").is_file():
        raise FileNotFoundError("Released scorer source is not installed. Run the scorer pipeline first.")
    if not (models / "coherence_model" / "model.pt").is_file() or not (models / "availability_model" / "model.pt").is_file():
        raise FileNotFoundError("Released scorer weights are not installed. Run the scorer pipeline first.")
    if not clusters_file.is_file():
        raise FileNotFoundError("Frozen cluster vocabulary is not installed. Run the scorer pipeline first.")
    if str(source) not in sys.path:
        sys.path.insert(0, str(source))
    from generation import scoring

    import torch

    device = "cuda" if torch.cuda.is_available() else "mps" if hasattr(torch.backends, "mps") and torch.backends.mps.is_available() else "cpu"
    viability_model, viability_mapping = scoring.load_model(str(models / "coherence_model"))
    blind_model, blind_mapping = scoring.load_availability_model(str(models / "availability_model"))
    author_embeddings, _ = scoring.load_author_embeddings(str(models / "availability_model"), device="cpu")
    viability_model.to(device).eval()
    blind_model.to(device).eval()
    author_embeddings = author_embeddings.to(device)
    cluster_data = json.loads(clusters_file.read_text(encoding="utf-8"))
    clusters = cluster_data.get("clusters", {})
    names = {int(key): _safe_name(str(value.get("name", value.get("text", "")) if isinstance(value, dict) else value)) for key, value in clusters.items()}
    if len(names) != 273:
        raise RuntimeError(f"Expected 273 frozen clusters; found {len(names)}.")
    calibration_path = Path(os.environ.get("C1_BLOOM_CALIBRATION_PATH", ROOT / "artifacts" / "c1_bloom_calibration.json")).expanduser()
    if not calibration_path.is_file():
        raise FileNotFoundError("Per-length calibration is missing. Run the scorer pipeline first.")
    calibration = json.loads(calibration_path.read_text(encoding="utf-8"))
    return scoring, viability_model, blind_model, author_embeddings, viability_mapping, names, calibration, device


def _domain(name: str) -> str:
    lower = name.casefold()
    for terms, label in (
        (("crypt", "encrypt", "signature", "hash", "proof"), "Cryptography"),
        (("network", "routing", "protocol", "packet", "wireless"), "Networking"),
        (("privacy", "private", "anonym"), "Privacy engineering"),
        (("database", "storage", "index", "query", "replica"), "Data systems"),
        (("robot", "sensor", "control", "device", "hardware"), "Embedded systems"),
        (("graph", "optimization", "queue", "scheduling"), "Operations research"),
        (("formal", "verification", "program analysis", "logic"), "Program analysis"),
        (("identity", "credential", "authentication", "access control"), "Identity and access"),
    ):
        if any(term in lower for term in terms):
            return label
    return "Engineering systems"


def score_custom_spark(custom_spark: str, max_candidates: int = 5, primitive_count: int | None = None) -> dict:
    scoring, viability_model, blind_model, author_embeddings, mapping, catalog, calibration, device = load_runtime()
    if primitive_count is not None and primitive_count not in range(3, 8):
        raise ValueError("primitive_count must be between 3 and 7")
    words = {word for word in re.findall(r"[a-z0-9]{3,}", custom_spark.casefold()) if word not in {"with", "from", "that", "this", "into", "across", "when", "while", "using", "make", "build", "want", "need"}}
    ranked = []
    for cluster_id, name in catalog.items():
        cluster_words = set(re.findall(r"[a-z0-9]{3,}", name.casefold()))
        overlap = len(words & cluster_words)
        if overlap:
            ranked.append((overlap / max(1, len(cluster_words)), cluster_id, name))
    ranked.sort(reverse=True)
    if len(ranked) < 3:
        raise ValueError("Add a more specific Custom Spark so it can be paired with the frozen vocabulary.")
    candidates = []
    candidate_sets = []
    lengths = [primitive_count] if primitive_count is not None else list(range(3, 8))
    for k in lengths:
        selected = ranked[:k]
        ids = tuple(item[1] for item in selected)
        candidate_sets.append(ids)
        candidates.append([mapping.cluster_ids_to_token_ids(list(ids))])
    viability_raw = []
    blind_raw = []
    for candidate in candidates:
        viability_raw.append(float(-scoring.score_sequences_batched(viability_model, candidate, mapping, device=device, batch_size=1)[0]))
        blind_raw.append(float(scoring.score_sequences_two_tower(blind_model, candidate, author_embeddings, mapping, device=device, batch_size=1, top_k=10)[0]))
    results = []
    for index, k in enumerate(lengths):
        stats = calibration[str(k)]
        viability_std = max(float(stats["viabilityStd"]), 1e-9)
        blind_std = max(float(stats["blindSpotStd"]), 1e-9)
        viability_z = (viability_raw[index] - float(stats["viabilityMean"])) / viability_std
        blind_z = (-blind_raw[index] - float(stats["blindSpotMean"])) / blind_std
        ids = candidate_sets[index]
        names, domain_tags = _names_for_topic(list(ids), catalog, custom_spark)
        results.append({
            "primitiveCount": k,
            "corePrimitives": names[:3],
            "modularExtensions": names[3:],
            "domainTags": domain_tags,
            "viabilityScore": round(50 + 10 * viability_z, 4),
            "blindSpotScore": round(50 + 10 * blind_z, 4),
        })
    results.sort(key=lambda row: (1 - 0.5) * row["viabilityScore"] + 0.5 * row["blindSpotScore"], reverse=True)
    return {"scores": results[:max_candidates], "source": "released-models"}


def _sample_topic_sequence(model, mapping, seed_cluster_id: int, primitive_count: int, device: str, temperature: float = 0.9, top_k: int = 48) -> tuple[list[int], list[int]]:
    import torch
    import torch.nn.functional as F

    cluster_token = int(mapping.raw["cluster_to_token_id"][str(seed_cluster_id)])
    sequence = [mapping.bos_token_id, cluster_token]
    model = model.to(device)
    with torch.no_grad():
        for _ in range(primitive_count - 1):
            input_tensor = torch.tensor([sequence], dtype=torch.long, device=device)
            logits = model(input_tensor)[0, -1, :].clone()
            logits[mapping.eos_token_id] = float("-inf")
            for token_id in sequence[1:]:
                logits[token_id] = float("-inf")
            logits = logits / temperature
            if top_k > 0:
                top_values, _ = torch.topk(logits, min(top_k, logits.numel()))
                logits[logits < top_values[-1]] = float("-inf")
            if torch.isinf(logits).all():
                logits = torch.zeros_like(logits)
                logits[mapping.eos_token_id] = float("-inf")
                for token_id in sequence[1:]:
                    logits[token_id] = float("-inf")
            token_id = int(torch.multinomial(F.softmax(logits, dim=-1), 1).item())
            sequence.append(token_id)
    cluster_ids = mapping.token_ids_to_cluster_ids(sequence)
    return sequence, cluster_ids


def generate_topic_blueprint(topic: str, primitive_count: int, beta: float, avoid_ids: list[str] | None = None, sample_count: int = 48) -> dict:
    """Sample fresh topic-seeded combinations and rank them with the released checkpoints."""
    scoring, viability_model, blind_model, author_embeddings, mapping, catalog, calibration, device = load_runtime()
    import torch

    words = {word for word in re.findall(r"[a-z0-9]{3,}", topic.casefold()) if word not in {"about", "across", "after", "and", "are", "for", "from", "into", "that", "the", "this", "with", "using", "what", "where", "when", "which", "while"}}
    seeds = []
    for cluster_id, name in catalog.items():
        cluster_words = {word for word in re.findall(r"[a-z0-9]{3,}", name.casefold()) if word not in {"about", "across", "after", "and", "are", "for", "from", "into", "that", "the", "this", "with", "using", "what", "where", "when", "which", "while"}}
        overlap = len(words & cluster_words)
        if overlap:
            seeds.append((overlap / max(1, len(words)), cluster_id))
    seeds.sort(reverse=True)
    seed_pool = [cluster_id for _, cluster_id in seeds[:8]] or list(catalog)

    excluded = set(avoid_ids or [])
    candidates: dict[str, dict] = {}
    max_attempts = max(sample_count * 5, 96)
    for attempt in range(max_attempts):
        seed_id = random.choice(seed_pool)
        try:
            token_ids, cluster_ids = _sample_topic_sequence(viability_model, mapping, seed_id, primitive_count, device)
        except (KeyError, ValueError, RuntimeError):
            continue
        if len(cluster_ids) != primitive_count or len(set(cluster_ids)) != primitive_count:
            continue
        canonical_ids = tuple(sorted(cluster_ids))
        idea_id = "c1-live-{}-{}".format(primitive_count, hashlib.sha1(",".join(map(str, canonical_ids)).encode()).hexdigest()[:10])
        if idea_id in excluded or idea_id in candidates:
            continue
        cluster_names, domain_tags = _names_for_topic(cluster_ids, catalog, topic)
        matched_words = words & {word for name in cluster_names for word in re.findall(r"[a-z0-9]{3,}", name.casefold())}
        topic_affinity = len(matched_words) / max(1, len(words))
        candidates[idea_id] = {"id": idea_id, "cluster_ids": cluster_ids, "token_ids": token_ids, "names": cluster_names, "domainTags": domain_tags, "topicAffinity": topic_affinity}
        if len(candidates) >= sample_count:
            break

    if not candidates:
        raise ValueError("The released scorer could not sample a fresh combination for this topic. Try a broader research focus.")

    rows = list(candidates.values())
    sequences = [row["token_ids"] for row in rows]
    viability_raw = -np.asarray(scoring.score_sequences_batched(viability_model, sequences, mapping, device=device, batch_size=24), dtype=np.float64)
    availability_raw = np.asarray(scoring.score_sequences_two_tower(blind_model, sequences, author_embeddings, mapping, device=device, batch_size=24, top_k=10), dtype=np.float64)
    blind_spot_raw = -availability_raw
    viability_stats = calibration[str(primitive_count)]
    viability_std = max(float(viability_stats["viabilityStd"]), 1e-9)
    blind_std = max(float(viability_stats["blindSpotStd"]), 1e-9)
    for index, row in enumerate(rows):
        viability_z = (viability_raw[index] - float(viability_stats["viabilityMean"])) / viability_std
        blind_z = (blind_spot_raw[index] - float(viability_stats["blindSpotMean"])) / blind_std
        row["viabilityScore"] = round(50 + 10 * viability_z, 4)
        row["blindSpotScore"] = round(50 + 10 * blind_z, 4)
        row["rankScore"] = (1 - beta) * viability_z + beta * blind_z + row["topicAffinity"] * 2.5

    rows.sort(key=lambda row: row["rankScore"], reverse=True)
    chosen = rows[0]
    names = chosen["names"]
    core_count = min(3, len(names))
    return {
        "id": chosen["id"],
        "primitiveCount": primitive_count,
        "corePrimitives": names[:core_count],
        "modularExtensions": names[core_count:],
        "domainTags": chosen["domainTags"],
        "viabilityScore": chosen["viabilityScore"],
        "blindSpotScore": chosen["blindSpotScore"],
        "topicAffinity": round(chosen["topicAffinity"], 4),
        "sampledCandidates": len(rows),
        "source": "released-models-live",
    }
