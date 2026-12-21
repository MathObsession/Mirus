import { classifyProductDomain } from "@/lib/ideaSelection";
import { sanitizeProductText } from "@/lib/productLanguage";
import type { Blueprint, Primitive } from "@/lib/types";

export type LiveCombination = {
  id?: string;
  primitiveCount: number;
  corePrimitives: string[];
  modularExtensions: string[];
  domainTags: string[];
  viabilityScore: number;
  blindSpotScore: number;
};

let lastScorerStatus = "idle";

function scorerConfig() {
  const baseUrl = process.env.C1_BLOOM_SCORER_URL?.replace(/\/$/, "");
  const secret = process.env.C1_BLOOM_SCORER_SECRET;
  return baseUrl && secret ? { baseUrl, secret } : null;
}

export function isLiveScorerConfigured() {
  return Boolean(scorerConfig());
}

export function getLiveScorerStatus() {
  return scorerConfig() ? lastScorerStatus : "not_configured";
}

async function scorerRequest<T>(path: string, body: unknown, timeout: number): Promise<T | null> {
  const config = scorerConfig();
  if (!config) {
    lastScorerStatus = "not_configured";
    return null;
  }
  try {
    const response = await fetch(`${config.baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-c1-bloom-secret": config.secret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) {
      lastScorerStatus = `http_${response.status}`;
      return null;
    }
    const value = await response.json() as T;
    lastScorerStatus = "ok";
    return value;
  } catch (error) {
    lastScorerStatus = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError") ? "timeout" : "network_error";
    return null;
  }
}

function validCombination(value: unknown): value is LiveCombination {
  if (!value || typeof value !== "object") return false;
  const row = value as Partial<LiveCombination>;
  return Number.isInteger(row.primitiveCount)
    && (row.primitiveCount ?? 0) >= 3 && (row.primitiveCount ?? 0) <= 7
    && Array.isArray(row.corePrimitives) && row.corePrimitives.length >= 2 && row.corePrimitives.length <= 3
    && row.corePrimitives.every((item) => typeof item === "string" && item.length <= 180)
    && Array.isArray(row.modularExtensions) && row.modularExtensions.length <= 4
    && row.modularExtensions.every((item) => typeof item === "string" && item.length <= 180)
    && row.corePrimitives.length + row.modularExtensions.length === row.primitiveCount
    && Array.isArray(row.domainTags) && row.domainTags.every((item) => typeof item === "string" && item.length <= 80)
    && Number.isFinite(row.viabilityScore) && Number.isFinite(row.blindSpotScore);
}

export async function generateLiveBlueprint(topic: string, primitiveCount: number, beta: number, avoidIds: string[]) {
  const response = await scorerRequest<unknown>("/ideate", { topic, primitiveCount, beta, avoidIds }, 180_000);
  const candidate = response && typeof response === "object" && Array.isArray((response as { scores?: unknown[] }).scores)
    ? (response as { scores: unknown[] }).scores[0]
    : response;
  if (validCombination(candidate)) return candidate;
  if (response) lastScorerStatus = "invalid_response";
  return null;
}

export async function scoreLiveSpark(customSpark: string, primitiveCount: number) {
  const response = await scorerRequest<{ scores?: unknown[] }>("/score", { customSpark, primitiveCount, maxCandidates: 1 }, 180_000);
  const candidate = response?.scores?.[0];
  if (validCombination(candidate)) return candidate;
  if (response) lastScorerStatus = "invalid_response";
  return null;
}

function primitive(name: string, index: number, extension: boolean, domain: string): Primitive {
  const cleanName = sanitizeProductText(name).slice(0, 64);
  return {
    name: cleanName,
    domain,
    role: extension ? "Optional extension" : ["Primary mechanism", "Trust boundary", "Data path"][index] ?? "Primary mechanism",
    description: `${cleanName} supports the requested product workflow.`,
  };
}

export function applyLiveCombination(seed: Blueprint, combination: LiveCombination, topic: string): Blueprint {
  const domainTags = combination.domainTags.map((tag) => sanitizeProductText(tag)).filter(Boolean);
  const domain = domainTags[0] || "Engineering systems";
  const corePrimitives = combination.corePrimitives.map((name, index) => primitive(name, index, false, domain));
  const modularExtensions = combination.modularExtensions.map((name, index) => primitive(name, index, true, domain));
  const productDomain = classifyProductDomain(topic);
  const liveSeed: Blueprint = {
    ...seed,
    id: combination.id || `${seed.id}-live`,
    corePrimitives,
    modularExtensions,
    primitiveCount: combination.primitiveCount,
    viabilityScore: combination.viabilityScore,
    blindSpotScore: combination.blindSpotScore,
    domainTags: domainTags.length ? domainTags : [domain],
    productDomain: productDomain === "general" ? seed.productDomain : productDomain,
    scope: combination.primitiveCount <= 5 ? "48-HOUR MVP" : "MULTI-WEEK BUILD",
  };
  const core = corePrimitives.map((item) => `- ${item.name}: ${item.description}`).join("\n");
  const extensions = modularExtensions.map((item) => `- ${item.name}: ${item.description}`).join("\n") || "- No optional extensions for the first release.";
  return {
    ...liveSeed,
    sampleFiles: liveSeed.sampleFiles.map((file) => file.path === "README.md"
      ? { ...file, content: `# ${liveSeed.title}\n\n${liveSeed.thesis}\n\n## Core Engine\n${core}\n\n## Modular Extensions\n${extensions}\n\n## User focus\n${sanitizeProductText(topic)}\n` }
      : file),
  };
}
