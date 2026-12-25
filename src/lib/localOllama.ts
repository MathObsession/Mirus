import type { Blueprint, ProjectFile } from "@/lib/types";
import { safeProjectFiles } from "@/lib/requestSecurity";
import { sanitizeProductText } from "@/lib/productLanguage";
import { classifyProductDomain } from "@/lib/ideaSelection";
import { describeBlueprintBenefit } from "@/lib/productConcept";

const baseUrl = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
export const ollamaChatModel = process.env.OLLAMA_CHAT_MODEL?.trim() || "qwen2.5-coder:3b";
export const ollamaCodeModel = process.env.OLLAMA_CODE_MODEL?.trim() || ollamaChatModel;

export type ProductIdeaDraft = { title: string; thesis: string };

type ConversationTurn = { role: "assistant" | "user"; content: string };

export async function getOllamaStatus() {
  try {
    const response = await fetch(`${baseUrl}/api/tags`, { headers: process.env.AZURE_MODEL_API_KEY ? { "x-api-key": process.env.AZURE_MODEL_API_KEY } : undefined, signal: AbortSignal.timeout(10_000), cache: "no-store" });
    if (!response.ok) return { ollamaAvailable: false, ollamaChatModel, ollamaCodeModel, ollamaCodeAvailable: false };
    const data = await response.json() as { models?: Array<{ name?: string; model?: string }> };
    const hasModel = (name: string) => (data.models ?? []).some((item) => item.name === name || item.model === name);
    return { ollamaAvailable: hasModel(ollamaChatModel), ollamaChatModel, ollamaCodeModel, ollamaCodeAvailable: hasModel(ollamaCodeModel) };
  } catch {
    return { ollamaAvailable: false, ollamaChatModel, ollamaCodeModel, ollamaCodeAvailable: false };
  }
}

export async function draftProductIdea(topic: string, blueprint: Blueprint, avoidTitles: string[] = []): Promise<ProductIdeaDraft | null> {
  const status = await getOllamaStatus();
  if (!status.ollamaAvailable) return null;

  const productBenefit = describeBlueprintBenefit(blueprint);
  const response = await fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(process.env.AZURE_MODEL_API_KEY ? { "x-api-key": process.env.AZURE_MODEL_API_KEY } : {}) },
    body: JSON.stringify({
      model: ollamaChatModel,
      stream: false,
      format: "json",
      prompt: `Create one practical app or website concept for the user's exact request. Health requests stay about health; math requests stay about math or learning; other requests stay in their subjects. Do not turn the product into AI research, a developer tool, or specialist infrastructure unless the user asked for it. This is the user benefit supported by the selected Technical Primitives: ${productBenefit} Use that benefit as one helpful feature inside a familiar app. Do not copy the wording as a tagline. Start with a common user problem, name the intended user, then explain the useful feature and its result. Keep it buildable as a focused web app and understandable outside software engineering. Do not add unrelated features. Never name technical mechanisms in the title or product description. Do not make it AI-powered unless the request asks for AI. For health ideas, organize user-provided or clinician-provided information only; never diagnose or recommend treatment. Avoid academic and infrastructure jargon. Use a plain descriptive title made from common words; do not invent a brand name. Return JSON only: a 2 to 6 word title and a plain-language thesis of 25 to 55 words.\n\nUser request: ${topic}\n${avoidTitles.length ? `Use a different direction from these recent ideas: ${avoidTitles.slice(0, 12).join("; ")}` : ""}\n\nSchema: {"title":"...","thesis":"..."}`,
      options: { temperature: 0.42, top_p: 0.88, num_predict: 240 },
    }),
    signal: AbortSignal.timeout(120_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
  const data = await response.json() as { response?: string; error?: string };
  const candidate = (data.response ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(candidate) as { title?: unknown; thesis?: unknown };
  if (typeof parsed.title !== "string" || typeof parsed.thesis !== "string") return null;
  const title = sanitizeProductText(parsed.title.trim()).replace(/[\r\n\t]+/g, " ").slice(0, 72);
  let thesis = sanitizeProductText(parsed.thesis.trim().replace(/[\r\n\t]+/g, " ")).slice(0, 520);
  if (thesis.split(/\s+/).length < 16) thesis = `${thesis} ${productBenefit}`.slice(0, 520);
  const jargon = /\b(attestation|causal graph|cognitive|consensus|cryptographic|differential privacy|erasure coding|federated|geospatial|infrastructure|merkle|orchestration|provenance|quadtree|reconciliation|replica state|telemetry|temporal logic|threshold signature|vector index)\b/i;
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
  if (title.length < 4 || titleWords.length < 2 || titleWords.length > 10 || thesis.length < 35 || thesis.split(/\s+/).length < 16 || jargon.test(ideaText) || namesMechanisms || addsUnaskedAI || !hasSpecificTitleToken || domainMatches && !domainMatches.test(ideaText)) return null;
  return { title, thesis };
}

export async function generateProjectWithOllama(blueprint: Blueprint, files: ProjectFile[], customSpark = "") {
  const projectContext = files.slice(0, 10).map((file) => ({ path: file.path, content: file.content.slice(0, 1600) }));
  const response = await fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(process.env.AZURE_MODEL_API_KEY ? { "x-api-key": process.env.AZURE_MODEL_API_KEY } : {}) },
    body: JSON.stringify({
      model: ollamaCodeModel,
      stream: false,
      format: "json",
      prompt: `You are a senior product engineer building a small, usable web app. Return only valid JSON with a "files" array. Each item must have "path", "content", and "language" strings. Generate a runnable, domain-specific MVP from this brief. Keep the app focused, implement the Core Engine in working code, include a clear interface, validation, and useful empty/error states. Do not invent APIs or data. For healthcare software use synthetic data only and never give diagnosis or treatment advice. Do not add dependencies unless already present in the supplied files. Return 3 to 12 files, each under 30 KB.\n\nProject title: ${blueprint.title}\nProduct domain: ${blueprint.productDomain ?? "software"}\nBuild brief: ${blueprint.thesis}\nCustom Spark: ${customSpark || "None"}\nCore Engine: ${blueprint.corePrimitives.map((item) => `${item.name}: ${item.description}`).join("\n")}\nModular Extensions: ${blueprint.modularExtensions.map((item) => `${item.name}: ${item.description}`).join("\n") || "None"}\nExisting project files: ${JSON.stringify(projectContext)}\n\nReturn JSON only: {"files":[{"path":"...","content":"...","language":"..."}]}`,
      options: { temperature: 0.15, top_p: 0.85, num_predict: 7000 },
    }),
    signal: AbortSignal.timeout(180_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
  const data = await response.json() as { response?: string; error?: string };
  const candidate = (data.response ?? "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(candidate) as { files?: unknown };
  if (!Array.isArray(parsed.files)) throw new Error(data.error || "The local model did not return a file tree.");
  const generated = parsed.files.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const row = entry as Record<string, unknown>;
    if (typeof row.path !== "string" || typeof row.content !== "string") return [];
    if (row.content.length > 30_000) return [];
    return [{ path: row.path, content: row.content, language: typeof row.language === "string" ? row.language : undefined }];
  }).slice(0, 12) as ProjectFile[];
  if (generated.length < 2 || !safeProjectFiles(generated)) throw new Error("The local model returned an unsafe or incomplete file tree.");
  return generated;
}

