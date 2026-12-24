# Mirus

Mirus is a local-first studio for turning a coding idea into a buildable app blueprint, then into an editable project. Describe a user and task—such as helping nurses organize shift handoffs or helping students debug algebra steps—and Mirus selects a matching product concept. It connects 3–7 proven **Technical Primitives** into a **Core Engine**, keeps supporting features in **Modular Extensions**, and shows **Viability Score** and **Blind-Spot Score** as ranking signals.

Mirus is a **Combinatorial Invention Engine**. It combines established mechanisms into software concepts and lets a person steer the result with a Custom Spark. It does not claim to discover new fundamental science.

## Run on this Mac

Requires Node.js 20.9 or newer. Ollama and model files are optional; the web app, ideation, local starter files, prompt inspector, chat fallback, ZIP export, folder sync, and simulated sandbox work without credentials or a model server.

```sh
npm install
cp .env.example .env.local
npm run dev
```

Open `http://localhost:3000` for the landing page; the workspace lives at `http://localhost:3000/studio`. Discovery ranking reads the bundled scorer bank without hosted model calls. Optional server settings enable hosted code generation and cloud sandboxes. When Ollama is available, the local model turns your project focus into a plain-language app idea; without it, Mirus uses a spark-shaped local fallback.

### Optional local Ollama models

Install Ollama for macOS, start its local service, then pull the default unmodified coding model:

```sh
ollama pull qwen2.5-coder:3b
```

The same model powers app-idea drafting, project chat, and code generation by default. Set `OLLAMA_CHAT_MODEL` and `OLLAMA_CODE_MODEL` separately in `.env.local` to use other local models. If Ollama or a model is missing, Mirus returns an editable, spark-shaped starter project instead of failing. For healthcare examples, starter content uses synthetic workflows and does not offer diagnosis or treatment advice.

### Optional C1 Bloom scorer bank

The repository includes a compact pre-scored bank in `artifacts/c1_bloom_bank.json`. To regenerate it with the released checkpoints, install Python 3.11+, then run:

```sh
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install -r scorer-pipeline/requirements.txt
python3 scorer-pipeline/download_and_sample.py --device auto
```

The app lazy-loads that bank for coding-tool blueprints. If the artifact is unavailable, it uses curated app concepts. Health and math prompts stay in their requested subject. When Ollama is available, it translates the selected Technical Primitives into one practical app feature without turning the product into a research tool. Pair Spark uses the same path, updates the project files, and carries the request into the build brief.

The sampling pipeline uses the researchers' released pre-trained weights and keeps the released cluster vocabulary frozen. It does not fine-tune, adapt, or train any model. The scorer ranks combinations; the local model explains how those mechanisms could support a familiar, useful app workflow.

## Phase plan

**Phase 1 · Mac web app and local C1 Bloom integration** is the current scope: the three-zone studio, app-focused ideation, domain-aware Custom Spark matching, local scorer bank, prompt inspector, optional Ollama project chat and code generation, project file editing, ZIP and local-folder exports, and a clearly simulated sandbox. Missing models and secrets do not block first boot.

**Phase 2 · Deployment and server migration** is now wired for the host pool, InstaBox sandbox, Windows inference gateway, and Deployxa. The Mac remains the default development path. Remote components are optional at runtime and return clear local fallbacks when unavailable.

### Server migration runbook

The host pool is configured only on the Next.js server. It supports up to seven OpenAI-compatible providers with round-robin selection and failover. Provider keys never enter client bundles. One successful Host Pool project generation is allowed per rolling seven days; reservations are released when all providers fail. Set `QUOTA_REDIS_URL` and `QUOTA_REDIS_TOKEN` for persistence across Deployxa instances. Without Redis, the app uses `.data/weekly_quota.json`; free-tier ephemeral disks can reset that file after a restart.

The optional OpenAI-compatible gateway uses one server-side `MIRUS_ROUTER_API_KEY` and the same provider pool. Set it as a Deployxa secret, then use `https://mirus.deployxa.online/api/v1` as the base URL with model `mirus-auto`. The endpoints are `/models` and `/chat/completions`; they accept bearer auth, fail over across providers, limit requests to 30 per minute per key/IP on each instance, cap request size and output tokens, and currently return non-streaming completions. Provider keys never go to the browser or appear in logs.

The Windows gateway files live in `inference-server/`. Copy them to `C:\Server\Mirus\inference-server`, install `inference-server/requirements.txt`, and point `PROMPT_CHAT_URL` at the local Ollama OpenAI-compatible endpoint. The gateway listens on loopback and requires the shared `C1_BLOOM_API_SECRET`. Keep all Windows files under `C:\Server`. A 9B model is optional; Mode 1 stays hidden until the gateway reports a real low-usage 9B worker.

