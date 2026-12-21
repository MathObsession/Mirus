"""Local Dell inference gateway for Mirus. No container orchestrator is required."""

from __future__ import annotations

import asyncio
import hmac
import json
import os
import shutil
import time
from pathlib import Path
from typing import Any, AsyncIterator

import httpx
import psutil
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse

from live_scorer import generate_topic_blueprint, score_custom_spark
from prompts import (
    PROMPT_ARCHITECT_EXAMPLE,
    PROMPT_ARCHITECT_SYSTEM,
    PROMPT_VERSION,
    PROJECT_CHAT_EXAMPLE,
    PROJECT_CHAT_SYSTEM,
)


app = FastAPI(title="Mirus Local Inference", version="1.0.0", docs_url=None, redoc_url=None)
PROMPT_CHAT_URL = os.environ.get("PROMPT_CHAT_URL", "http://127.0.0.1:10000/v1/chat/completions")
CODE_9B_URL = os.environ.get("CODE_9B_URL", "http://127.0.0.1:10001/v1/chat/completions")
LLAMA_SERVER_BIN = os.environ.get("LLAMA_SERVER_BIN", "llama-server")
MODEL_CODE_9B_PATH = os.environ.get("MODEL_CODE_9B_PATH", "")
CODE_9B_GPU_LAYERS = os.environ.get("CODE_9B_GPU_LAYERS", "3")
PROMPT_CHAT_MODEL = os.environ.get("MODEL_PROMPT_CHAT_NAME", "mirus-prompt-chat")
MAX_PROMPT_TOKENS = int(os.environ.get("PROMPT_CHAT_MAX_TOKENS", "4096"))
PROMPT_CAPACITY = 4

prompt_semaphore = asyncio.Semaphore(PROMPT_CAPACITY)
code9b_lock = asyncio.Lock()
score_lock = asyncio.Lock()
state_lock = asyncio.Lock()
prompt_chat_active = 0
code9b_active = 0
score_active = 0
queue_depth = 0
worker_process: asyncio.subprocess.Process | None = None
worker_started_at = 0.0
http_client = httpx.AsyncClient(timeout=httpx.Timeout(120.0, connect=4.0))


async def authorize(
    request: Request,
    authorization: str | None = Header(default=None),
    x_c1_bloom_secret: str | None = Header(default=None),
) -> None:
    expected = os.environ.get("C1_BLOOM_API_SECRET")
    if not expected:
        return
    provided = x_c1_bloom_secret or (authorization[7:] if authorization and authorization.startswith("Bearer ") else "")
    if not hmac.compare_digest(provided, expected):
        raise HTTPException(status_code=401, detail="unauthorized")


def memory_ok() -> bool:
    minimum_bytes = int(os.environ.get("DELL_MIN_AVAILABLE_RAM_BYTES", str(3 * 1024**3)))
    return psutil.virtual_memory().available >= minimum_bytes


def code9b_available() -> bool:
    return bool(MODEL_CODE_9B_PATH and Path(MODEL_CODE_9B_PATH).is_file() and shutil.which(LLAMA_SERVER_BIN))


def low_usage() -> bool:
    return code9b_available() and prompt_chat_active <= 1 and code9b_active == 0 and score_active == 0 and queue_depth == 0 and memory_ok()


@app.get("/health")
async def health(_: None = Depends(authorize)) -> dict[str, Any]:
    return {
        "ok": True,
        "reachable": True,
        "promptChatActive": prompt_chat_active,
        "promptChatCapacity": PROMPT_CAPACITY,
        "code9bActive": code9b_active,
        "code9bAvailable": code9b_available(),
        "lowUsage": low_usage(),
        "queueDepth": queue_depth,
        "scoreActive": score_active,
        "memoryOk": memory_ok(),
        "availableRamBytes": psutil.virtual_memory().available,
        "promptChatModel": PROMPT_CHAT_MODEL,
        "promptVersion": PROMPT_VERSION,
    }


def _messages(system: str, example: str, user_text: str) -> list[dict[str, str]]:
    return [
        {"role": "system", "content": system},
        {"role": "user", "content": example.split("\nExample output:")[0].replace("Example input: ", "")},
        {"role": "assistant", "content": example.split("\nExample output:\n", 1)[-1]},
        {"role": "user", "content": user_text},
    ]


