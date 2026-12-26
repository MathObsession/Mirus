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
from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, WebSocket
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


class SandboxFileIn(BaseModel):
    path: str
    content: str


class SandboxRunRequest(BaseModel):
    sessionId: str
    action: str
    prompt: str = ""
    files: list[SandboxFileIn] = Field(default_factory=list)


_SESSION_RE = re.compile(r"^[A-Za-z0-9_-]{4,32}$")
_SKIP_DIRS = {".git", "node_modules", ".opencode", ".opencode-sandbox", ".cache", "__pycache__", ".next"}
_ACTION_PROMPTS = {
    "start": "Verify this project starts correctly and fix any startup errors with minimal changes. Keep the existing structure and stack.",
    "build": "Build or type-check this project and fix any build errors with minimal changes. Keep the existing structure and stack.",
    "test": "Run the project's available tests and checks, and fix straightforward failures with minimal changes. If there are no tests, verify the main entry point and report that.",
}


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


@app.get("/sandbox/status", dependencies=[Depends(check_key)])
def sandbox_status():
    binary = _opencode_bin()
    return {"running": _sandbox_running, "waiting": _sandbox_waiting,
            "maxConcurrent": SANDBOX_CONCURRENCY,
            "opencode": Path(binary).exists() or shutil.which(binary) is not None,
            "routerConfigured": bool(ROUTER_API_KEY), "template": OPENCODE_TEMPLATE_DIR.is_dir()}


@app.post("/sandbox/run", dependencies=[Depends(check_key)])
async def sandbox_run(req: SandboxRunRequest):
    global _sandbox_running, _sandbox_waiting
    if not _SESSION_RE.match(req.sessionId):
        raise HTTPException(status_code=422, detail="invalid sessionId")
    if req.action not in _ACTION_PROMPTS:
        raise HTTPException(status_code=422, detail="invalid action")
    _validate_sandbox_files(req.files)
    if not ROUTER_API_KEY:
        raise HTTPException(status_code=503, detail="sandbox router key not configured on server")
    binary = _opencode_bin()
    if not (Path(binary).exists() or shutil.which(binary)):
        raise HTTPException(status_code=503, detail="opencode binary not installed on server")
    workspace = SANDBOX_ROOT / req.sessionId
    _sandbox_waiting += 1
    semaphore = _get_sandbox_semaphore()
    await semaphore.acquire()
    _sandbox_waiting -= 1
    _sandbox_running += 1
    try:
        _write_workspace(workspace, req.files)
        template_binary = _setup_sandbox_template(workspace)
        if template_binary:
            binary = template_binary
        file_list = ", ".join(f.path for f in req.files[:20]) or "(empty project)"
        base_prompt = req.prompt.strip() if req.prompt and req.prompt.strip() else _ACTION_PROMPTS[req.action]
        prompt = (f"{base_prompt} Project files: {file_list}. "
                  "Work only inside this directory. Do not access secrets or files outside it.")
        env = {**os.environ, "HOME": str(Path.home()), "OPENCODE_DISABLE_AUTOUPDATE": "1"}
        cmd = _sandbox_cmd(binary, workspace, env, ["run", "--standalone", "--auto", "--format", "json", "--model", "mirus/auto", prompt])
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(workspace), env=env,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
            start_new_session=True,
        )
        timed_out = False
        try:
            out, err = await asyncio.wait_for(proc.communicate(), timeout=SANDBOX_TIMEOUT_SECONDS)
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
        logs = _extract_logs(out.decode("utf-8", "ignore"), err.decode("utf-8", "ignore"), proc.returncode or 0)
        if timed_out:
            logs.append(f"Sandbox run timed out after {SANDBOX_TIMEOUT_SECONDS}s.")
        return {"state": "RUNNING", "ok": proc.returncode == 0 and not timed_out,
                "demo": False, "machineId": "azure-opencode", "logs": logs,
                "files": _read_workspace(workspace)}
    finally:
        _sandbox_running -= 1
        semaphore.release()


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


@app.post("/preview/run", dependencies=[Depends(check_key)])
async def preview_run(req: PreviewRunRequest):
    _validate_sandbox_files(req.files)
    session_id = req.sessionId if _SESSION_RE.match(req.sessionId or "") else f"preview{os.urandom(4).hex()}"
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
    main_py = next((workspace / name for name in ("main.py", "app.py") if (workspace / name).is_file()), None)
    if main_py is not None:
        ran = True
        rc, timed_out, text = await _run_preview_cmd(["python3", str(main_py)], workspace, 10)
        if timed_out:
            logs.append(f"{main_py.name} started (stopped after 10s probe).")
        elif rc == 0:
            logs.append(f"{main_py.name} exited cleanly.")
        else:
            ok = False
            logs.append(f"{main_py.name} failed: {text[-1500:]}")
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
    return {"ok": ok, "logs": logs[-60:], "previewHtml": preview_html}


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
            await websocket.send_bytes(data)

    async def pump_in():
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
                os.write(master_fd, text.encode())
                continue
            chunk = msg.get("bytes")
            if chunk:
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
