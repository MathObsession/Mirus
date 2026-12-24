#!/usr/bin/env python3
"""Mirus coherence model API (released upstream checkpoint, served as-is).

Endpoints:
  GET  /health                    -> status (no auth)
  POST /generate  {seed, tokens, greedy, temperature, topk}   (x-api-key)
  POST /score     {tokens}                                     (x-api-key)

Tokens are cluster IDs 0-272; 273 is BOS/EOS. Total length is capped at the
checkpoint's max_seq_len.
"""
import hmac
import json
import math
import os
import re
import threading
from pathlib import Path

import torch
import torch.nn as nn
import torch.nn.functional as F
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

SPECIAL = 273
MODEL_PATH = Path(os.environ.get("MODEL_PATH", Path(__file__).parent / "model.pt"))
LABELS_PATH = Path(os.environ.get("LABELS_PATH", Path(__file__).parent / "labels.json"))
API_KEY = os.environ.get("MIRUS_MODEL_API_KEY", "")

torch.set_num_threads(2)


class CausalTransformerLM(nn.Module):
    """Same architecture as generation/model.py in the alien-space repo."""

    def __init__(self, vocab_size, d_model=768, nhead=12, num_layers=6,
                 dim_feedforward=3072, max_seq_len=128, dropout=0.1):
        super().__init__()
        self.config = dict(vocab_size=vocab_size, d_model=d_model, nhead=nhead,
                           num_layers=num_layers, dim_feedforward=dim_feedforward,
                           max_seq_len=max_seq_len, dropout=dropout)
        self.token_embedding = nn.Embedding(vocab_size, d_model)
        self.position_embedding = nn.Embedding(max_seq_len, d_model)
        self.embedding_dropout = nn.Dropout(dropout)
        layer = nn.TransformerEncoderLayer(
            d_model=d_model, nhead=nhead, dim_feedforward=dim_feedforward,
            dropout=dropout, batch_first=True, activation="gelu", norm_first=True)
        self.transformer = nn.TransformerEncoder(layer, num_layers=num_layers)
        self.ln_f = nn.LayerNorm(d_model)
        self.lm_head = nn.Linear(d_model, vocab_size, bias=False)
        self.register_buffer(
            "causal_mask",
            torch.triu(torch.ones(max_seq_len, max_seq_len, dtype=torch.bool), diagonal=1),
        )
        self.lm_head.weight = self.token_embedding.weight  # weight tying

    def forward(self, input_ids):
        seq_len = input_ids.size(1)
        positions = torch.arange(seq_len, device=input_ids.device).unsqueeze(0)
        x = self.token_embedding(input_ids) + self.position_embedding(positions)
        x = self.embedding_dropout(x)
        x = self.transformer(x, mask=self.causal_mask[:seq_len, :seq_len], is_causal=True)
        return self.lm_head(self.ln_f(x))


ckpt = torch.load(MODEL_PATH, map_location="cpu", weights_only=True)
model = CausalTransformerLM(**ckpt["config"])
model.load_state_dict(ckpt["state_dict"])
model.eval()
MAX_LEN = int(ckpt["config"]["max_seq_len"])
PARAMS = sum(p.numel() for p in model.parameters())
LABELS = {int(k): v for k, v in json.loads(LABELS_PATH.read_text()).items()} \
    if LABELS_PATH.is_file() else {}
LOCK = threading.Lock()

app = FastAPI(title="Mirus coherence model", version="1.0")


def label(token_id: int) -> str:
    if token_id == SPECIAL:
        return "<BOS/EOS>"
    return LABELS.get(token_id) or f"cluster {token_id}"


def check_key(x_api_key: str = Header(default="")):
    if not API_KEY or not hmac.compare_digest(x_api_key, API_KEY):
        raise HTTPException(status_code=401, detail="invalid api key")


def valid_tokens(tokens):
    if any(not isinstance(t, int) or t < 0 or t > SPECIAL for t in tokens):
        raise HTTPException(status_code=422, detail="tokens must be integers in [0, 273]")
    return tokens


def seed_from_topic(topic: str) -> list[int]:
    """Pick the cluster whose label best overlaps the topic keywords."""
    words = set(re.findall(r"[a-z0-9]{4,}", topic.lower()))
    if not words:
        return [SPECIAL]
    best_id, best_score = SPECIAL, 0
    for tid, name in LABELS.items():
        score = len(words & set(re.findall(r"[a-z0-9]{4,}", name.lower())))
        if score > best_score:
            best_id, best_score = tid, score
    return [SPECIAL, best_id] if best_score else [SPECIAL]


class GenerateRequest(BaseModel):
    seed: list[int] = Field(default_factory=list)
    topic: str = ""
    tokens: int = Field(default=8, ge=1, le=64)
    greedy: bool = True
    temperature: float = Field(default=0.8, gt=0, le=2)
    topk: int = Field(default=5, ge=1, le=20)


class ScoreRequest(BaseModel):
    tokens: list[int] = Field(min_length=2)


@app.get("/health")
def health():
    return {"status": "ok", "params": PARAMS, "vocab_size": ckpt["config"]["vocab_size"],
            "max_seq_len": MAX_LEN}


@app.post("/generate", dependencies=[Depends(check_key)])
def generate(req: GenerateRequest):
    seed = valid_tokens(req.seed) or (seed_from_topic(req.topic) if req.topic else [SPECIAL])
    if len(seed) + req.tokens > MAX_LEN:
        raise HTTPException(status_code=422,
                            detail=f"seed + tokens exceeds max_seq_len={MAX_LEN}")
    steps = []
    with torch.no_grad(), LOCK:
        ids = torch.tensor([seed], dtype=torch.long)
        for _ in range(req.tokens):
            logits = model(ids)[0, -1].clone()
            logits[SPECIAL] = float("-inf")  # never emit BOS/EOS mid-sequence
            probs = F.softmax(logits, dim=-1)
            top_p, top_i = probs.topk(req.topk)
            candidates = [{"token": int(i), "label": label(int(i)), "prob": float(p)}
                          for p, i in zip(top_p.tolist(), top_i.tolist())]
            if req.greedy:
                nxt = int(top_i[0])
            else:
                nxt = int(torch.multinomial(
                    F.softmax(logits / req.temperature, dim=-1), 1))
            steps.append({"token": nxt, "label": label(nxt), "candidates": candidates})
            ids = torch.cat([ids, torch.tensor([[nxt]])], dim=1)
    return {"sequence": [int(t) for t in ids[0].tolist()], "steps": steps}


@app.post("/score", dependencies=[Depends(check_key)])
def score(req: ScoreRequest):
    tokens = valid_tokens(req.tokens)
    if len(tokens) > MAX_LEN:
        raise HTTPException(status_code=422,
                            detail=f"tokens exceed max_seq_len={MAX_LEN}")
    with torch.no_grad(), LOCK:
        ids = torch.tensor([tokens], dtype=torch.long)
        logits = model(ids)[:, :-1]
        targets = ids[:, 1:]
        losses = F.cross_entropy(
            logits.reshape(-1, logits.size(-1)), targets.reshape(-1),
            reduction="none").tolist()
    mean_loss = sum(losses) / len(losses)
    return {
        "mean_loss": mean_loss,
        "perplexity": math.exp(mean_loss),
        "per_token": [{"token": int(t), "label": label(int(t)), "loss": float(l)}
                      for t, l in zip(tokens[1:], losses)],
    }
