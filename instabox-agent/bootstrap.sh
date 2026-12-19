#!/usr/bin/env bash
set -euo pipefail

WORKSPACE_ROOT="${MIRUS_WORKSPACE_ROOT:-/data/home/workspaces}"
mkdir -p "$WORKSPACE_ROOT" /data/home/mirus-agent /data/home/models
chmod 0755 "$WORKSPACE_ROOT" /data/home/mirus-agent

if ! command -v bwrap >/dev/null 2>&1; then
  if command -v apt-get >/dev/null 2>&1 && [[ "$(id -u)" == "0" ]]; then
    apt-get update -qq && apt-get install -y -qq bubblewrap >/dev/null
  elif command -v sudo >/dev/null 2>&1 && sudo -n true >/dev/null 2>&1; then
    sudo apt-get update -qq && sudo apt-get install -y -qq bubblewrap >/dev/null
  fi
fi
if command -v bwrap >/dev/null 2>&1; then
  printf '%s\n' 'Isolated build runner: bubblewrap is ready.'
else
  printf '%s\n' 'Isolated build runner: bubblewrap unavailable; scaffold works and build/test will stay disabled.'
fi

MODEL_PATH="${MIRUS_SANDBOX_SMALL_MODEL:-${SANDBOX_SMALL_MODEL:-/data/home/models/mirus-sandbox-helper.gguf}}"
MODEL_URL="${MIRUS_SANDBOX_SMALL_MODEL_URL:-}"
LLAMA_URL="${MIRUS_LLAMA_SERVER_URL:-}"
LLAMA_SERVER="${MIRUS_LLAMA_SERVER_BIN:-llama-server}"
if ! command -v "$LLAMA_SERVER" >/dev/null 2>&1 && [[ -x /data/home/mirus-agent/llama/llama-server ]]; then
  LLAMA_SERVER="/data/home/mirus-agent/llama/llama-server"
fi
if [[ -n "$LLAMA_URL" && ! -x "$LLAMA_SERVER" && ! -x "/data/home/mirus-agent/llama-server" ]]; then
  curl --fail --location --retry 3 --silent --show-error "$LLAMA_URL" -o /data/home/mirus-agent/llama-server
  chmod 0755 /data/home/mirus-agent/llama-server
  LLAMA_SERVER="/data/home/mirus-agent/llama-server"
fi
if [[ -n "$MODEL_URL" ]]; then
  MODEL_PATH="/data/home/models/mirus-sandbox-helper.gguf"
  if [[ ! -s "$MODEL_PATH" ]]; then
    curl --fail --location --retry 3 --silent --show-error "$MODEL_URL" -o "$MODEL_PATH.part"
    mv "$MODEL_PATH.part" "$MODEL_PATH"
  fi
fi
if [[ -n "$MODEL_PATH" && -f "$MODEL_PATH" ]] && command -v "$LLAMA_SERVER" >/dev/null 2>&1; then
  if ! curl --silent --fail http://127.0.0.1:10010/health >/dev/null 2>&1; then
    nohup "$LLAMA_SERVER" --model "$MODEL_PATH" --alias mirus-sandbox-helper --host 127.0.0.1 --port 10010 --parallel 1 --ctx-size 4096 -ngl 0 \
      >/data/home/mirus-agent/llama-server.log 2>&1 </dev/null &
    for _ in $(seq 1 45); do
      if curl --silent --fail http://127.0.0.1:10010/health >/dev/null 2>&1; then break; fi
      sleep 1
    done
  fi
  if curl --silent --fail http://127.0.0.1:10010/health >/dev/null 2>&1; then
    printf '%s\n' 'Small helper model: RUNNING on loopback port 10010.'
  else
    printf '%s\n' 'Small helper model: unavailable; deterministic checks remain enabled.'
  fi
else
  printf '%s\n' 'Small helper model: not provisioned; deterministic checks remain enabled.'
fi
