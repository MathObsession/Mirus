import type { LiveCombination } from "@/lib/remoteScorer";

const LOG_274 = Math.log(274);

type AzureStep = { token: number; label: string };
type AzureGenerate = { sequence: number[]; steps: AzureStep[] };
type AzureScore = { mean_loss: number };
type AlienScore = { availability: number[]; unavailability: number[] };

function azureConfig() {
  const baseUrl = process.env.AZURE_MODEL_URL?.replace(/\/$/, "");
  const apiKey = process.env.AZURE_MODEL_API_KEY;
  return baseUrl && apiKey ? { baseUrl, apiKey } : null;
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

function percentile(values: number[], value: number) {
  if (values.length <= 1) return 0.5;
  const below = values.filter((item) => item < value).length;
  return Math.min(1, Math.max(0, below / (values.length - 1)));
}

function zScores(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length);
  const std = Math.sqrt(variance) || 1;
  return values.map((value) => (value - mean) / std);
}

type Candidate = { tokens: number[]; names: string[]; viabilityScore: number; coherence: number };

/**
 * Alien Space of Science scorer: sample atom combinations from the Azure
 * coherence model (same 273-atom vocabulary), then rank them with the
 * two-tower availability model (median top-10 author cosine over 39,791
 * authors). Blind-spot is pool-relative unavailability — a trained
 * cognitive-availability signal, not lexical distance. Ranking signals only.
 */
export async function generateAlienCombination(topic: string, primitiveCount: number, beta: number, avoidIds: string[]): Promise<LiveCombination | null> {
  const candidates: Candidate[] = [];
  const seenKeys = new Set<string>();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const generated = await azureRequest<AzureGenerate>("/generate", { topic, tokens: primitiveCount + 2, greedy: false, temperature: 0.9 + attempt * 0.06, topk: 3 }, 25_000);
    if (!generated || !Array.isArray(generated.steps)) continue;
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
    if (count < 3) continue;
    const usedTokens = tokens.slice(0, count);
    const usedNames = names.slice(0, count);
    const key = [...usedTokens].sort((a, b) => a - b).join("-");
    if (seenKeys.has(key) || avoidIds.includes(`alien-${key}`)) continue;
    seenKeys.add(key);
    const scored = await azureRequest<AzureScore>("/score", { tokens: [273, ...usedTokens] }, 20_000);
    const meanLoss = scored && Number.isFinite(scored.mean_loss) ? scored.mean_loss : LOG_274 / 2;
    candidates.push({
      tokens: usedTokens,
      names: usedNames,
      viabilityScore: Math.max(5, Math.min(95, Math.round(((LOG_274 - meanLoss) / LOG_274) * 100))),
      coherence: -meanLoss,
    });
  }
  if (candidates.length < 3) return null;
  const alien = await azureRequest<AlienScore>("/alien/score", { sets: candidates.map((candidate) => [...candidate.tokens].sort((a, b) => a - b)) }, 60_000);
  if (!alien || !Array.isArray(alien.unavailability) || alien.unavailability.length !== candidates.length) return null;
  const unavailability = candidates.map((_, index) => alien.unavailability[index] ?? 0);
  const coherences = candidates.map((candidate) => candidate.coherence);
  const zCoherence = zScores(coherences);
  const zUnavailability = zScores(unavailability);
  const stopWords = new Set(["with", "from", "that", "this", "tool", "tools", "make", "build", "help", "helps", "users", "user"]);
  const topicTokens = new Set(topic.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
  for (const word of stopWords) topicTokens.delete(word);
  const relevances = candidates.map((candidate) => {
    const atomTokens = new Set(candidate.names.join(" ").toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
    let hits = 0;
    for (const token of topicTokens) if (atomTokens.has(token)) hits += 1;
    return topicTokens.size ? hits / Math.sqrt(topicTokens.size) : 0;
  });
  const zRelevance = zScores(relevances);
  // Alien fusion is pool-relative: rank candidates by (1-beta)*z(coherence)
  // + beta*z(unavailability) over the sampled pool, then map the winner's
  // pool percentiles onto the shared 0-100 score scale.
  let bestIndex = 0;
  let bestFusion = -Infinity;
  for (let index = 0; index < candidates.length; index += 1) {
    const fusion = (1 - beta) * zCoherence[index] + beta * zUnavailability[index] + 0.75 * zRelevance[index];
    if (fusion > bestFusion) {
      bestFusion = fusion;
      bestIndex = index;
    }
  }
  const best = candidates[bestIndex];
  const viabilityScore = Math.max(5, Math.min(95, Math.round(50 + 45 * percentile(coherences, coherences[bestIndex]))));
  const blindSpotScore = Math.max(5, Math.min(95, Math.round(50 + 45 * percentile(unavailability, unavailability[bestIndex]))));
  const coreCount = best.names.length <= 3 ? 2 : 3;
  return {
    id: `alien-${[...best.tokens].sort((a, b) => a - b).join("-")}`,
    primitiveCount: best.names.length,
    corePrimitives: best.names.slice(0, coreCount),
    modularExtensions: best.names.slice(coreCount),
    domainTags: ["Engineering systems"],
    viabilityScore,
    blindSpotScore,
  };
}
