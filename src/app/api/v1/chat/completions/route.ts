import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { getHostProviders } from "@/lib/hostProviderPool";

export const runtime = "nodejs";
export const maxDuration = 180;

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };
type ChatRequest = {
  messages?: unknown;
  model?: unknown;
  temperature?: unknown;
  max_tokens?: unknown;
  stream?: unknown;
};

const WINDOW_MS = 60_000;
const MAX_REQUEST_BYTES = 256_000;
const MAX_TOKENS = 4_096;
const MAX_REQUESTS_PER_MINUTE = 30;
const buckets = new Map<string, { startsAt: number; count: number }>();
let cursor = 0;

function json(data: unknown, status = 200, headers?: HeadersInit) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...Object.fromEntries(new Headers(headers)) },
  });
}

function authorized(request: Request) {
  const expected = process.env.MIRUS_ROUTER_API_KEY ?? "";
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (expected.length < 32 || supplied.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

function takeRateSlot(request: Request) {
  const key = request.headers.get("authorization") ?? "";
  const ip = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim()
    || request.headers.get("x-real-ip") || "unknown";
  const id = createHash("sha256").update(`${key}:${ip}`).digest("hex");
  const now = Date.now();
  const old = buckets.get(id);
  if (!old || now - old.startsAt >= WINDOW_MS) {
    buckets.set(id, { startsAt: now, count: 1 });
    if (buckets.size > 10_000) {
      for (const [entry, bucket] of buckets) {
        if (now - bucket.startsAt >= WINDOW_MS) buckets.delete(entry);
      }
    }
    return true;
  }
  if (old.count >= MAX_REQUESTS_PER_MINUTE) return false;
  old.count += 1;
  return true;
}

function parseMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 32) return null;
  const messages: ChatMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    if (!["system", "user", "assistant"].includes(String(row.role))
      || typeof row.content !== "string" || row.content.length > 40_000) return null;
    messages.push({ role: row.role as ChatMessage["role"], content: row.content });
  }
  return messages;
}

function extractText(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const body = value as { choices?: Array<{ message?: { content?: unknown } }> };
  const content = body.choices?.[0]?.message?.content;
  return typeof content === "string" ? content : "";
}

async function readBoundedBody(request: Request) {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    bytes += result.value.byteLength;
    if (bytes > MAX_REQUEST_BYTES) {
      await reader.cancel();
      throw new Error("request_too_large");
    }
    chunks.push(result.value);
  }
  const merged = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(merged);
}

export async function POST(request: Request) {
  if (!authorized(request)) return json({ error: { message: "Unauthorized", type: "authentication_error" } }, 401, { "WWW-Authenticate": "Bearer" });
  if (!takeRateSlot(request)) return json({ error: { message: "Rate limit exceeded", type: "rate_limit_error" } }, 429, { "Retry-After": "60" });

  const declaredSize = Number(request.headers.get("content-length") || 0);
  if (declaredSize > MAX_REQUEST_BYTES) return json({ error: { message: "Request is too large", type: "invalid_request_error" } }, 413);
  let text: string;
  try { text = await readBoundedBody(request); }
  catch { return json({ error: { message: "Request is too large", type: "invalid_request_error" } }, 413); }
  let body: ChatRequest;
  try { body = JSON.parse(text) as ChatRequest; }
  catch { return json({ error: { message: "Request body must be JSON", type: "invalid_request_error" } }, 400); }

  const messages = parseMessages(body.messages);
  if (!messages) return json({ error: { message: "Provide 1–32 text messages with system, user, or assistant roles", type: "invalid_request_error" } }, 400);
  if (body.stream === true) return json({ error: { message: "Streaming is not supported by this endpoint yet", type: "invalid_request_error" } }, 400);
  const temperature = typeof body.temperature === "number" ? Math.max(0, Math.min(1.5, body.temperature)) : 0.2;
  const maxTokens = typeof body.max_tokens === "number" ? Math.floor(Math.max(1, Math.min(MAX_TOKENS, body.max_tokens))) : 2_048;
  const providers = getHostProviders();
  if (!providers.length) return json({ error: { message: "No host providers are configured", type: "server_error" } }, 503);

  const start = cursor++ % providers.length;
  for (let offset = 0; offset < providers.length; offset += 1) {
    const provider = providers[(start + offset) % providers.length];
    try {
      const response = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: provider.model, messages, temperature, max_tokens: maxTokens, stream: false }),
        signal: AbortSignal.timeout(120_000),
        cache: "no-store",
        redirect: "error",
      });
      const raw = await response.text();
      if (!response.ok || raw.length > 2_000_000) continue;
      let parsed: unknown;
      try { parsed = JSON.parse(raw); } catch { continue; }
      const content = extractText(parsed);
      if (!content) continue;
      const upstream = parsed as { choices?: Array<{ finish_reason?: string }>; usage?: unknown };
      return json({
        id: `chatcmpl-${randomUUID()}`,
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "mirus-auto",
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: upstream.choices?.[0]?.finish_reason ?? "stop" }],
        ...(upstream.usage ? { usage: upstream.usage } : {}),
      });
    } catch {
      // Fail over quietly. Never log request text, provider keys, or upstream URLs.
    }
  }
  return json({ error: { message: "All configured providers are temporarily unavailable", type: "server_error" } }, 502);
}
