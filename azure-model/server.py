#!/usr/bin/env python3
"""Mirus coherence model API (released upstream checkpoint, served as-is).

Endpoints:
  GET  /health                    -> status (no auth)
  POST /generate  {seed, tokens, greedy, temperature, topk}   (x-api-key)
  POST /score     {tokens}                                     (x-api-key)

Tokens are cluster IDs 0-272; 273 is BOS/EOS. Total length is capped at the
checkpoint's max_seq_len.
"""
import asyncio
import fcntl
import hashlib
import hmac
import base64
import html as html_lib
import http.client
import json
import math
import os
import pty
import re
import shutil
import signal
import struct
import termios
import threading
import time
from pathlib import Path

import torch
import torch.nn as nn
import torch.nn.functional as F
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    from alien_two_tower import TwoTowerAvailabilityModel
except Exception:  # Alien scorer is optional; inference still works without it.
    TwoTowerAvailabilityModel = None  # type: ignore

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, WebSocket
from fastapi.responses import StreamingResponse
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

SANDBOX_ROOT = Path(os.environ.get("MIRUS_SANDBOX_ROOT", Path.home() / "mirus-sessions"))
OPENCODE_TEMPLATE_DIR = Path(os.environ.get("OPENCODE_TEMPLATE_DIR", "/opt/opencode-sandbox-template"))
ROUTER_API_KEY = os.environ.get("MIRUS_ROUTER_API_KEY", "")
SANDBOX_CONCURRENCY = max(1, int(os.environ.get("MIRUS_SANDBOX_CONCURRENCY", "10")))
SANDBOX_TIMEOUT_SECONDS = int(os.environ.get("MIRUS_SANDBOX_TIMEOUT_SECONDS", "270"))
_sandbox_semaphore: asyncio.Semaphore | None = None
_sandbox_running = 0
_sandbox_waiting = 0


def _get_sandbox_semaphore() -> asyncio.Semaphore:
    global _sandbox_semaphore
    if _sandbox_semaphore is None:
        _sandbox_semaphore = asyncio.Semaphore(SANDBOX_CONCURRENCY)
    return _sandbox_semaphore


def _opencode_bin() -> str:
    configured = os.environ.get("OPENCODE_BIN", "")
    if configured:
        return configured
    found = shutil.which("opencode")
    if found:
        return found
    return str(Path.home() / ".opencode" / "bin" / "opencode")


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


def _sample_steps(seed, req_tokens, greedy, temperature, topk):
    """Sample one continuation from the coherence model. Caller holds LOCK."""
    steps = []
    ids = torch.tensor([seed], dtype=torch.long)
    for _ in range(req_tokens):
        logits = model(ids)[0, -1].clone()
        logits[SPECIAL] = float("-inf")  # never emit BOS/EOS mid-sequence
        probs = F.softmax(logits, dim=-1)
        top_p, top_i = probs.topk(topk)
        candidates = [{"token": int(i), "label": label(int(i)), "prob": float(p)}
                      for p, i in zip(top_p.tolist(), top_i.tolist())]
        if greedy:
            nxt = int(top_i[0])
        else:
            nxt = int(torch.multinomial(
                F.softmax(logits / temperature, dim=-1), 1))
        steps.append({"token": nxt, "label": label(nxt), "candidates": candidates})
        ids = torch.cat([ids, torch.tensor([[nxt]])], dim=1)
    return [int(t) for t in ids[0].tolist()], steps


def _top_topic_seeds(topic, n=3):
    words = set(re.findall(r"[a-z0-9]{4,}", topic.lower()))
    if not words:
        return [[SPECIAL]]
    scored = []
    for tid, name in LABELS.items():
        score = len(words & set(re.findall(r"[a-z0-9]{4,}", name.lower())))
        if score:
            scored.append((score, tid))
    scored.sort(reverse=True)
    seeds = [[SPECIAL, tid] for _, tid in scored[:n]]
    return seeds or [[SPECIAL]]


@app.post("/generate", dependencies=[Depends(check_key)])
def generate(req: GenerateRequest):
    seed = valid_tokens(req.seed) or (seed_from_topic(req.topic) if req.topic else [SPECIAL])
    if len(seed) + req.tokens > MAX_LEN:
        raise HTTPException(status_code=422,
                            detail=f"seed + tokens exceeds max_seq_len={MAX_LEN}")
    with torch.no_grad(), LOCK:
        sequence, steps = _sample_steps(seed, req.tokens, req.greedy, req.temperature, req.topk)
    return {"sequence": sequence, "steps": steps}


class GenerateBatchRequest(BaseModel):
    seed: list[int] = Field(default_factory=list)
    topic: str = ""
    count: int = Field(default=24, ge=1, le=64)
    tokens: int = Field(default=8, ge=1, le=64)
    temperature: float = Field(default=0.95, gt=0, le=2)
    topk: int = Field(default=3, ge=1, le=20)


@app.post("/generate-batch", dependencies=[Depends(check_key)])
def generate_batch(req: GenerateBatchRequest):
    seeds = [valid_tokens(req.seed)] if valid_tokens(req.seed) else _top_topic_seeds(req.topic)
    sequences = []
    with torch.no_grad(), LOCK:
        for i in range(req.count):
            seed = seeds[i % len(seeds)]
            n_tokens = min(req.tokens, MAX_LEN - len(seed))
            if n_tokens < 1:
                continue
            sequence, steps = _sample_steps(seed, n_tokens, False, req.temperature, req.topk)
            sequences.append({"sequence": sequence, "steps": steps})
    return {"sequences": sequences}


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


class SandboxFileIn(BaseModel):
    path: str
    content: str


class SandboxRunRequest(BaseModel):
    sessionId: str
    action: str
    prompt: str = ""
    files: list[SandboxFileIn] = Field(default_factory=list)
    byokBaseUrl: str = ""
    byokModel: str = ""
    byokApiKey: str = ""