async def _chat_json(messages: list[dict[str, str]], *, model_url: str = PROMPT_CHAT_URL, max_tokens: int = MAX_PROMPT_TOKENS) -> str:
    global prompt_chat_active, queue_depth
    async with state_lock:
        if code9b_active:
            raise HTTPException(status_code=503, detail="server_busy")
        queue_depth += 1
    waiting = True
    try:
        async with prompt_semaphore:
            async with state_lock:
                queue_depth = max(0, queue_depth - 1)
                waiting = False
                prompt_chat_active += 1
            try:
                try:
                    response = await http_client.post(model_url, json={"model": PROMPT_CHAT_MODEL, "messages": messages, "temperature": 0.2, "max_tokens": max_tokens, "stream": False})
                except httpx.HTTPError as error:
                    raise HTTPException(status_code=503, detail="prompt_model_unavailable") from error
                if response.status_code >= 400:
                    raise HTTPException(status_code=503, detail="prompt_model_unavailable")
                data = response.json()
                return str(data["choices"][0]["message"]["content"])
            finally:
                async with state_lock:
                    prompt_chat_active = max(0, prompt_chat_active - 1)
    finally:
        if waiting:
            async with state_lock:
                queue_depth = max(0, queue_depth - 1)


async def _stream_chat(messages: list[dict[str, str]]) -> AsyncIterator[bytes]:
    global prompt_chat_active, queue_depth
    async with state_lock:
        busy = code9b_active > 0
        if busy:
            position = 0
        else:
            queue_depth += 1
            position = queue_depth
    if busy:
        yield b'event: error\ndata: {"error":"server_busy"}\n\n'
        return
    yield f"event: queue\ndata: {json.dumps({'position': position})}\n\n".encode()
    waiting = True
    try:
        async with prompt_semaphore:
            async with state_lock:
                queue_depth = max(0, queue_depth - 1)
                waiting = False
                prompt_chat_active += 1
            try:
                try:
                    async with http_client.stream("POST", PROMPT_CHAT_URL, json={"model": PROMPT_CHAT_MODEL, "messages": messages, "temperature": 0.2, "max_tokens": MAX_PROMPT_TOKENS, "stream": True}) as response:
                        if response.status_code >= 400:
                            yield b'event: error\ndata: {"error":"prompt_model_unavailable"}\n\n'
                            return
                        async for chunk in response.aiter_bytes():
                            yield chunk
                except httpx.HTTPError:
                    yield b'event: error\ndata: {"error":"prompt_model_unavailable"}\n\n'
            finally:
                async with state_lock:
                    prompt_chat_active = max(0, prompt_chat_active - 1)
    finally:
        if waiting:
            async with state_lock:
                queue_depth = max(0, queue_depth - 1)


@app.post("/draft-prompt")
async def draft_prompt(request: Request, _: None = Depends(authorize)):
    body = await request.json()
    user_text = json.dumps({"blueprint": body.get("blueprint", {}), "customSpark": body.get("customSpark", "")}, ensure_ascii=False)
    messages = _messages(PROMPT_ARCHITECT_SYSTEM, PROMPT_ARCHITECT_EXAMPLE, user_text)
    if body.get("stream") is True:
        return StreamingResponse(_stream_chat(messages), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
    content = await _chat_json(messages)
    return {"prompt": content, "version": PROMPT_VERSION}


def parse_chat_content(content: str) -> dict[str, Any]:
    try:
        value = json.loads(content)
        if isinstance(value, dict) and isinstance(value.get("answer"), str):
            edit = value.get("edit")
            if isinstance(edit, dict) and isinstance(edit.get("path"), str) and isinstance(edit.get("content"), str):
                if edit["path"].startswith("/") or ".." in Path(edit["path"]).parts:
                    return {"answer": value["answer"], "edit": None}
            else:
                edit = None
            return {"answer": value["answer"], "edit": edit}
    except json.JSONDecodeError:
        pass
    return {"answer": content.strip()[:5000], "edit": None}


@app.post("/chat")
async def chat(request: Request, _: None = Depends(authorize)):
    body = await request.json()
    user_text = json.dumps({"blueprint": body.get("blueprint", {}), "files": body.get("files", []), "request": body.get("message", "")}, ensure_ascii=False)
    messages = _messages(PROJECT_CHAT_SYSTEM, PROJECT_CHAT_EXAMPLE, user_text)
    if body.get("stream") is True:
        return StreamingResponse(_stream_chat(messages), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
    return parse_chat_content(await _chat_json(messages))


@app.post("/score")
async def score(request: Request, _: None = Depends(authorize)):
    global score_active
    body = await request.json()
    spark = str(body.get("customSpark", "")).strip()[:280]
    try:
        primitive_count = int(body["primitiveCount"]) if body.get("primitiveCount") is not None else None
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="invalid_parameters")
    if primitive_count is not None and primitive_count not in range(3, 8):
        raise HTTPException(status_code=400, detail="invalid_parameters")
    if not spark:
        raise HTTPException(status_code=400, detail="custom_spark_required")
    if code9b_active:
        raise HTTPException(status_code=503, detail="server_busy")
    if score_lock.locked():
        raise HTTPException(status_code=503, detail="scorer_busy")
    async with score_lock:
        async with state_lock:
            score_active += 1
        try:
            return await asyncio.to_thread(score_custom_spark, spark, 5, primitive_count)
        except FileNotFoundError as error:
            raise HTTPException(status_code=503, detail="scorer_unavailable") from error
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        except Exception as error:
            raise HTTPException(status_code=500, detail="scoring_failed") from error
        finally:
            async with state_lock:
                score_active = max(0, score_active - 1)


@app.post("/ideate")
async def ideate(request: Request, _: None = Depends(authorize)):
    global score_active
    body = await request.json()
    topic = str(body.get("topic", "")).strip()[:280]
    try:
        primitive_count = int(body.get("primitiveCount", 5))
        beta = float(body.get("beta", 0.5))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="invalid_parameters")
    if not topic:
        raise HTTPException(status_code=400, detail="research_focus_required")
    if primitive_count < 3 or primitive_count > 7 or not 0 <= beta <= 1:
        raise HTTPException(status_code=400, detail="invalid_parameters")
    raw_avoid_ids = body.get("avoidIds", [])
    if not isinstance(raw_avoid_ids, list):
        raise HTTPException(status_code=400, detail="invalid_avoid_ids")
    avoid_ids = [str(value)[:100] for value in raw_avoid_ids[:200] if isinstance(value, str)]
    if code9b_active or score_lock.locked():
        raise HTTPException(status_code=503, detail="scorer_busy")
    async with score_lock:
        async with state_lock:
            score_active += 1
        try:
            return await asyncio.to_thread(generate_topic_blueprint, topic, primitive_count, beta, avoid_ids, 24)
        except FileNotFoundError as error:
            raise HTTPException(status_code=503, detail="scorer_unavailable") from error
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        except Exception as error:
            raise HTTPException(status_code=500, detail="scoring_failed") from error
        finally:
            async with state_lock:
                score_active = max(0, score_active - 1)


