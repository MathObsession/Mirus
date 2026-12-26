import type { Blueprint } from "@/lib/types";
import { classifyProductDomain } from "@/lib/ideaSelection";
import { describeBlueprintBenefit } from "@/lib/productConcept";
import { sanitizeProductText } from "@/lib/productLanguage";
import type { ProductIdeaDraft } from "@/lib/localOllama";

function nimConfig() {
  const apiKey = process.env.NVIDIA_NIM_API_KEY?.trim();
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: (process.env.NVIDIA_NIM_BASE_URL?.trim() || "https://integrate.api.nvidia.com/v1").replace(/\/$/, ""),
    model: process.env.NVIDIA_NIM_MODEL?.trim() || "meta/llama-3.3-70b-instruct",
  };
}

export function isNimConfigured() {
  return Boolean(nimConfig());
}

const JARGON = /\b(attestation|causal graph|cognitive|consensus|cryptographic|differential privacy|erasure coding|federated|geospatial|infrastructure|merkle|orchestration|provenance|quadtree|reconciliation|replica state|telemetry|temporal logic|threshold signature|vector index)\b/i;

/**
 * Product-direction draft via NVIDIA NIM (OpenAI-compatible): turn a scored
 * mechanism combination into one familiar, useful web app concept. Strictly
 * validated; any failure returns null and callers fall back to templates.
 */
export async function draftWithNim(topic: string, blueprint: Blueprint, avoidTitles: string[] = []): Promise<ProductIdeaDraft | null> {
  const config = nimConfig();
  if (!config) return null;
  const productBenefit = describeBlueprintBenefit(blueprint);
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.45,
      max_tokens: 500,
      messages: [
        {
          role: "system",
          content: "You turn research mechanism combinations into one practical app concept for the user's exact request. Health requests stay about health; math requests stay about math or learning; other requests stay in their subjects. Start with a common user problem, name the intended user, then explain the useful feature and its result. Keep it buildable as a focused web app and understandable outside software engineering. Never name technical mechanisms in the title or product description. Do not make it AI-powered unless the request asks for AI. For health ideas, organize user-provided or clinician-provided information only; never diagnose or recommend treatment. Use a plain descriptive title made from common words; do not invent a brand name. Return JSON only: {\"title\":\"...\",\"thesis\":\"...\"} with a 2 to 6 word title and a plain-language thesis of 25 to 55 words.",
        },
        {
          role: "user",
          content: `User request: ${topic}\nUseful feature supported by the selected mechanisms: ${productBenefit}${avoidTitles.length ? `\nUse a different direction from these recent ideas: ${avoidTitles.slice(0, 12).join("; ")}` : ""}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(45_000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) return null;
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const raw = (data.choices?.[0]?.message?.content ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let parsed: { title?: unknown; thesis?: unknown };
  try { parsed = JSON.parse(raw) as { title?: unknown; thesis?: unknown }; } catch { return null; }
  if (typeof parsed.title !== "string" || typeof parsed.thesis !== "string") return null;
  const title = sanitizeProductText(parsed.title.trim()).replace(/[\r\n\t]+/g, " ").slice(0, 72);
  let thesis = sanitizeProductText(parsed.thesis.trim().replace(/[\r\n\t]+/g, " ")).slice(0, 520);
  if (thesis.split(/\s+/).length < 16) thesis = `${thesis} ${productBenefit}`.slice(0, 520);
  const domain = classifyProductDomain(topic);
  const ideaText = `${title} ${thesis}`;
  const domainMatches = domain === "healthcare" ? /\b(health|appointment|medicine|medication|care|wellness|patient|clinic)\b/i
    : domain === "mathematics" ? /\b(math|algebra|equation|geometry|fraction|calculus|student|formula)\b/i
      : null;
  const namesMechanisms = blueprint.corePrimitives.concat(blueprint.modularExtensions).some((item) => item.name.length > 8 && thesis.toLowerCase().includes(item.name.toLowerCase()));
  const asksForAI = /\b(ai|artificial intelligence|llm|chatbot|machine learning)\b/i.test(topic);
  const addsUnaskedAI = !asksForAI && /\b(ai-powered|ai-driven|artificial intelligence|language model|chatbot|machine learning)\b/i.test(ideaText);
  const titleWords = title.split(/\s+/);
  const genericTitleWords = new Set(["health", "system", "tool", "tools", "app", "apps", "platform", "manager", "tracker", "planner", "helper", "assistant", "software", "project", "board", "dashboard", "diagnosis", "treatment"]);
  const titleTokens = titleWords.map((word) => word.toLowerCase().replace(/[^a-z0-9-]/g, "")).filter((word) => word.length >= 4 && !genericTitleWords.has(word));
  const topicTokens = new Set(topic.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
  const blueprintTokens = new Set(blueprint.title.toLowerCase().match(/[a-z0-9]{4,}/g) ?? []);
  const hasSpecificTitleToken = titleTokens.some((word) => topicTokens.has(word) || blueprintTokens.has(word));
  if (title.length < 4 || titleWords.length < 2 || titleWords.length > 10 || thesis.length < 35 || thesis.split(/\s+/).length < 16 || JARGON.test(ideaText) || namesMechanisms || addsUnaskedAI || !hasSpecificTitleToken || domainMatches && !domainMatches.test(ideaText)) return null;
  return { title, thesis };
}
