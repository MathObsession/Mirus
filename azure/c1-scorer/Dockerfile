FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    C1_BLOOM_MODELS_DIR=/opt/mirus/models \
    ALIEN_SOURCE_DIR=/opt/mirus/source \
    C1_BLOOM_CLUSTERS_PATH=/opt/mirus/data/clusters_80.json \
    C1_BLOOM_CALIBRATION_PATH=/opt/mirus/c1_bloom_calibration.json

RUN apt-get update \
    && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY scorer-pipeline/requirements.txt /app/requirements.txt
RUN python -m pip install --upgrade pip \
    && python -m pip install numpy huggingface-hub \
    && python -m pip install torch --index-url https://download.pytorch.org/whl/cpu \
    && python -m pip install fastapi uvicorn

COPY azure/c1-scorer/bootstrap_assets.py /app/bootstrap_assets.py
RUN python /app/bootstrap_assets.py
COPY inference-server/live_scorer.py /app/live_scorer.py
COPY azure/c1-scorer/scorer_service.py /app/scorer_service.py
COPY artifacts/c1_bloom_calibration.json /opt/mirus/c1_bloom_calibration.json
RUN rm -rf /opt/mirus/data/downloads /root/.cache/pip /root/.cache/huggingface \
    && apt-get purge -y --auto-remove git \
    && useradd --system --uid 10001 --home-dir /nonexistent mirus \
    && chown -R mirus:mirus /app /opt/mirus

USER 10001
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "scorer_service:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