The Dell exposes the authenticated gateway through Tailscale Funnel. After enabling Funnel for the machine in the tailnet, run `tailscale funnel --bg --https=443 http://127.0.0.1:8000` and check it with `tailscale funnel status`. Set the stable `https://<machine>.<tailnet>.ts.net` origin as the server-only `C1_BLOOM_SERVER_URL`. Windows startup tasks keep the gateway and prompt model running; the Tailscale service retains the Funnel configuration. The public endpoint still rejects requests without the application secret. See [Tailscale Funnel](https://tailscale.com/kb/1223/funnel/).

### Optional Azure C1 Bloom scorer

Azure hosts only the released C1 Bloom scorer, never an LLM. The default app continues to use the local pre-scored bank, so Azure can be left completely unused. `azure/c1-scorer/` provides a pinned Docker image and Bicep deployment. The Container App is configured with `minReplicas: 0`, `maxReplicas: 1`, one HTTP concurrency slot, 1 CPU / 2 GiB memory, and no always-on replica or dedicated VM. Azure Container Apps Consumption includes a monthly free grant, and a scale-to-zero app does not accrue container compute while idle. Region availability can vary by subscription policy; pass an allowed region through the Bicep `location` parameter. Keep the app at one replica and delete the resource group when the scorer is no longer needed.

The image is published by `.github/workflows/publish-c1-scorer.yml` to GHCR. After that workflow succeeds, deploy it only when you want live Custom Spark scoring:

```sh
az group create --name mirus-c1-scorer-rg --location eastasia
az deployment group create --resource-group mirus-c1-scorer-rg \
  --template-file azure/c1-scorer/main.bicep \
  --parameters location=eastasia image=ghcr.io/mathobsession/mirus-c1-scorer:latest @./secure-scorer.parameters.json
```

Create `secure-scorer.parameters.json` with the `c1BloomApiSecret` parameter, restrict it to your user with mode `600`, and remove it after deployment. Set the deployment output `scorerUrl` as server-only `C1_BLOOM_SCORER_URL` and store the same secret as `C1_BLOOM_SCORER_SECRET` in Deployxa. If those variables are absent, the app never calls Azure and stays fully local. Do not set a minimum replica or add a GPU profile; the service uses CPU only and cold starts are expected.

The InstaBox integration provisions one `agent-browser` VM and gives every session a validated `/data/home/workspaces/<session_id>` directory. Build and test actions run through the allowlisted `sandbox_helper.py` with bubblewrap when available. If the API key is absent or the free tier is cooling down, Mirus keeps the simulated preview and local export controls available.

For Deployxa, create or link a project to the repository, set the server environment variables with `deployxa env set` or `deployxa env push`, then run `deployxa deploy <project-id> .`. Do not commit `.env.local`; the repository ignore rules already exclude it.

## Architecture

```mermaid
flowchart LR
  User[Developer on this Mac] --> Studio[Next.js Mirus Studio]
  Studio --> Intent[Domain-aware app matching]
  Intent --> Catalog[Curated healthcare, math, and software blueprints]
  Intent --> Bank[Pre-scored C1 Bloom bank]
  Studio --> Ollama[Optional local Ollama]
  Ollama --> Chat[Project chat and file generation]
  Studio --> Starter[Local domain-specific project files]
  Studio --> Export[ZIP export and local folder sync]
  Studio --> Demo[Simulated sandbox checks]
  Pipeline[Scorer pipeline · frozen released weights] --> Bank
  Studio --> Hosting[Deployxa production hosting]
  Studio --> Pool[Server-side provider pool]
  Studio --> Gateway[Tailscale Funnel to Windows gateway]
  Studio --> LiveScorer[Optional Azure C1 Bloom scorer · scale to zero]
  Studio --> Sandbox[InstaBox isolated workspaces]
```

| Part | Runs where | First-boot behavior |
| --- | --- | --- |
| Web studio and API routes | This Mac or Deployxa | No sign-in or API key required |
| Curated app catalog | Bundled with the app | Healthcare, math, developer tools, and other product domains |
| C1 Bloom bank | Local JSON artifact | Falls back to curated concepts if absent |
| Optional live scorer | Azure Container Apps, CPU, min 0 / max 1 | Only called for live Custom Spark scoring; absent by default |
| Ollama chat and code model | Optional local process | Deterministic chat and editable starter project remain available |
| ZIP, folder sync, sandbox preview | Browser, Next.js, and optional InstaBox | ZIP works broadly; folder sync uses browser support; missing InstaBox stays simulated |

## Attribution

The scorer pipeline is based on Alejandro H. Artiles et al., *The Alien Space of Science: Sampling Coherent but Cognitively Unavailable Research Directions*, arXiv:2603.01092. Mirus uses the released checkpoints and upstream MIT-licensed implementation without training or modification. See the [paper](https://arxiv.org/abs/2603.01092), [upstream implementation](https://github.com/alejandrohdez00/alien-space-of-science), and [released model collection](https://huggingface.co/collections/alejandrohdez/alien-space-of-science). The research code and checkpoints retain their upstream MIT attribution; Mirus presents outputs as product blueprints built from Technical Primitives.

## Checks

```sh
npm run typecheck
npm run lint
npm run build
python3 -m py_compile scorer-pipeline/*.py inference-server/*.py instabox-agent/*.py
```

## GenHacks 2026 checklist

- Publish the repository and verify a clean install using the instructions above.
- Write the Devpost description around the coding-app ideation problem, local-first implementation, and honest model use.
- Record a video no longer than three minutes and enable YouTube or Vimeo embedding.
- Opt in to **Best Use of Deployxa** during submission.
- Submit before Dec 26, 2026 at 5:00 PM EST / Dec 27, 2026 at 3:30 AM IST.
