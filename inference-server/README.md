# Dell 7570 Inference Gateway

This local FastAPI gateway fronts one persistent prompt/chat model and one exclusive on-demand code model. Both bind to loopback; the 9B worker starts only after a low-usage health check, accepts one job, and exits afterward to release memory.

## Local setup

1. Install Python 3.11+, `llama-server`, and the released Mirus scorer assets.
2. Create a virtual environment and install `inference-server/requirements.txt` plus `scorer-pipeline/requirements.txt`.
3. Set `MODEL_PROMPT_CHAT_PATH` to a 2B–3B GGUF and `MODEL_CODE_9B_PATH` to a quantized 9B GGUF. Set `C1_BLOOM_API_SECRET` to a random secret.
4. Set optional `PROMPT_CHAT_GPU_LAYERS` and `CODE_9B_GPU_LAYERS` for the local GPU/RAM balance.
5. Run `inference-server/start_dell_servers.ps1` from PowerShell.

The 2B–3B process uses four parallel slots with an 8192-token context on port 10000. The 9B process uses a single slot and starts on port 10001 only for a gated request. Tune GPU layer counts for the actual GGUF and driver. A 9B model exceeds 4 GB VRAM, so it uses a small GPU layer count and host RAM; keep several GB of RAM available.

`/health` reports prompt/chat activity, 9B availability and activity, queue depth, RAM headroom, and the `lowUsage` gate. Mode 1 is only offered when the 9B model and `llama-server` are installed and the machine reports safe headroom. `/draft-prompt` and `/chat` accept `stream: true` for SSE queue and token events. `/score` loads the released weights from the paths supplied by the scorer pipeline; if weights or calibration are absent it returns an explicit unavailable status.

The gateway checks `C1_BLOOM_API_SECRET` on every route when it is set. Keep it bound to loopback. The Tailscale Funnel is the persistent public HTTPS entry point; it forwards to `http://127.0.0.1:8000` while preserving the gateway's authentication check. Run `setup_tailscale_funnel.ps1` once from an elevated PowerShell session after signing in and enabling Funnel for the machine. Verify it with `tailscale funnel status`.

Set `C1_BLOOM_SERVER_URL` on the Next.js server to the machine's stable `https://<machine>.<tailnet>.ts.net` hostname. Keep `C1_BLOOM_API_SECRET` identical on both services. The Dell startup tasks should keep the gateway and prompt model running after reboot; the Tailscale service retains the Funnel configuration. If you stop the Dell, the gateway is unavailable until it wakes, while the web app falls back cleanly.
