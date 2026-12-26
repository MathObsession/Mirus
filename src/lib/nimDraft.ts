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
    model: process.env.NVIDIA_NIM_MODEL?.trim() || "qwen/qwen4-35b-a3b",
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
  if (!config) { console.warn("[nim] not configured"); return null; }
  const productBenefit = describeBlueprintBenefit(blueprint);
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.45,
      max_tokens: 1500,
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
    signal: AbortSignal.timeout(90_000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) { console.warn(`[nim] http ${response.status}`); return null; }
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const raw = (data.choices?.[0]?.message?.content ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  let parsed: { title?: unknown; thesis?: unknown };
  try { parsed = JSON.parse(raw) as { title?: unknown; thesis?: unknown }; } catch { console.warn("[nim] parse failed", { rawLength: raw.length }); return null; }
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
  const domainSynonyms: Record<string, string[]> = {
    healthcare: ["medication", "medicine", "dose", "dosage", "pill", "prescription", "prescriptions", "reminder", "reminders", "schedule", "appointment", "clinic", "patient", "patients", "care", "wellness", "therapy"],
    mathematics: ["math", "mathematics", "algebra", "geometry", "calculus", "fraction", "fractions", "equation", "equations", "formula", "formulas", "homework", "student", "students", "practice", "problem", "problems", "tutor"],
    "developer-tools": ["code", "coding", "developer", "developers", "api", "software", "bug", "debug", "build", "deploy", "test", "tests", "contract", "drift", "service", "services"],
    finance: ["budget", "expense", "expenses", "spending", "saving", "savings", "money", "finance", "invoice", "payment", "payments"],
    cybersecurity: ["account", "accounts", "password", "security", "privacy", "access", "login", "threat", "risk"],
    logistics: ["delivery", "deliveries", "package", "packages", "shipment", "inventory", "stock", "route", "routes"],
  };
  const domainTokens = new Set(domainSynonyms[domain] ?? []);
  const hasSpecificTitleToken = titleTokens.some((word) => topicTokens.has(word) || blueprintTokens.has(word) || domainTokens.has(word));
  const invalid = title.length < 4 || titleWords.length < 2 || titleWords.length > 10 || thesis.length < 35 || thesis.split(/\s+/).length < 16 || JARGON.test(ideaText) || namesMechanisms || addsUnaskedAI || !hasSpecificTitleToken || domainMatches && !domainMatches.test(ideaText);
  if (invalid) {
    console.warn("[nim] validation failed", {
      titleLength: title.length, titleWords: titleWords.length, thesisWords: thesis.split(/\s+/).length,
      jargon: JARGON.test(ideaText), namesMechanisms, addsUnaskedAI, hasSpecificTitleToken,
      domainOk: !domainMatches || domainMatches.test(ideaText),
    });
    return null;
  }
  return { title, thesis };
}

/**
 * Ask Qwen (via NIM) to write the actual build prompt for the coding agent
 * from just the project idea — instead of a hardcoded template. Returns
 * plain-text prompt or null (callers fall back to the template).
 */
export async function writeBuildPromptWithNim(topic: string, blueprint: Blueprint): Promise<string | null> {
  const config = nimConfig();
  if (!config) return null;
  const benefit = describeBlueprintBenefit(blueprint);
  const mechanisms = [...blueprint.corePrimitives, ...blueprint.modularExtensions].slice(0, 5).map((item) => `- ${item.name}: ${item.description.slice(0, 140)}`).join("\n");
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.45,
      max_tokens: 1200,
      messages: [
        {
          role: "system",
          content: "You write build prompts for an autonomous coding agent from a project idea. Output ONE complete build prompt (250-400 words, plain text, no JSON/fences/preamble) covering: concept + target user, core flow step by step, screens/features, data approach (localStorage/local files/small backend only if needed), simplest runnable stack (static web, full-stack API, local CLI/desktop, or Python GUI Tkinter/Pygame/Matplotlib), and hard rules: small file writes (under ~150 lines per call), run ./mirus-preview before finishing web/GUI apps, never delete files, only this assigned project, synthetic health data only.",
        },
        {
          role: "user",
          content: `Project idea: ${blueprint.title}\nWhat it does: ${blueprint.thesis}\nUser request: ${topic}\nUseful feature from its mechanisms: ${benefit}\nMechanisms:\n${mechanisms}\n\nWrite the build prompt now.`,
        },
      ],
    }),
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) { console.warn(`[nim] build-prompt http ${response.status}`); return null; }
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const prompt = (data.choices?.[0]?.message?.content ?? "").trim().replace(/^```(?:text|markdown)?\s*/i, "").replace(/\s*```$/, "").trim();
  if (prompt.length < 300 || prompt.length > 7000 || !/preview/i.test(prompt)) {
    console.warn("[nim] build-prompt rejected", { length: prompt.length });
    return null;
  }
  return prompt;
}
