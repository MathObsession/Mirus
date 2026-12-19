# InstaBox agent

This small agent runs in the account's shared free-tier InstaBox machine. Mirus sends a validated project tree to `/workspaces/<session_id>` and invokes only the fixed `scaffold`, `build`, and `test` helper actions. The visitor never receives a shell, API key, machine ID, or model endpoint.

## Provisioning

Set `INSTABOX_API_KEY` on the Mirus server with machine read/write and exec access. Mirus creates or resumes one machine tagged `application=mirus`, always with `vault: false`, and reuses it across judge sessions. Keep the SDK default template sizing: the current service assigns fixed machine specs and a 30-minute idle pause. Mirus does not delete the shared machine after a project action.

`bootstrap.sh` installs bubblewrap when the VM's package manager permits it. Build and test commands run with a private mount namespace containing only the active workspace and read-only system tools, plus a network namespace disabled for project scripts. Dependency installation uses the same workspace boundary with networking enabled and lifecycle scripts disabled. If bubblewrap is unavailable, Mirus does not execute project build/test code.

To enable the optional small local assistant, provision an unmodified CPU GGUF model (0.5B–1.5B, Q4_K_M is a practical starting point) and `llama-server` inside the VM image. Set `SANDBOX_SMALL_MODEL` to the model file path or `SANDBOX_SMALL_MODEL_URL` to a public GGUF download URL. Set `SANDBOX_LLAMA_SERVER_BIN` to its path or `SANDBOX_LLAMA_SERVER_URL` to a compatible Linux binary download URL. On first start, `bootstrap.sh` downloads missing configured artifacts once and launches the model on loopback port 10010 with no GPU layers. If either artifact is missing, build and test actions still run and return deterministic diagnostics.

The helper calls the local model only to summarize build output or propose at most two small file replacements. It checks each suggested path against the workspace, allows only existing source/config files, applies no generated commands or dependencies, and reruns the same allowlisted build or test command once. The helper listens only through `127.0.0.1` inside the VM.

The free plan has a shared machine and start limits. `machine_cooldown` and rate-limit responses are returned to the drawer as clear states, with ZIP and local-folder export left available. Do not put model-provider keys or judge project secrets in the sandbox environment.