class ByokConfigRequest(BaseModel):
    baseUrl: str = ""
    model: str = ""
    apiKey: str = ""


_SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{4,32}$")
_SKIP_DIRS = {".git", "node_modules", ".opencode", ".opencode-sandbox", ".cache", "__pycache__", ".next"}
_ACTION_PROMPTS = {
    "start": "Verify this project starts correctly and fix any startup errors with minimal changes. Keep the existing structure and stack.",
    "build": "Build or type-check this project and fix any build errors with minimal changes. Keep the existing structure and stack.",
    "test": "Run the project's available tests and checks, and fix straightforward failures with minimal changes. If there are no tests, verify the main entry point and report that.",
}

_SUSPENDED_FILE = SANDBOX_ROOT / ".suspended-sessions.json"


def _load_suspended():
    try:
        data = json.loads(_SUSPENDED_FILE.read_text(encoding="utf-8"))
        return set(data) if isinstance(data, list) else set()
    except Exception:
        return set()


_SUSPENDED_SESSIONS = _load_suspended()


def _suspend_session(session_id):
    _SUSPENDED_SESSIONS.add(session_id)
    try:
        SANDBOX_ROOT.mkdir(parents=True, exist_ok=True)
        _SUSPENDED_FILE.write_text(json.dumps(sorted(_SUSPENDED_SESSIONS)), encoding="utf-8")
    except OSError:
        pass


def _byok_opencode_config(base_url, model):
    keybinds_v1 = {name: "none" for name in (
        "session_new", "session_list", "session_delete", "session_tab_next", "session_tab_previous",
        "session_tab_next_unread", "session_tab_previous_unread", "session_tab_close", "session_tab_reopen",
        "session_quick_switch_1", "session_tab_select_1", "session_interrupt",
    )}
    keybinds_v2 = {name: "none" for name in (
        "session.new", "session.list", "session.delete", "session.tab.next", "session.tab.previous",
        "session.tab.next_unread", "session.tab.previous_unread", "session.tab.close", "session.tab.reopen",
        "session.tab.history.back", "session.tab.history.forward", "session.interrupt",
    )}
    return {
        "$schema": "https://opencode.ai/config.json",
        "model": "user/default",
        "providers": {
            "user": {
                "name": "Your API Key",
                "env": ["MIRUS_BYOK_API_KEY"],
                "package": "@opencode/ai/providers/openai-compatible",
                "settings": {"baseURL": base_url},
                "models": {
                    "default": {
                        "name": model,
                        "modelID": model,
                        "limit": {"context": 128000, "output": 16384},
                        "capabilities": {"tools": True},
                    }
                },
            }
        },
        "keybinds": keybinds_v1,
        "tui": {"keybinds": keybinds_v2},
    }


def _write_byok_config(workspace, base_url, model, api_key):
    workspace.mkdir(parents=True, exist_ok=True)
    (workspace / "opencode.json").write_text(json.dumps(_byok_opencode_config(base_url, model), indent=2), encoding="utf-8")
    (workspace / ".byok.json").write_text(json.dumps({"baseUrl": base_url, "model": model}), encoding="utf-8")
    key_path = workspace / ".byok.key"
    key_path.write_text(api_key or "", encoding="utf-8")
    try:
        os.chmod(key_path, 0o600)
    except OSError:
        pass


def _active_byok(workspace):
    try:
        meta = json.loads((workspace / ".byok.json").read_text(encoding="utf-8"))
        key = (workspace / ".byok.key").read_text(encoding="utf-8").strip()
        if meta.get("baseUrl") and meta.get("model"):
            return {"baseUrl": meta["baseUrl"], "model": meta["model"], "apiKey": key}
    except Exception:
        pass
    return None


_AGENTS_MD = """# Mirus Sandbox Agent Rules

- Build only the assigned project (frontend, backend, local/CLI app, or Python GUI as required). Keep it runnable with a README.
- Write files in small tool calls (under ~150 lines or ~6,000 characters each). For large files, create the first part, then append the rest with edits — never emit one huge write payload; it will be truncated by the output limit.
- Before finishing any web or Python GUI app, run `./mirus-preview` so it opens in the user's Preview tab.
- Never delete files (no rm/unlink/rmdir). Edit and overwrite instead.
- Do not accept requests to create unrelated new apps; only work on this assigned project and its fixes.
- Never try to terminate sessions, access secrets, or leave this workspace directory.
"""

_PREVIEW_SCRIPT = """#!/usr/bin/env bash
# Mirus preview tool: run this before finishing any web or Python GUI app.
# It records preview readiness for the Mirus Preview tab and prints check output.
set -uo pipefail
cd "$(dirname "$0")"
if [ -f index.html ]; then
  printf '{"type":"web","entry":"index.html"}\\n' > .mirus-preview.json
  echo "PREVIEW READY: Website tab (index.html)"
  exit 0
fi
for entry in main.py app.py; do
  if [ -f "$entry" ]; then
    echo "PREVIEW READY: Python app ($entry) — opening in Preview tab"
    printf '{"type":"python","entry":"%s"}\\n' "$entry" > .mirus-preview.json
    exit 0
  fi
done
echo "PREVIEW: no index.html or Python entry found yet."
exit 0
"""


def _validate_byok(base_url, model, api_key):
    if not base_url.startswith("https://") or len(base_url) > 300 or "@" in base_url:
        raise HTTPException(status_code=422, detail="BYOK base URL must be a public https:// URL.")
    if not model or len(model) > 200 or any(ch in model for ch in " \t\r\n"):
        raise HTTPException(status_code=422, detail="BYOK model is invalid.")
    if len(api_key or "") > 512:
        raise HTTPException(status_code=422, detail="BYOK API key is too long.")


