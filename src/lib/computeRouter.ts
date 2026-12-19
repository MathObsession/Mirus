import type { Blueprint, ProjectFile } from "@/lib/types";
import { generateFromHostPool } from "@/lib/hostProviderPool";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export type ByokSettings = { provider: string; apiKey: string; model: string; baseUrl: string };

async function readProviderJson(response: Response) {
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 2_000_000) throw new Error("The provider response exceeded the size limit.");
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error("The provider response exceeded the size limit.");
  return JSON.parse(text) as { choices?: Array<{ message?: { content?: string } }>; content?: Array<{ text?: string }>; candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
}

function safeFiles(files: ProjectFile[]) {
  return files.filter((file) => file && typeof file.path === "string" && typeof file.content === "string" && !file.path.startsWith("/") && !file.path.includes("\\") && !file.path.split("/").includes("..") && file.content.length <= 100_000).slice(0, 100);
}

function projectPrompt(blueprint: Blueprint, files: ProjectFile[], customSpark: string) {
  return `Generate a complete runnable MVP project for this idea. Return only JSON {"files":[{"path":"relative/path","content":"...","language":"optional"}]}. Preserve safe starter files and improve them. Do not include secrets.\nBlueprint: ${JSON.stringify(blueprint)}\nCustom Spark: ${customSpark.slice(0, 280)}\nStarter files: ${JSON.stringify(files).slice(0, 18000)}`;
}

function parseFiles(content: string) {
  const candidate = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(candidate) as { files?: unknown };
  if (!Array.isArray(parsed.files)) throw new Error("The selected model did not return a file tree.");
  const files = parsed.files.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const path = String(row.path ?? "");
    const content = String(row.content ?? "");
    if (!path || path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => !part || part === "." || part === "..") || path.length > 180 || content.length > 100_000) return [];
    return [{ path, content, language: typeof row.language === "string" ? row.language.slice(0, 32) : undefined }];
  }).slice(0, 100);
  if (!files.length || files.reduce((total, file) => total + file.content.length, 0) > 900_000) throw new Error("The generated project exceeded safe response limits.");
  return files;
}

async function endpoint(baseUrl: string, provider: string, model: string) {
  const url = new URL(baseUrl);
  if (url.protocol !== "https:" || url.username || url.password || !url.hostname) throw new Error("Use a public HTTPS API endpoint for BYOK.");
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isIP(host) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "metadata.google.internal") throw new Error("Private network endpoints are not available for BYOK.");
  const addresses = await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some(({ address }) => {
    if (isIP(address) === 6) return address === "::1" || address.startsWith("fc") || address.startsWith("fd") || address.startsWith("fe80:");
    return /^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(address);
  })) throw new Error("Private network endpoints are not available for BYOK.");
  if (provider === "gemini") return `${url.toString().replace(/\/$/, "")}/models/${encodeURIComponent(model)}:generateContent`;
  if (provider === "anthropic") return `${url.toString().replace(/\/$/, "")}/messages`;
  return `${url.toString().replace(/\/$/, "")}/chat/completions`;
}

