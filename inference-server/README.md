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

The gateway checks `C1_BLOOM_API_SECRET` on every route when it is set. Keep the gateway on loopback. `start_cloudflare_tunnel.ps1` refuses to open a tunnel unless unsigned health requests return HTTP 401. Install the portable `cloudflared.exe` in `C:\Server\Mirus\tools`, then run the script to create a temporary HTTPS origin without account sign-in. Keep its log in `C:\Server\Mirus\logs\cloudflared.log`.

For a stable production hostname, create a named Cloudflare Tunnel whose public route points to `http://127.0.0.1:8000`. Store its token in a restricted file under `C:\Server` and pass `-TokenFile <path>` to the script. Set `C1_BLOOM_SERVER_URL` on the Next.js server and keep `C1_BLOOM_API_SECRET` identical on both services. Quick Tunnels change hostname on restart and do not support SSE; gateway calls in the web app use JSON responses.
