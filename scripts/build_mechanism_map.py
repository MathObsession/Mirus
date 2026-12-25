#!/usr/bin/env python3
"""Build static 2D coordinates for the 273 mechanism clusters.

Source: azure-model/labels.json (cluster id -> truncated cluster name).
Method: TF-IDF (word 1-2 grams) -> SVD(64) -> t-SNE(2D, seed 42).
Clusters that share vocabulary land near each other, so fields form
readable neighborhoods. Output is committed as src/data/mechanismMap.ts;
regenerate only when labels change. Coordinates are normalized to 0-100
with y=0 at the top.
"""
import json
import re
from collections import Counter
from pathlib import Path

import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.cluster import KMeans
from sklearn.manifold import TSNE

ROOT = Path(__file__).resolve().parents[1]
LABELS = ROOT / "azure-model" / "labels.json"
OUT = ROOT / "src" / "data" / "mechanismMap.ts"

DOMAIN_RULES = [
    ("healthcare", r"\b(health|healthcare|medical|medicine|clinic|hospital|patient|nurse|nursing|pharmacy|medication|diagnosis|wellness|care team|lab sample)\b"),
    ("mathematics", r"\b(math|mathematics|algebra|calculus|geometry|equation|formula|fraction|proof|theorem|unit conversion|statistics|numerical)\b"),
    ("cybersecurity", r"\b(security|cybersecurity|hacking|threat|breach|vulnerability|credential|passkey|permission|privacy|incident response)\b"),
    ("finance", r"\b(finance|financial|bank|lending|loan|budget|payment|accounting|invoice)\b"),
    ("logistics", r"\b(logistics|supply chain|shipment|inventory|warehouse|delivery|fleet|cold chain)\b"),
    ("developer-tools", r"\b(code|coding|developer|software|website|web app|app|api|database|debug|test|build|deploy|repository|plugin|frontend|backend|programming|saas|tooling)\b"),
]


def domain_for(text: str) -> str:
    for domain, pattern in DOMAIN_RULES:
        if re.search(pattern, text, re.I):
            return domain
    return "general"


def short_label(text: str) -> str:
    seg = re.split(r"\s[—–-]\s", text)[0].strip()
    if len(seg) > 64 and "," in seg:
        seg = seg.split(",", 1)[0].strip()
    if len(seg) > 64:
        seg = " ".join(seg.split()[:8])
    if len(seg) > 64:
        seg = seg[:64].rsplit(" ", 1)[0]
    return seg.strip()


def main() -> None:
    raw = json.loads(LABELS.read_text())
    labels = {int(k): v for k, v in raw.items() if int(k) < 273}
    ids = sorted(labels)
    texts = [labels[i] for i in ids]

    vectorizer = TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True)
    matrix = vectorizer.fit_transform(texts)
    vocab = vectorizer.get_feature_names_out()
    reduced = TruncatedSVD(n_components=64, random_state=42).fit_transform(matrix)
    normed = reduced / (np.linalg.norm(reduced, axis=1, keepdims=True) + 1e-9)
    security_re = re.compile(
        r"watermark|steganograph|privacy|credential|encrypt|decrypt|authentication|authori[sz]ation|"
        r"access control|adversarial|attack|backdoor|poison|jailbreak|tamper|provenance|spoof|phishing|"
        r"malicious|intrusion|firewall|vulnerab|exploit|secret sharing|zero-know|homomorphic|differential privacy",
        re.I,
    )
    security_mask = np.array([bool(security_re.search(t)) for t in texts])
    rest_idx = np.where(~security_mask)[0]
    rest_clusters = KMeans(n_clusters=9, random_state=42, n_init=10).fit(normed[rest_idx]).labels_
    cluster_idx = np.full(len(texts), -1, dtype=int)
    cluster_idx[rest_idx] = rest_clusters
    tfidf = matrix.toarray()
    # Clean names for the 9 data-driven clusters (index order is deterministic
    # for fixed seed/input); fall back to top terms if a name is missing.
    GROUP_NAMES_REST: dict[int, str] = {
        0: "Large Language Models",
        1: "Transformers & Architectures",
        2: "Generation & Classification",
        3: "Neural Representation & Theory",
        4: "Evaluation & Metrics",
        5: "AI Safety & Failure Modes",
        6: "Inference, Hashing & Pipelines",
        7: "Probing & Network Analysis",
        8: "Learning Methods & Adaptation",
    }
    group_names = {}
    for g in range(9):
        members = rest_idx[rest_clusters == g]
        mean = tfidf[members].mean(axis=0)
        top_terms = [vocab[i] for i in np.argsort(mean)[::-1] if len(vocab[i]) > 3][:3]
        auto = " · ".join(top_terms)
        group_names[g] = GROUP_NAMES_REST.get(g, auto)
        examples = "; ".join(short_label(texts[i]) for i in members[:3])
        print(f"group {g} (n={len(members)}): {group_names[g]} (auto: {auto}) || {examples}")
    print(f"group security (n={int(security_mask.sum())}): Cybersecurity & Privacy")
    try:
        coords = TSNE(n_components=3, perplexity=30, init="pca", random_state=42, max_iter=1000).fit_transform(reduced)
    except TypeError:
        coords = TSNE(n_components=3, perplexity=30, init="pca", random_state=42, n_iter=1000).fit_transform(reduced)

    mins = coords.min(axis=0)
    ranges = coords.max(axis=0) - mins
    norm = (coords - mins) / ranges * 100.0

    points = []
    for idx, cid in enumerate(ids):
        points.append({
            "id": cid,
            "x": round(float(norm[idx][0]), 2),
            "y": round(float(100.0 - norm[idx][1]), 2),
            "z": round(float(norm[idx][2]), 2),
            "label": short_label(texts[idx]),
            "domain": domain_for(texts[idx]),
            "group": "Cybersecurity & Privacy" if security_mask[idx] else group_names[int(cluster_idx[idx])],
        })

    payload = ",\n".join(
        '  { "id": %d, "x": %s, "y": %s, "z": %s, "label": %s, "domain": %s, "group": %s }' % (
            p["id"], p["x"], p["y"], p["z"], json.dumps(p["label"]), json.dumps(p["domain"]), json.dumps(p["group"]))
        for p in points
    )
    OUT.write_text(
        "// Generated by scripts/build_mechanism_map.py — do not edit by hand.\n"
        "// Coordinates: TF-IDF(labels) -> SVD(64) -> t-SNE(2D, seed 42), normalized 0-100 (y=0 top).\n"
        "export type MechanismMapPoint = { id: number; x: number; y: number; z: number; label: string; domain: string; group: string };\n\n"
        f"export const mechanismMap: MechanismMapPoint[] = [\n{payload},\n];\n"
    )
    print("points:", len(points))
    print("domains:", dict(Counter(p["domain"] for p in points)))
    print("wrote:", OUT)


if __name__ == "__main__":
    main()