export async function generateWithByok(settings: ByokSettings, blueprint: Blueprint, files: ProjectFile[], customSpark: string) {
  if (!settings.apiKey || !settings.model || !settings.baseUrl || !["openai", "anthropic", "gemini", "openrouter", "groq", "custom"].includes(settings.provider)) throw new Error("Save a provider, model, base URL, and API key in Compute & API first.");
  const url = await endpoint(settings.baseUrl, settings.provider, settings.model);
  const prompt = projectPrompt(blueprint, safeFiles(files), customSpark);
  let response: Response;
  try {
    if (settings.provider === "gemini") {
      response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": settings.apiKey }, body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }), signal: AbortSignal.timeout(60_000), cache: "no-store", redirect: "error" });
    } else if (settings.provider === "anthropic") {
      response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": settings.apiKey, "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model: settings.model, max_tokens: 8192, temperature: 0.2, system: "You are a senior software architect. Return only the requested JSON file tree.", messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(60_000), cache: "no-store", redirect: "error" });
    } else {
      response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey}` }, body: JSON.stringify({ model: settings.model, temperature: 0.2, messages: [{ role: "system", content: "You are a senior software architect. Return only the requested JSON file tree." }, { role: "user", content: prompt }] }), signal: AbortSignal.timeout(60_000), cache: "no-store", redirect: "error" });
    }
  } catch (error) {
    if (error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError")) throw new Error("The BYOK provider could not be reached. Check its URL and try again.");
    throw error;
  }
  if (!response.ok) throw new Error(`The BYOK provider returned HTTP ${response.status}. Check the selected model and key.`);
  const data = await readProviderJson(response);
  const content = settings.provider === "anthropic" ? data.content?.map((part) => part.text ?? "").join("\n") : settings.provider === "gemini" ? data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") : data.choices?.[0]?.message?.content;
  if (!content) throw new Error("The BYOK provider returned no project content.");
  return parseFiles(content);
}

export async function chatWithByok(settings: ByokSettings, blueprint: Blueprint, files: ProjectFile[], message: string) {
  if (!settings.apiKey || !settings.model || !settings.baseUrl || !["openai", "anthropic", "gemini", "openrouter", "groq", "custom"].includes(settings.provider)) throw new Error("Save a provider, model, base URL, and API key in Compute & API first.");
  const system = "You are a project-editing software architect. Return only JSON with {\"answer\":\"clear concise reply\",\"edit\":null} or {\"answer\":\"reply\",\"edit\":{\"path\":\"relative existing path\",\"content\":\"full replacement\",\"summary\":\"short summary\"}}. Never invent unrequested commands or include secrets.";
  const prompt = `Blueprint: ${JSON.stringify(blueprint)}\nCurrent project files: ${JSON.stringify(safeFiles(files)).slice(0, 12000)}\nUser request: ${message.slice(0, 1500)}`;
  const url = await endpoint(settings.baseUrl, settings.provider, settings.model);
  let response: Response;
  try {
    if (settings.provider === "gemini") response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": settings.apiKey }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }), signal: AbortSignal.timeout(45_000), cache: "no-store", redirect: "error" });
    else if (settings.provider === "anthropic") response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "x-api-key": settings.apiKey, "anthropic-version": "2023-06-01" }, body: JSON.stringify({ model: settings.model, max_tokens: 4096, temperature: 0.2, system, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(45_000), cache: "no-store", redirect: "error" });
    else response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.apiKey}` }, body: JSON.stringify({ model: settings.model, temperature: 0.2, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }), signal: AbortSignal.timeout(45_000), cache: "no-store", redirect: "error" });
  } catch { throw new Error("The BYOK provider could not be reached. Check its URL and try again."); }
  if (!response.ok) throw new Error(`The BYOK provider returned HTTP ${response.status}. Check the selected model and key.`);
  const data = await readProviderJson(response);
  let text = settings.provider === "anthropic" ? data.content?.map((part) => part.text ?? "").join("\n") : settings.provider === "gemini" ? data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("\n") : data.choices?.[0]?.message?.content;
  if (!text) throw new Error("The BYOK provider returned no response content.");
  text = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const result = JSON.parse(text) as { answer?: unknown; edit?: unknown };
  if (typeof result.answer !== "string") throw new Error("The BYOK provider returned an unsupported response format.");
  let edit: { path: string; content: string; summary: string } | undefined;
  if (result.edit && typeof result.edit === "object") {
    const row = result.edit as Record<string, unknown>;
    const path = String(row.path ?? "");
    const content = String(row.content ?? "");
    const summary = String(row.summary ?? "Suggested project edit");
    if (path && !path.startsWith("/") && !path.includes("\\") && !path.split("/").some((part) => !part || part === "." || part === "..") && content.length <= 100_000) edit = { path, content, summary: summary.slice(0, 180) };
  }
  return { answer: result.answer.slice(0, 5000), edit };
}

export async function generateProject(mode: string, blueprint: Blueprint, files: ProjectFile[], customSpark: string, byok?: ByokSettings) {
  const starter = safeFiles(files);
  if (mode === "host-pool-7") {
    const generated = await generateFromHostPool(blueprint, starter, customSpark);
    if (generated) return { files: generated.files, demo: false };
    return { files: starter, demo: true, message: "No server-side providers are configured. This editable starter is ready locally." };
  }
  if (mode === "byok") {
    if (!byok?.apiKey) return { files: starter, demo: true, message: "No BYOK key is saved. This editable starter is ready locally." };
    return { files: await generateWithByok(byok, blueprint, starter, customSpark), demo: false };
  }
  return { files: starter, demo: true, message: "The Dell model is reachable only after a fresh low-usage health check." };
}