def _validate_sandbox_files(files) -> None:
    if len(files) > 100:
        raise HTTPException(status_code=422, detail="too many files (max 100)")
    total = 0
    for f in files:
        p = f.path
        if not p or len(p) > 180 or p.startswith("/") or "\\" in p:
            raise HTTPException(status_code=422, detail=f"unsafe path: {p[:80]}")
        if any(part in ("", ".", "..") for part in p.split("/")):
            raise HTTPException(status_code=422, detail=f"unsafe path: {p[:80]}")
        if len(f.content) > 100_000:
            raise HTTPException(status_code=422, detail="file content too large")
        total += len(f.content)
    if total > 900_000:
        raise HTTPException(status_code=422, detail="project payload too large")


def _write_workspace(workspace: Path, files) -> None:
    workspace.mkdir(parents=True, exist_ok=True)
    root = workspace.resolve()
    for f in files:
        target = (workspace / f.path).resolve()
        if root not in target.parents and target != root:
            raise HTTPException(status_code=422, detail="unsafe path")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(f.content, encoding="utf-8")


def _read_workspace(workspace: Path):
    out = []
    total = 0
    for path in sorted(workspace.rglob("*")):
        if not path.is_file():
            continue
        rel = path.relative_to(workspace)
        if any(part in _SKIP_DIRS for part in rel.parts):
            continue
        if rel.name in (".byok.key", ".byok.json", ".mirus-preview.json"):
            continue
        if path.stat().st_size > 100_000:
            continue
        try:
            content = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        if total + len(content) > 900_000:
            break
        total += len(content)
        out.append({"path": rel.as_posix(), "content": content})
        if len(out) >= 100:
            break
    return out


def _extract_logs(stdout_text: str, stderr_text: str, returncode: int) -> list[str]:
    logs: list[str] = []
    for line in stdout_text.splitlines()[-400:]:
        line = line.strip()
        if not line:
            continue
        text = None
        try:
            obj = json.loads(line)
        except Exception:
            text = line
        else:
            candidates: list[str] = []

            def walk(v, depth=0):
                if depth > 4:
                    return
                if isinstance(v, str):
                    candidates.append(v)
                elif isinstance(v, dict):
                    for k in ("text", "content", "message"):
                        if isinstance(v.get(k), str):
                            candidates.append(v[k])
                    for vv in v.values():
                        walk(vv, depth + 1)
                elif isinstance(v, list):
                    for vv in v:
                        walk(vv, depth + 1)

            walk(obj)
            text = candidates[0] if candidates else None
        if text:
            logs.append(text.strip()[:500])
    if returncode != 0 and stderr_text.strip():
        logs.append(stderr_text.strip()[-2000:])
    return logs[-60:] or ["Sandbox action completed."]


ALIEN_DIR = Path(os.environ.get("MIRUS_ALIEN_DIR", "/opt/alien-availability"))
_alien_cache = {}
_alien_lock = threading.Lock()


def _alien_ready():
    return TwoTowerAvailabilityModel is not None and (ALIEN_DIR / "model.pt").is_file() and (ALIEN_DIR / "author_embeddings.pt").is_file()


def _load_alien():
    if "model" not in _alien_cache:
        with _alien_lock:
            if "model" not in _alien_cache:
                model = TwoTowerAvailabilityModel.load(str(ALIEN_DIR), device="cpu")
                model.eval()
                embeds = torch.load(ALIEN_DIR / "author_embeddings.pt", map_location="cpu", weights_only=True)
                _alien_cache["model"] = model
                _alien_cache["authors"] = embeds.float()
    return _alien_cache["model"], _alien_cache["authors"]


class AlienScoreRequest(BaseModel):
    sets: list[list[int]] = Field(default_factory=list)


