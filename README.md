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

Open `http://localhost:3000`. Discovery ranking reads the bundled scorer bank without hosted model calls. Optional server settings enable hosted code generation and cloud sandboxes. When Ollama is available, the local model turns your project focus into a plain-language app idea; without it, Mirus uses a spark-shaped local fallback.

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

The Windows gateway files live in `inference-server/`. Copy them to `C:\Server\Mirus\inference-server`, install `inference-server/requirements.txt`, and point `PROMPT_CHAT_URL` at the local Ollama OpenAI-compatible endpoint. `start_cloudflare_tunnel.ps1` exposes only the authenticated loopback gateway. All Windows files stay under `C:\Server`. A 9B model is optional; Mode 1 stays hidden until the gateway reports a real low-usage 9B worker.

Cloudflare Quick Tunnels work without an account, but their URL changes when the process restarts and they do not support SSE. The app uses ordinary JSON requests for gateway chat. For production, create a named Cloudflare Tunnel with a public hostname pointing to `http://127.0.0.1:8000`, store its token in a restricted file inside `C:\Server`, and pass that file with `-TokenFile`. Set the resulting HTTPS origin as the server-only `C1_BLOOM_SERVER_URL`. See [Cloudflare tunnel setup](https://developers.cloudflare.com/tunnel/get-started/) and [Quick Tunnel limitations](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).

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
  Studio --> Gateway[Cloudflare Tunnel to Windows gateway]
  Studio --> Sandbox[InstaBox isolated workspaces]
```

| Part | Runs where | First-boot behavior |
| --- | --- | --- |
| Web studio and API routes | This Mac or Deployxa | No sign-in or API key required |
| Curated app catalog | Bundled with the app | Healthcare, math, developer tools, and other product domains |
| C1 Bloom bank | Local JSON artifact | Falls back to curated concepts if absent |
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
