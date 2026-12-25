import type { Blueprint, ProjectFile } from "@/lib/types";

export type HostProvider = { name: string; baseUrl: string; apiKey: string; model: string };

function normalizeProvider(value: unknown, index: number): HostProvider | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const baseUrl = String(row.baseUrl ?? "").replace(/\/$/, "");
  const apiKey = String(row.apiKey ?? "");
  const model = String(row.model ?? "");
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
  } catch { return null; }
  if (!apiKey || !model) return null;
  return { name: String(row.name ?? `Provider ${index + 1}`).slice(0, 50), baseUrl, apiKey, model };
}

export function getHostProviders(): HostProvider[] {
  const configured = process.env.HOST_CODE_PROVIDERS_JSON;
  if (configured) {
    try {
      const data = JSON.parse(configured) as unknown;
      return Array.isArray(data) ? data.slice(0, 7).map(normalizeProvider).filter((item): item is HostProvider => Boolean(item)) : [];
    } catch { return []; }
  }
  return Array.from({ length: 7 }, (_, index) => {
    const number = index + 1;
    return normalizeProvider({ name: process.env[`HOST_API_${number}_NAME`], baseUrl: process.env[`HOST_API_${number}_BASE_URL`], apiKey: process.env[`HOST_API_${number}_API_KEY`], model: process.env[`HOST_API_${number}_MODEL`] }, index);
  }).filter((item): item is HostProvider => Boolean(item));
}

let nextProvider = 0;
const unavailableUntil = new Map<string, number>();

async function readProviderJson(response: Response) {
  const declaredSize = Number(response.headers.get("content-length") || 0);
  if (declaredSize > 2_000_000) throw new Error("Provider response exceeded the size limit");
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error("Provider response exceeded the size limit");
  let parsed: unknown;
  try { parsed = JSON.parse(text); }
  catch {
    if (!response.ok) return { error: { message: text.slice(0, 2_000) } };
    throw new Error("Provider returned an invalid response");
  }
  return parsed as {
    choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
    output_text?: string;
    output?: Array<{ content?: Array<{ text?: string }> }>;
    error?: { message?: string };
  };
}

async function readStreamingText(response: Response) {
  const text = await response.text();
  const chunks: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    const raw = line.slice(5).trim();
    if (!raw || raw === "[DONE]") continue;
    try {
      const value = JSON.parse(raw) as { type?: string; delta?: string; response?: { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> } };
      if (typeof value.delta === "string" && value.type === "response.output_text.delta") chunks.push(value.delta);
      else if (!chunks.length && typeof value.response?.output_text === "string") chunks.push(value.response.output_text);
    } catch { /* ignore keepalive or malformed event frames */ }
  }
  return chunks.join("");
}

async function readProviderBody(response: Response) {
  if ((response.headers.get("content-type") ?? "").includes("text/event-stream")) return { output_text: await readStreamingText(response) };
  return readProviderJson(response);
}

function providerText(data: Awaited<ReturnType<typeof readProviderJson>>) {
  return data.choices?.[0]?.message?.content
    || data.output_text
    || data.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("\n").trim()
    || "";
}

async function requestProvider(provider: HostProvider, prompt: string) {
  const system = "You are a senior software architect and implementation engineer. Return only the requested JSON file tree.";
  const chatUrl = `${provider.baseUrl}/chat/completions`;
  const headers = { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" };
  let response = await fetch(chatUrl, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: provider.model, temperature: 0.2, max_tokens: 16000, messages: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(150_000),
    cache: "no-store",
    redirect: "error",
  });
  let data = await readProviderBody(response);
  const responseError = data.error?.message ?? "";
  if ((response.status === 404 && /responses API|wire_api|responses endpoint/i.test(responseError)) || (response.status === 400 && /stream_required|streaming mode/i.test(responseError))) {
    response = await fetch(`${provider.baseUrl}/responses`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model: provider.model, temperature: 0.2, max_output_tokens: 8192, stream: true, input: [{ role: "system", content: system }, { role: "user", content: prompt }] }),
      signal: AbortSignal.timeout(150_000),
      cache: "no-store",
      redirect: "error",
    });
    data = await readProviderBody(response);
  }
  return { response, data, content: providerText(data) };
}

function generationPrompt(blueprint: Blueprint, files: ProjectFile[], customSpark: string) {
  const { sampleFiles: _sampleFiles, ...specification } = blueprint;
  void _sampleFiles;
  return [
    "Generate a complete, runnable software starter project from this blueprint.",
    "Return only JSON in this shape: {\"files\":[{\"path\":\"relative/path\",\"content\":\"file contents\",\"language\":\"optional\"}] }.",
    "Keep paths relative. Never include secrets. Build one working end-to-end workflow with validation, accessible controls, and a README. Keep the project under 12 files and 16000 characters. Preserve the starter stack and package scripts.",
    `Blueprint: ${JSON.stringify(specification)}`,
    `Custom Spark: ${customSpark.slice(0, 280)}`,
    `Starter files to improve: ${JSON.stringify(files.slice(0, 12).map((file) => ({ path: file.path, content: file.content.slice(0, 1600) }))).slice(0, 10000)}`,
  ].join("\n\n");
}

