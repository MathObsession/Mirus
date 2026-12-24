import type { LiveCombination } from "@/lib/remoteScorer";

const LOG_274 = Math.log(274);

type AzureStep = { token: number; label: string };
type AzureGenerate = { sequence: number[]; steps: AzureStep[] };
type AzureScore = { mean_loss: number };

function azureConfig() {
  const baseUrl = process.env.AZURE_MODEL_URL?.replace(/\/$/, "");
  const apiKey = process.env.AZURE_MODEL_API_KEY;
  return baseUrl && apiKey ? { baseUrl, apiKey } : null;
}

export function isAzureModelConfigured() {
  return Boolean(azureConfig());
}

async function azureRequest<T>(path: string, body: unknown, timeout: number): Promise<T | null> {
  const config = azureConfig();
  if (!config) return null;
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": config.apiKey, "ngrok-skip-browser-warning": "true" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) return null;
    return await response.json() as T;
  } catch {
    return null;
  }
}

function shortName(label: string) {
  return label.split(/\s[—–-]\s/)[0].trim().slice(0, 180);
}

/**
 * Ask the Azure-hosted coherence model for a mechanism combination seeded by
 * the topic, then score that exact sequence back through the model.
 * Viability reflects coherence (loss below uniform guessing over 273
 * clusters); blind-spot reflects surprise. Both are ranking signals only.
 */
export async function generateCoherenceCombination(topic: string, primitiveCount: number): Promise<LiveCombination | null> {
  const generated = await azureRequest<AzureGenerate>("/generate", { topic, tokens: primitiveCount + 2, greedy: false, temperature: 0.9, topk: 3 }, 45_000);
  if (!generated || !Array.isArray(generated.steps)) return null;
  const seen = new Set<number>();
  const tokens: number[] = [];
  const names: string[] = [];
  for (const step of generated.steps) {
    if (!Number.isInteger(step.token) || step.token === 273 || seen.has(step.token)) continue;
    const name = shortName(step.label ?? "");
    if (!name) continue;
    seen.add(step.token);
    tokens.push(step.token);
    names.push(name);
  }
  const count = Math.min(names.length, primitiveCount);
  if (count < 3) return null;
  const usedTokens = tokens.slice(0, count);
  const usedNames = names.slice(0, count);
  const scored = await azureRequest<AzureScore>("/score", { tokens: [273, ...usedTokens] }, 30_000);
  const meanLoss = scored && Number.isFinite(scored.mean_loss) ? scored.mean_loss : LOG_274 / 2;
  const viabilityScore = Math.max(5, Math.min(95, Math.round(((LOG_274 - meanLoss) / LOG_274) * 100)));
  const blindSpotScore = Math.max(5, Math.min(95, Math.round((meanLoss / LOG_274) * 100)));
  const coreCount = count <= 3 ? 2 : 3;
  return {
    id: `azure-${usedTokens.join("-")}`,
    primitiveCount: count,
    corePrimitives: usedNames.slice(0, coreCount),
    modularExtensions: usedNames.slice(coreCount),
    domainTags: ["Engineering systems"],
    viabilityScore,
    blindSpotScore,
  };
}