async def _wait_for_code_worker() -> None:
    deadline = time.monotonic() + float(os.environ.get("CODE_9B_START_TIMEOUT", "90"))
    while time.monotonic() < deadline:
        try:
            response = await http_client.get(CODE_9B_URL.rsplit("/v1/", 1)[0] + "/health", timeout=2.0)
            if response.is_success:
                return
        except httpx.HTTPError:
            pass
        await asyncio.sleep(1)
    raise HTTPException(status_code=503, detail="code_model_start_timeout")


async def _start_code_worker() -> None:
    global worker_process, worker_started_at
    if worker_process and worker_process.returncode is None:
        return
    if not MODEL_CODE_9B_PATH or not Path(MODEL_CODE_9B_PATH).is_file():
        raise HTTPException(status_code=503, detail="code_model_unavailable")
    executable = shutil.which(LLAMA_SERVER_BIN)
    if not executable:
        raise HTTPException(status_code=503, detail="llama_server_unavailable")
    worker_process = await asyncio.create_subprocess_exec(
        executable, "--model", MODEL_CODE_9B_PATH, "--host", "127.0.0.1", "--port", "10001",
        "--parallel", "1", "--ctx-size", "8192", "-ngl", CODE_9B_GPU_LAYERS,
        stdout=asyncio.subprocess.DEVNULL, stderr=asyncio.subprocess.DEVNULL,
    )
    worker_started_at = time.monotonic()
    await _wait_for_code_worker()


async def _stop_code_worker() -> None:
    global worker_process
    if worker_process and worker_process.returncode is None:
        worker_process.terminate()
        try:
            await asyncio.wait_for(worker_process.wait(), timeout=10)
        except asyncio.TimeoutError:
            worker_process.kill()
            await worker_process.wait()
    worker_process = None


@app.post("/code-9b")
async def code_9b(request: Request, _: None = Depends(authorize)):
    global code9b_active
    if code9b_lock.locked():
        raise HTTPException(status_code=503, detail="server_busy")
    if not low_usage():
        raise HTTPException(status_code=503, detail="server_busy")
    async with code9b_lock:
        async with state_lock:
            if not low_usage():
                raise HTTPException(status_code=503, detail="server_busy")
            code9b_active = 1
        try:
            body = await request.json()
            prompt = str(body.get("prompt", ""))[:24_000]
            files = body.get("files", [])
            await _start_code_worker()
            response = await http_client.post(CODE_9B_URL, json={"model": "mirus-code-9b", "messages": [{"role": "system", "content": "Generate a small, runnable starter project from the supplied engineering brief. Return JSON with an array of files, each with path, content, and language. Keep every path relative and within the project."}, {"role": "user", "content": json.dumps({"prompt": prompt, "files": files}, ensure_ascii=False)}], "temperature": 0.2, "max_tokens": 8192, "stream": False})
            if response.status_code >= 400:
                raise HTTPException(status_code=503, detail="code_model_unavailable")
            content = str(response.json()["choices"][0]["message"]["content"])
            return {"text": content, "workerSeconds": round(time.monotonic() - worker_started_at, 1)}
        finally:
            await _stop_code_worker()
            async with state_lock:
                code9b_active = 0


@app.get("/health/live")
async def live() -> JSONResponse:
    return JSONResponse({"ok": True})