function parseGeneratedFiles(content: string): ProjectFile[] {
  const json = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(json) as { files?: unknown };
  if (!Array.isArray(parsed.files)) throw new Error("Provider returned no file tree");
  const safe = parsed.files.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const row = value as Record<string, unknown>;
    const path = String(row.path ?? "");
    const content = String(row.content ?? "");
    if (!path || path.startsWith("/") || path.includes("\\") || path.split("/").some((part) => !part || part === "." || part === "..") || path.length > 180 || content.length > 100_000) return [];
    return [{ path, content, language: typeof row.language === "string" ? row.language.slice(0, 32) : undefined }];
  }).slice(0, 100);
  if (!safe.length) throw new Error("Provider returned an empty file tree");
  if (safe.reduce((total, file) => total + file.content.length, 0) > 900_000) throw new Error("Provider response exceeded the project size limit");
  return safe;
}

export async function generateFromHostPool(blueprint: Blueprint, files: ProjectFile[], customSpark: string) {
  const configuredProviders = getHostProviders();
  if (!configuredProviders.length) return null;
  const healthyProviders = configuredProviders.filter((provider) => (unavailableUntil.get(`${provider.baseUrl}:${provider.model}`) ?? 0) <= Date.now());
  const providers = healthyProviders.length ? healthyProviders : configuredProviders;
  const start = nextProvider++ % providers.length;
  const attempts: string[] = [];
  for (let offset = 0; offset < providers.length; offset += 1) {
    const provider = providers[(start + offset) % providers.length];
    try {
      const { response, content } = await requestProvider(provider, generationPrompt(blueprint, files, customSpark));
      const providerKey = `${provider.baseUrl}:${provider.model}`;
      if (response.status === 429 || response.status >= 500) { unavailableUntil.set(providerKey, Date.now() + 30_000); attempts.push(`${provider.name}: transient service error`); continue; }
      if (!response.ok) { unavailableUntil.set(providerKey, Date.now() + 30_000); attempts.push(`${provider.name}: request rejected`); continue; }
      if (!content) { unavailableUntil.set(providerKey, Date.now() + 30_000); attempts.push(`${provider.name}: empty response`); continue; }
      try {
        const generated = parseGeneratedFiles(content);
        unavailableUntil.delete(providerKey);
        return { files: generated, providerName: provider.name };
      } catch { unavailableUntil.set(providerKey, Date.now() + 30_000); attempts.push(`${provider.name}: invalid project response`); }
    } catch { unavailableUntil.set(`${provider.baseUrl}:${provider.model}`, Date.now() + 30_000); attempts.push(`${provider.name}: timeout or connection error`); }
  }
  if (attempts.length) console.error("Host provider pool exhausted:", attempts.join(" | "));
  throw new Error(attempts.length ? `All configured providers failed (${attempts.length} attempts).` : "No host provider was available.");
}

export async function chatFromHostPool(blueprint: Blueprint, files: ProjectFile[], message: string) {
  const configuredProviders = getHostProviders();
  if (!configuredProviders.length) return null;
  const providers = configuredProviders.filter((provider) => (unavailableUntil.get(`${provider.baseUrl}:${provider.model}`) ?? 0) <= Date.now());
  const pool = providers.length ? providers : configuredProviders;
  const start = nextProvider++ % pool.length;
  const prompt = `Return only JSON with {"answer":"clear reply","edit":null} or {"answer":"reply","edit":{"path":"relative path","content":"full file replacement","summary":"short summary"}}. Never include secrets.\nBlueprint: ${JSON.stringify(blueprint)}\nFiles: ${JSON.stringify(files.slice(0, 8)).slice(0, 12_000)}\nDeveloper request: ${message.slice(0, 1_500)}`;
  for (let offset = 0; offset < pool.length; offset += 1) {
    const provider = pool[(start + offset) % pool.length];
    const key = `${provider.baseUrl}:${provider.model}`;
    try {
      const { response, content } = await requestProvider(provider, prompt);
      if (!response.ok || !content) { unavailableUntil.set(key, Date.now() + 30_000); continue; }
      const candidate = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const parsed = JSON.parse(candidate) as { answer?: unknown; edit?: unknown };
      if (typeof parsed.answer !== "string") throw new Error("invalid chat response");
      const row = parsed.edit && typeof parsed.edit === "object" ? parsed.edit as Record<string, unknown> : null;
      const path = row && typeof row.path === "string" ? row.path : "";
      const editContent = row && typeof row.content === "string" ? row.content : "";
      const summary = row && typeof row.summary === "string" ? row.summary : "Suggested project edit";
      const edit = path && editContent && !path.startsWith("/") && !path.includes("\\") && !path.split("/").some((part) => !part || part === "." || part === "..") && editContent.length <= 100_000
        ? { path, content: editContent, summary: summary.slice(0, 180) }
        : undefined;
      unavailableUntil.delete(key);
      return { answer: parsed.answer.slice(0, 5_000), edit, providerName: provider.name };
    } catch { unavailableUntil.set(key, Date.now() + 30_000); }
  }
  return null;
}