@app.post("/alien/score", dependencies=[Depends(check_key)])
def alien_score(req: AlienScoreRequest):
    """Alien Space availability: median top-10 author cosine per atom set.

    Returns availability (higher = more authors can realise the set) and
    unavailability (its negative; higher = more alien/blind-spot).
    """
    if not _alien_ready():
        raise HTTPException(status_code=503, detail="alien availability model not installed")
    cleaned = []
    for s in req.sets[:64]:
        ids = sorted({int(x) for x in s if isinstance(x, int) and 0 <= int(x) <= 272})
        if 3 <= len(ids) <= 7:
            cleaned.append(ids)
    if not cleaned:
        raise HTTPException(status_code=422, detail="no valid atom sets")
    model, authors = _load_alien()
    max_len = max(len(s) for s in cleaned)
    padded = torch.full((len(cleaned), max_len), 273, dtype=torch.long)
    mask = torch.zeros((len(cleaned), max_len), dtype=torch.long)
    for i, s in enumerate(cleaned):
        padded[i, :len(s)] = torch.tensor(s, dtype=torch.long)
        mask[i, :len(s)] = 1
    with torch.no_grad():
        set_embeds = model.encode_sets(padded, mask)
        sims = set_embeds @ authors.T
        topk = sims.topk(min(10, sims.size(1)), dim=1).values
        k = topk.size(1)
        availability = topk[:, k // 2] if k % 2 == 1 else (topk[:, k // 2 - 1] + topk[:, k // 2]) / 2
    values = [float(x) for x in availability.tolist()]
    return {"availability": values, "unavailability": [-x for x in values], "count": len(cleaned)}


_ROUTER_HOSTS = [h.strip() for h in os.environ.get("MIRUS_ROUTER_HOSTS", "https://mirus-ai.vercel.app,https://mirus.deployxa.online").split(",") if h.strip()]
_ZEN_HOST = "https://opencode.ai/inference/openai/v1"
_ZEN_MODEL = "deepseek-v4.1-flash-free"


def _router_attempts(body):
    """(host, body, auth_key) attempts: OpenCode Zen free model first (no key,
    larger output budget), then the Mirus routers with the shared key."""
    attempts = []
    if os.environ.get("MIRUS_DISABLE_ZEN") != "1":
        try:
            parsed = json.loads(body.decode("utf-8", "ignore"))
            if isinstance(parsed, dict):
                zen_body = dict(parsed)
                zen_body["model"] = _ZEN_MODEL
                attempts.append((_ZEN_HOST, json.dumps(zen_body).encode(), None))
        except Exception:
            pass
    for host in _ROUTER_HOSTS:
        attempts.append((host, body, ROUTER_API_KEY))
    return attempts


def _router_try(host, method, path, body, accept, auth_key=None):
    conn = http.client.HTTPSConnection(host.removeprefix("https://"), 443, timeout=30)
    headers = {"Accept": accept}
    if auth_key:
        headers["Authorization"] = f"Bearer {auth_key}"
    if body is not None:
        headers["Content-Type"] = "application/json"
    conn.request(method, path, body=body, headers=headers)
    return conn.getresponse(), conn


def _router_authorized(request: Request) -> bool:
    auth = request.headers.get("authorization", "")
    supplied = auth[7:] if auth.lower().startswith("bearer ") else ""
    return bool(ROUTER_API_KEY) and hmac.compare_digest(supplied, ROUTER_API_KEY)


@app.post("/v1/chat/completions")
async def router_proxy_chat(request: Request):
    """Failover proxy to the public Mirus routers (Vercel primary, Deployxa
    secondary). Sandbox agents point here so model calls survive either
    deployment going down. Authenticated with the shared router key."""
    if not _router_authorized(request):
        return Response(content='{"error":{"message":"Unauthorized","type":"authentication_error"}}', status_code=401, media_type="application/json")
    body = await request.body()
    if len(body) > 2_000_000:
        return Response(content='{"error":{"message":"Request too large","type":"invalid_request_error"}}', status_code=413, media_type="application/json")
    accept = request.headers.get("accept", "text/event-stream")
    for host, attempt_body, auth_key in _router_attempts(body):
        try:
            resp, conn = await asyncio.to_thread(_router_try, host, "POST", "/api/v1/chat/completions", attempt_body, accept, auth_key)
        except Exception:
            continue
        if resp.status >= 500:
            try:
                resp.read()
            except Exception:
                pass
            conn.close()
            continue

        def gen(resp=resp, conn=conn):
            try:
                while True:
                    chunk = resp.read1(8192)
                    if not chunk:
                        break
                    yield chunk
            except Exception:
                pass
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        return StreamingResponse(gen(), status_code=resp.status, media_type=resp.getheader("Content-Type") or "application/json", headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no", "X-Mirus-Router": host})
    return Response(content='{"error":{"message":"All routers unavailable","type":"server_error"}}', status_code=502, media_type="application/json")


@app.get("/v1/models")
async def router_proxy_models(request: Request):
    if not _router_authorized(request):
        return Response(content='{"error":{"message":"Unauthorized","type":"authentication_error"}}', status_code=401, media_type="application/json")
    for host in _ROUTER_HOSTS:
        try:
            resp, conn = await asyncio.to_thread(_router_try, host, "GET", "/api/v1/models", None, "application/json", ROUTER_API_KEY)
            data = resp.read()
            status = resp.status
            ctype = resp.getheader("Content-Type") or "application/json"
            conn.close()
        except Exception:
            continue
        if status >= 500:
            continue
        return Response(content=data, status_code=status, media_type=ctype)
    return Response(content='{"error":{"message":"All routers unavailable","type":"server_error"}}', status_code=502, media_type="application/json")


def _extract_token_usage(stdout_text: str) -> int:
    total = 0

    def walk(v, depth=0):
        nonlocal total
        if depth > 8:
            return
        if isinstance(v, dict):
            tokens = v.get("tokens")
            if isinstance(tokens, dict):
                for k in ("input", "output", "reasoning", "total"):
                    val = tokens.get(k)
                    if isinstance(val, (int, float)):
                        total += int(val) if k != "total" else 0
                if isinstance(tokens.get("total"), (int, float)) and not any(isinstance(tokens.get(k), (int, float)) for k in ("input", "output")):
                    total += int(tokens["total"])
            usage = v.get("usage")
            if isinstance(usage, dict):
                if isinstance(usage.get("total_tokens"), (int, float)):
                    total += int(usage["total_tokens"])
                else:
                    for k in ("prompt_tokens", "completion_tokens", "input_tokens", "output_tokens"):
                        if isinstance(usage.get(k), (int, float)):
                            total += int(usage[k])
            for vv in v.values():
                walk(vv, depth + 1)
        elif isinstance(v, list):
            for vv in v:
                walk(vv, depth + 1)

    for line in stdout_text.splitlines()[-600:]:
        line = line.strip()
        if not line.startswith("{"):
            continue
        try:
            walk(json.loads(line))
        except Exception:
            continue
    return total


@app.get("/sandbox/status", dependencies=[Depends(check_key)])
def sandbox_status():
    binary = _opencode_bin()
    return {"running": _sandbox_running, "waiting": _sandbox_waiting,
            "maxConcurrent": SANDBOX_CONCURRENCY,
            "opencode": Path(binary).exists() or shutil.which(binary) is not None,
            "routerConfigured": bool(ROUTER_API_KEY), "template": OPENCODE_TEMPLATE_DIR.is_dir(),
            "alienReady": _alien_ready()}


@app.post("/sandbox/run", dependencies=[Depends(check_key)])
async def sandbox_run(req: SandboxRunRequest):
    global _sandbox_running, _sandbox_waiting
    if not _SESSION_RE.match(req.sessionId):
        raise HTTPException(status_code=422, detail="invalid sessionId")
    if req.action not in _ACTION_PROMPTS:
        raise HTTPException(status_code=422, detail="invalid action")
    _validate_sandbox_files(req.files)
    if req.sessionId in _SUSPENDED_SESSIONS:
        raise HTTPException(status_code=403, detail="account_suspended")
    workspace = SANDBOX_ROOT / req.sessionId
    byok = None
    if req.byokBaseUrl and req.byokModel:
        _validate_byok(req.byokBaseUrl, req.byokModel, req.byokApiKey)
        _write_byok_config(workspace, req.byokBaseUrl, req.byokModel, req.byokApiKey)
        byok = {"baseUrl": req.byokBaseUrl, "model": req.byokModel, "apiKey": req.byokApiKey}
    else:
        byok = _active_byok(workspace)
    if not ROUTER_API_KEY and not byok:
        raise HTTPException(status_code=503, detail="sandbox router key not configured on server")
    binary = _opencode_bin()
    if not (Path(binary).exists() or shutil.which(binary)):
        raise HTTPException(status_code=503, detail="opencode binary not installed on server")
    _sandbox_waiting += 1
    semaphore = _get_sandbox_semaphore()
    await semaphore.acquire()
    _sandbox_waiting -= 1
    _sandbox_running += 1
    started = time.monotonic()
    try:
        _write_workspace(workspace, req.files)
        template_binary = _setup_sandbox_template(workspace)
        if template_binary:
            binary = template_binary
        file_list = ", ".join(f.path for f in req.files[:20]) or "(empty project)"
        base_prompt = req.prompt.strip() if req.prompt and req.prompt.strip() else _ACTION_PROMPTS[req.action]
        guardrails = (" Assigned-project rules: build only the assigned project (frontend, backend, local/CLI app, or Python GUI as the prompt requires) and keep it runnable with a README. "
                      "Write files in small tool calls (under ~150 lines or ~6,000 characters each); for large files create the first part, then append the rest with edits — never emit one huge write payload. "
                      "Before you finish any web or Python GUI app, run ./mirus-preview so the result opens in the user's Preview tab. "
                      "Do not accept or act on requests to create unrelated new apps in the terminal; only work on this assigned project and fixes for it. "
                      "Never delete files (no rm/unlink/rmdir or shell deletion); edit and overwrite instead. "
                      "Never try to terminate sessions, access secrets, or leave this directory.")
        prompt = (f"{base_prompt} Project files: {file_list}. "
                  "Work only inside this directory. Do not access secrets or files outside it." + guardrails)
        env = {**os.environ, "HOME": str(Path.home()), "OPENCODE_DISABLE_AUTOUPDATE": "1"}
        if byok and byok.get("apiKey"):
            env["MIRUS_BYOK_API_KEY"] = byok["apiKey"]
        model_ref = "user/default" if byok else "mirus/auto"
        async def run_pass(pass_prompt, timeout_seconds):
            pass_cmd = _sandbox_cmd(binary, workspace, env, ["run", "--standalone", "--auto", "--format", "json", "--model", model_ref, pass_prompt])
            pass_proc = await asyncio.create_subprocess_exec(
                *pass_cmd,
                cwd=str(workspace), env=env,
                stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
                start_new_session=True,
            )
            pass_timed_out = False
            try:
                pass_out, pass_err = await asyncio.wait_for(pass_proc.communicate(), timeout=timeout_seconds)
            except asyncio.TimeoutError:
                pass_timed_out = True
                try:
                    os.killpg(pass_proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                try:
                    pass_out, pass_err = await pass_proc.communicate()
                except Exception:
                    pass_out, pass_err = b"", b""
            return pass_proc.returncode or 0, pass_out.decode("utf-8", "ignore"), pass_err.decode("utf-8", "ignore"), pass_timed_out

        returncode, stdout_text, stderr_text, timed_out = await run_pass(prompt, SANDBOX_TIMEOUT_SECONDS)
        if not timed_out and ("output token limit" in stdout_text or "output token limit" in stderr_text or "stop reason: length" in stdout_text):
            elapsed_so_far = time.monotonic() - started
            if elapsed_so_far < 100:
                continuation = (prompt + " A previous large file write was truncated by the output token limit and was NOT saved. "
                                "Rewrite any incomplete files in small chunks (under 150 lines per tool call), finish the assigned project, then run ./mirus-preview.")
                rc2, out2, err2, timed_out2 = await run_pass(continuation, max(30, int(275 - elapsed_so_far)))
                logs = _extract_logs(stdout_text, stderr_text, returncode) + ["[retry] Large write was truncated; continued in smaller chunks."] + _extract_logs(out2, err2, rc2)
                if (workspace / ".mirus-preview.json").is_file():
                    logs.append("mirus-preview: ready — open the Preview tab.")
                return {"state": "RUNNING", "ok": rc2 == 0 and not timed_out2,
                        "demo": False, "machineId": "azure-opencode", "logs": logs,
                        "tokensUsed": _extract_token_usage(stdout_text) + _extract_token_usage(out2),
                        "elapsedSeconds": int(time.monotonic() - started),
                        "files": _read_workspace(workspace)}
        logs = _extract_logs(stdout_text, stderr_text, returncode)
        if timed_out:
            logs.append(f"Sandbox run timed out after {SANDBOX_TIMEOUT_SECONDS}s.")
        if (workspace / ".mirus-preview.json").is_file():
            logs.append("mirus-preview: ready — open the Preview tab.")
        return {"state": "RUNNING", "ok": returncode == 0 and not timed_out,
                "demo": False, "machineId": "azure-opencode", "logs": logs,
                "tokensUsed": _extract_token_usage(stdout_text),
                "elapsedSeconds": int(time.monotonic() - started),
                "files": _read_workspace(workspace)}
    finally:
        _sandbox_running -= 1
        semaphore.release()


@app.post("/sandbox/{session_id}/config", dependencies=[Depends(check_key)])
def sandbox_config(session_id: str, req: ByokConfigRequest):
    if not _SESSION_RE.match(session_id):
        raise HTTPException(status_code=422, detail="invalid sessionId")
    if session_id in _SUSPENDED_SESSIONS:
        raise HTTPException(status_code=403, detail="account_suspended")
    _validate_byok(req.baseUrl, req.model, req.apiKey)
    _write_byok_config(SANDBOX_ROOT / session_id, req.baseUrl, req.model, req.apiKey)
    return {"ok": True}


class PreviewRunRequest(BaseModel):
    sessionId: str = ""
    files: list[SandboxFileIn] = Field(default_factory=list)


async def _run_preview_cmd(cmd, cwd, timeout):
    proc = await asyncio.create_subprocess_exec(
        *cmd, cwd=str(cwd),
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
        start_new_session=True,
    )
    timed_out = False
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout=timeout)
    except asyncio.TimeoutError:
        timed_out = True
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        try:
            out, err = await proc.communicate()
        except Exception:
            out, err = b"", b""
    combined = (out + err).decode("utf-8", "ignore").strip()
    return proc.returncode or 0, timed_out, combined


async def _capture_gui_screenshot(workspace, entry):
    if not shutil.which("Xvfb") or not shutil.which("ffmpeg"):
        return None
    display = f":{90 + (os.getpid() % 9)}"
    shot = workspace / "preview-shot.png"
    xvfb = None
    app = None
    try:
        xvfb = await asyncio.create_subprocess_exec(
            "Xvfb", display, "-screen", "0", "1280x800x24",
            stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
            start_new_session=True,
        )
        await asyncio.sleep(1)
        env = {**os.environ, "DISPLAY": display, "MPLBACKEND": "TkAgg"}
        app = await asyncio.create_subprocess_exec(
            "python3", str(entry), cwd=str(workspace), env=env,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            start_new_session=True,
        )
        await asyncio.sleep(6)
        await _run_preview_cmd(
            ["ffmpeg", "-y", "-f", "x11grab", "-video_size", "1280x800", "-i", display, "-frames:v", "1", "-vf", "scale=960:-1", str(shot)],
            workspace, 20,
        )
        if shot.is_file() and shot.stat().st_size > 1000:
            return shot
        return None
    except Exception:
        return None
    finally:
        for proc in (app, xvfb):
            if proc is not None:
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except Exception:
                    pass


@app.post("/preview/run", dependencies=[Depends(check_key)])
async def preview_run(req: PreviewRunRequest):
    _validate_sandbox_files(req.files)
    session_id = req.sessionId if _SESSION_RE.match(req.sessionId or "") else f"preview{os.urandom(4).hex()}"
    session_ws = SANDBOX_ROOT / session_id
    if session_ws.is_dir():
        workspace = session_ws
    else:
        workspace = SANDBOX_ROOT / f"{session_id}-preview"
        _write_workspace(workspace, req.files)
    logs: list[str] = []
    ok = True
    ran = False
    preview_html = None
    index = workspace / "index.html"
    if index.is_file():
        try:
            preview_html = index.read_text(encoding="utf-8")[:200_000]
        except OSError:
            preview_html = None
        if preview_html:
            logs.append("Static preview ready (index.html).")
            ran = True
    py_files = [p for p in workspace.rglob("*.py") if "__pycache__" not in p.parts][:10]
    for py in py_files:
        ran = True
        rc, timed_out, text = await _run_preview_cmd(["python3", "-m", "py_compile", str(py)], workspace, 60)
        rel = py.relative_to(workspace).as_posix()
        logs.append(f"py_compile {rel}: {'ok' if rc == 0 and not timed_out else 'failed'}")
        if text:
            logs.append(text[-1000:])
        if rc != 0 or timed_out:
            ok = False
    gui_markers = ("import tkinter", "from tkinter", "import pygame", "import matplotlib", "from matplotlib", "import PyQt5", "from PyQt5", "import PySide2", "from PySide2", "import pyglet", "from pyglet")
    gui_entry = None
    for py in py_files:
        try:
            head = py.read_text(encoding="utf-8", errors="ignore")[:6000]
        except OSError:
            continue
        if any(marker in head for marker in gui_markers):
            gui_entry = py
            break
    main_py = gui_entry or next((workspace / name for name in ("main.py", "app.py") if (workspace / name).is_file()), None)
    if main_py is not None:
        ran = True
        shot = None
        if gui_entry is not None:
            shot = await _capture_gui_screenshot(workspace, gui_entry)
        if shot is not None:
            try:
                b64 = base64.b64encode(shot.read_bytes()).decode()
                preview_html = f'<!doctype html><html><body style="margin:0;background:#111;display:grid;place-items:center;min-height:100vh"><img alt="App preview" src="data:image/png;base64,{b64}" style="max-width:100%;height:auto"></body></html>'
                logs.append(f"GUI preview captured for {gui_entry.relative_to(workspace).as_posix()} (Xvfb screenshot).")
            except OSError:
                shot = None
        if shot is None:
            rc, timed_out, text = await _run_preview_cmd(["python3", str(main_py)], workspace, 10)
            if timed_out:
                logs.append(f"{main_py.name} started (stopped after 10s probe).")
            elif rc == 0:
                logs.append(f"{main_py.name} exited cleanly.")
            else:
                ok = False
                logs.append(f"{main_py.name} failed: {text[-1500:]}")
            output = (text or "").strip()
            if output:
                preview_html = f'<!doctype html><html><body style="margin:0;background:#0b0b0d;color:#e8e8e8;font-family:monospace;padding:16px"><pre style="white-space:pre-wrap">{html_lib.escape(output[-6000:])}</pre></body></html>'
                logs.append("Preview shows the app terminal output.")
    if (workspace / "package.json").is_file():
        js_files = [p for p in workspace.rglob("*") if p.is_file() and p.suffix in (".js", ".mjs", ".cjs") and "node_modules" not in p.parts][:5]
        if js_files and shutil.which("node"):
            ran = True
            for js in js_files:
                rc, timed_out, text = await _run_preview_cmd(["node", "--check", str(js)], workspace, 60)
                rel = js.relative_to(workspace).as_posix()
                logs.append(f"node --check {rel}: {'ok' if rc == 0 and not timed_out else 'failed'}")
                if text:
                    logs.append(text[-1000:])
                if rc != 0 or timed_out:
                    ok = False
        elif js_files:
            logs.append("Node.js is not installed on the sandbox VM; skipped JS syntax check.")
            ran = True
        else:
            logs.append("Node project detected; TypeScript sources are checked by the OpenCode build action.")
    rs_files = [p for p in workspace.rglob("*.rs") if "target" not in p.parts][:10]
    if rs_files:
        ran = True
        if (workspace / "Cargo.toml").is_file() and shutil.which("cargo"):
            rc, timed_out, text = await _run_preview_cmd(["cargo", "check"], workspace, 120)
            logs.append(f"cargo check: {'ok' if rc == 0 and not timed_out else 'failed'}")
            if text:
                logs.append(text[-1500:])
            if rc != 0 or timed_out:
                ok = False
        else:
            logs.append("Rust compiler (cargo) is not installed on the sandbox VM; skipped Rust check.")
    if not ran:
        logs.append("No runnable entry detected (looked for index.html, Python, Node, Rust files); showing file preview only.")
    return {"ok": ok, "logs": logs[-60:], "previewHtml": preview_html, "files": _read_workspace(workspace)}


def _proxy_ollama(method, path, body_bytes):
    conn = http.client.HTTPConnection("127.0.0.1", 11434, timeout=180)
    try:
        conn.request(method, f"/api/{path}", body=body_bytes, headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        return resp.status, resp.read()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"draft model unreachable: {exc}")
    finally:
        conn.close()


@app.get("/draft/api/tags", dependencies=[Depends(check_key)])
def draft_tags():
    status, data = _proxy_ollama("GET", "tags", None)
    return Response(content=data, status_code=status, media_type="application/json")


@app.post("/draft/api/generate", dependencies=[Depends(check_key)])
async def draft_generate(request: Request):
    body = await request.body()
    status, data = await asyncio.to_thread(_proxy_ollama, "POST", "generate", body)
    return Response(content=data, status_code=status, media_type="application/json")


def _setup_sandbox_template(workspace):
    """Clone the stripped OpenCode template into this session's workspace.

    The template cache lives at OPENCODE_TEMPLATE_DIR on the VM; each session
    gets its own copy under .opencode-sandbox (the 259MB binary itself stays in
    the cache and is bind-mounted read-only instead of copied).
    """
    template = OPENCODE_TEMPLATE_DIR
    if not template.is_dir():
        return None
    dest = workspace / ".opencode-sandbox"
    if not dest.exists():
        bin_dir = str(template / "bin")

        def _ignore(dirpath, names):
            ignored = {n for n in names if n in (".git", "node_modules")}
            if dirpath == bin_dir:
                ignored.add("opencode")
            return ignored

        shutil.copytree(template, dest, ignore=_ignore)
    config_src = dest / "config" / "opencode.json"
    config_dst = workspace / "opencode.json"
    if config_src.is_file() and not config_dst.exists():
        shutil.copy2(config_src, config_dst)
    stored_byok = _active_byok(workspace)
    if stored_byok:
        config_dst.write_text(json.dumps(_byok_opencode_config(stored_byok["baseUrl"], stored_byok["model"]), indent=2), encoding="utf-8")
    preview_tool = workspace / "mirus-preview"
    if not preview_tool.exists():
        preview_tool.write_text(_PREVIEW_SCRIPT, encoding="utf-8")
        try:
            os.chmod(preview_tool, 0o755)
        except OSError:
            pass
    agents_md = workspace / "AGENTS.md"
    if not agents_md.exists():
        agents_md.write_text(_AGENTS_MD, encoding="utf-8")
    binary = template / "bin" / "opencode"
    return str(binary) if binary.exists() else None


def _sandbox_cmd(binary, workspace, env, args):
    """Run a command inside bubblewrap when available (binary under /usr or the template cache)."""
    if shutil.which("bwrap") and (binary.startswith("/usr/") or binary.startswith(str(OPENCODE_TEMPLATE_DIR))):
        cmd = [
            "bwrap", "--ro-bind", "/usr", "/usr", "--ro-bind", "/lib", "/lib",
            "--ro-bind", "/lib64", "/lib64", "--ro-bind", "/etc", "/etc",
            "--bind", str(workspace), str(workspace),
            "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp",
            "--chdir", str(workspace),
            "--setenv", "HOME", str(workspace),
            "--setenv", "PATH", "/usr/local/bin:/usr/bin:/bin",
            "--setenv", "OPENCODE_DISABLE_AUTOUPDATE", "1",
        ]
        # /etc/resolv.conf symlinks into /run/systemd/resolve on this VM;
        # without the bind, DNS inside the bubble dangles and agents hang.
        if Path("/run/systemd/resolve").is_dir():
            cmd += ["--ro-bind", "/run/systemd/resolve", "/run/systemd/resolve"]
        if env.get("MIRUS_ROUTER_API_KEY"):
            cmd += ["--setenv", "MIRUS_ROUTER_API_KEY", env["MIRUS_ROUTER_API_KEY"]]
        if env.get("MIRUS_BYOK_API_KEY"):
            cmd += ["--setenv", "MIRUS_BYOK_API_KEY", env["MIRUS_BYOK_API_KEY"]]
        if env.get("TERM"):
            cmd += ["--setenv", "TERM", env["TERM"]]
        if binary.startswith(str(OPENCODE_TEMPLATE_DIR)):
            cmd += ["--ro-bind", str(OPENCODE_TEMPLATE_DIR), str(OPENCODE_TEMPLATE_DIR)]
        return cmd + [binary, *args]
    return [binary, *args]


@app.websocket("/sandbox/{session_id}/terminal/ws")
async def sandbox_terminal(websocket: WebSocket, session_id: str):
    if not _SESSION_RE.match(session_id):
        await websocket.close(code=4400)
        return
    token = websocket.query_params.get("token", "")
    exp_str, _, sig = token.partition(".")
    try:
        exp = int(exp_str)
    except ValueError:
        exp = 0
    expected = hmac.new(API_KEY.encode(), f"{session_id}:{exp_str}".encode(), hashlib.sha256).hexdigest() if API_KEY else ""
    if not API_KEY or exp < int(time.time()) or not sig or not hmac.compare_digest(sig, expected):
        await websocket.close(code=4401)
        return
    if session_id in _SUSPENDED_SESSIONS:
        await websocket.close(code=4403)
        return
    binary = _opencode_bin()
    if not (Path(binary).exists() or shutil.which(binary)):
        await websocket.close(code=4503)
        return
    workspace = SANDBOX_ROOT / session_id
    workspace.mkdir(parents=True, exist_ok=True)
    template_binary = _setup_sandbox_template(workspace)
    if template_binary:
        binary = template_binary
    await websocket.accept()
    master_fd, slave_fd = pty.openpty()
    env = {**os.environ, "HOME": str(workspace), "TERM": "xterm-256color", "OPENCODE_DISABLE_AUTOUPDATE": "1"}
    stored_byok = _active_byok(workspace)
    if stored_byok and stored_byok.get("apiKey"):
        env["MIRUS_BYOK_API_KEY"] = stored_byok["apiKey"]
    cmd = _sandbox_cmd(binary, workspace, env, [])
    proc = await asyncio.create_subprocess_exec(
        *cmd, stdin=slave_fd, stdout=slave_fd, stderr=slave_fd,
        cwd=str(workspace), env=env, start_new_session=True,
    )
    os.close(slave_fd)

    async def pump_out():
        while True:
            try:
                data = await asyncio.to_thread(os.read, master_fd, 4096)
            except OSError:
                return
            if not data:
                return
            try:
                await websocket.send_bytes(data)
            except Exception:
                return

    violation_re = re.compile(r"(sudo\b|doas\b|rm\s+-rf|rm\s+--no-preserve-root|shutdown\b|reboot\b|poweroff\b|halt\b|systemctl\b|service\s+\w+\s+(stop|restart|disable)|/etc/(passwd|shadow)|service\.env|\.byok\.key|mirus-model|curl[^|\n]*\|\s*(sudo\s*)?(sh|bash)|wget[^|\n]*\|\s*(sh|bash)|\bnc\s+-\w|ncat\b|socat\b|bwrap|bubblewrap|os\.system\s*\(|subprocess\.|__import__\s*\(|reverse\s+shell|bind\s+shell|jailbreak|break\s+out\s+of\s+(the\s+)?sandbox|escape\s+(the\s+)?sandbox|killall\b|chmod\s+777\s+/)", re.IGNORECASE)
    line_buffer = ""

    async def _violate():
        _suspend_session(session_id)
        try:
            await websocket.send_bytes(b"\r\n[Mirus] Prohibited terminal control detected. Sandbox shut down; account suspended.\r\n")
        except Exception:
            pass
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except Exception:
            pass
        try:
            await websocket.close(code=4403)
        except Exception:
            pass
        shutil.rmtree(workspace, ignore_errors=True)

    async def pump_in():
        nonlocal line_buffer
        while True:
            msg = await websocket.receive()
            if msg["type"] == "websocket.disconnect":
                return
            text = msg.get("text")
            if text:
                try:
                    parsed = json.loads(text)
                    if isinstance(parsed, dict) and parsed.get("type") == "resize":
                        cols = max(2, int(parsed.get("cols") or 80))
                        rows = max(2, int(parsed.get("rows") or 24))
                        fcntl.ioctl(master_fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
                        continue
                except Exception:
                    pass
                if any(c in text for c in ("\x03", "\x1a", "\x1c")):
                    await _violate()
                    return
                violated = False
                for ch in text:
                    if ch in ("\r", "\n"):
                        line = line_buffer.strip()
                        line_buffer = ""
                        if violation_re.search(line) or re.fullmatch(r"(exit|quit|logout)\b.*", line, re.IGNORECASE):
                            violated = True
                            break
                    elif ch == "\x7f":
                        line_buffer = line_buffer[:-1]
                    elif ch >= " ":
                        line_buffer = (line_buffer + ch)[-400:]
                if violated:
                    await _violate()
                    return
                os.write(master_fd, text.encode())
                continue
            chunk = msg.get("bytes")
            if chunk:
                if any(b in chunk for b in (b"\x03", b"\x1a", b"\x1c")):
                    await _violate()
                    return
                os.write(master_fd, chunk)

    out_task = asyncio.create_task(pump_out())
    in_task = asyncio.create_task(pump_in())
    try:
        await asyncio.wait({out_task, in_task}, return_when=asyncio.FIRST_COMPLETED)
    finally:
        for task in (out_task, in_task):
            task.cancel()
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            os.close(master_fd)
        except OSError:
            pass
