"""On-demand HTTP service for the released C1 Bloom scorer; no LLM runtime."""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
from pathlib import Path
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request

from live_scorer import generate_topic_blueprint, score_custom_spark


ROOT = Path("/opt/mirus")
SECRET = os.environ.get("C1_BLOOM_API_SECRET", "")
SCORE_LOCK = asyncio.Lock()
app = FastAPI(title="Mirus C1 Bloom Scorer", version="1.0.0", docs_url=None, redoc_url=None)
logger = logging.getLogger("uvicorn.error")


if not SECRET:
    raise RuntimeError("C1_BLOOM_API_SECRET must be set before the scorer service starts.")


async def authorize(
    request: Request,
    authorization: str | None = Header(default=None),
    x_c1_bloom_secret: str | None = Header(default=None),
) -> None:
    provided = x_c1_bloom_secret or (authorization[7:] if authorization and authorization.startswith("Bearer ") else "")
    if not hmac.compare_digest(provided, SECRET):
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/healthz")
async def health() -> dict[str, Any]:
    assets_available = all(
        (
            (ROOT / "source/generation/scoring.py").is_file(),
            (ROOT / "models/coherence_model/model.pt").is_file(),
            (ROOT / "models/availability_model/model.pt").is_file(),
            (ROOT / "data/clusters_80.json").is_file(),
            (ROOT / "c1_bloom_calibration.json").is_file(),
        )
    )
    return {"ok": assets_available, "assetsAvailable": assets_available}


@app.post("/ideate")
async def ideate(request: Request, _: None = Depends(authorize)) -> dict[str, Any]:
    body = await request.json()
    topic = str(body.get("topic", "")).strip()[:280]
    try:
        primitive_count = int(body.get("primitiveCount", 5))
        beta = float(body.get("beta", 0.5))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="invalid_parameters")
    if not topic or primitive_count not in range(3, 8) or not 0 <= beta <= 1:
        raise HTTPException(status_code=400, detail="invalid_parameters")
    avoid = body.get("avoidIds", [])
    if not isinstance(avoid, list):
        raise HTTPException(status_code=400, detail="invalid_avoid_ids")
    avoid_ids = [str(value)[:100] for value in avoid[:200] if isinstance(value, str)]
    async with SCORE_LOCK:
        try:
            return await asyncio.to_thread(generate_topic_blueprint, topic, primitive_count, beta, avoid_ids)
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        except Exception as error:
            logger.exception("C1 Bloom ideation scoring failed")
            raise HTTPException(status_code=503, detail="scorer_unavailable") from error


@app.post("/score")
async def score(request: Request, _: None = Depends(authorize)) -> dict[str, Any]:
    body = await request.json()
    spark = str(body.get("customSpark", "")).strip()[:280]
    try:
        primitive_count = int(body["primitiveCount"]) if body.get("primitiveCount") is not None else None
        max_candidates = max(1, min(5, int(body.get("maxCandidates", 1))))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="invalid_parameters")
    if not spark or (primitive_count is not None and primitive_count not in range(3, 8)):
        raise HTTPException(status_code=400, detail="invalid_parameters")
    async with SCORE_LOCK:
        try:
            return await asyncio.to_thread(score_custom_spark, spark, max_candidates, primitive_count)
        except ValueError as error:
            raise HTTPException(status_code=422, detail=str(error)) from error
        except Exception as error:
            logger.exception("C1 Bloom Custom Spark scoring failed")
            raise HTTPException(status_code=503, detail="scorer_unavailable") from error