function parseModelResponse(content: string) {
  const candidate = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const value = JSON.parse(candidate) as { answer?: unknown; edit?: unknown };
    const answer = typeof value.answer === "string" && !/^brief answer$/i.test(value.answer.trim()) ? sanitizeProductText(value.answer).slice(0, 2400) : "";
    const edit = value.edit && typeof value.edit === "object" ? value.edit as Record<string, unknown> : null;
    if (!edit || typeof edit.path !== "string" || typeof edit.content !== "string" || typeof edit.summary !== "string") return answer ? { answer } : { answer: sanitizeProductText(content).slice(0, 2400) };
    const file: ProjectFile = { path: edit.path, content: edit.content };
    if (edit.path.length > 180 || edit.summary.length > 240 || edit.content.length > 50_000 || !safeProjectFiles([file])) return answer ? { answer } : { answer: sanitizeProductText(content).slice(0, 2400) };
    return { answer, edit: { path: file.path, content: file.content, summary: sanitizeProductText(edit.summary).slice(0, 240) } };
  } catch {
    return { answer: sanitizeProductText(content).slice(0, 2400) };
  }
}

export async function chatWithOllama(
  blueprint: Blueprint,
  files: ProjectFile[],
  message: string,
  history: ConversationTurn[] = [],
) {
  const prompt = JSON.stringify({
    project: { title: blueprint.title, thesis: blueprint.thesis, technicalPrimitives: [...blueprint.corePrimitives, ...blueprint.modularExtensions].map((item) => item.name) },
    projectFiles: files.slice(0, 8).map((file) => ({ path: file.path, content: file.content.slice(0, 1800) })),
    recentConversation: history.slice(0, -1).slice(-4).map((turn) => ({ speaker: turn.role, message: turn.content.slice(0, 600) })),
  });
  const response = await fetch(`${baseUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(process.env.AZURE_MODEL_API_KEY ? { "x-api-key": process.env.AZURE_MODEL_API_KEY } : {}) },
    body: JSON.stringify({
      model: ollamaChatModel,
      stream: false,
      prompt: `You are a practical coding copilot running locally on the user's Mac. Answer the developer's question using the supplied app brief and file tree. Be specific, do not claim to have changed files, and when a file edit is useful return JSON with answer and edit fields. Never make medical decisions; healthcare app suggestions are software workflow examples only.\n\nProject details: ${prompt}\n\nDeveloper question: ${message}\n\nGive a direct, practical answer:`,
      options: { temperature: 0.1, num_predict: 140 },
    }),
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Ollama returned ${response.status}`);
  const data = await response.json() as { response?: string; error?: string };
  if (!data.response) throw new Error(data.error || "Ollama returned an empty response.");
  if (/^(okay,? i (understand|will)|brief answer|i will respond to the user)/i.test(data.response.trim())) throw new Error("Ollama returned its prompt instructions instead of an answer.");
  return { ...parseModelResponse(data.response), source: "ollama", model: ollamaChatModel };
}
