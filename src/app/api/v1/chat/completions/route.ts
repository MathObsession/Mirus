import { createHash, timingSafeEqual, randomUUID } from "node:crypto";
import { getHostProviders } from "@/lib/hostProviderPool";

export const runtime = "nodejs";
export const maxDuration = 300;

type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };
type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  name?: string;
  tool_calls?: ToolCall[];
};
type ChatRequest = {
  messages?: unknown;
  model?: unknown;
  temperature?: unknown;
  max_tokens?: unknown;
  stream?: unknown;
  tools?: unknown;
  tool_choice?: unknown;
};

const WINDOW_MS = 60_000;
const MAX_REQUEST_BYTES = 2_000_000;
const MAX_TOKENS = 16_384;
const MAX_REQUESTS_PER_MINUTE = 600;
const MAX_CONCURRENT_REQUESTS = 10;
const MAX_MESSAGES = 200;
const MAX_CONTENT_CHARS = 100_000;
const COOLDOWN_MS = 30_000;
const buckets = new Map<string, { startsAt: number; count: number }>();
const unavailableUntil = new Map<string, number>();
let cursor = 0;
let inFlight = 0;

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

function flattenContent(value: unknown): string | null {
  if (typeof value === "string") return value.length <= MAX_CONTENT_CHARS ? value : null;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (const part of value) {
      if (!part || typeof part !== "object") continue;
      const row = part as Record<string, unknown>;
      if (typeof row.text === "string") parts.push(row.text);
    }
    const text = parts.join("\n");
    return text.length <= MAX_CONTENT_CHARS ? text : null;
  }
  return null;
}

function sanitizeToolCalls(value: unknown): ToolCall[] {
  if (!Array.isArray(value)) return [];
  const calls: ToolCall[] = [];
  value.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const row = item as Record<string, unknown>;
    const fn = row.function && typeof row.function === "object" ? row.function as Record<string, unknown> : null;
    if (!fn || typeof fn.name !== "string" || !fn.name) return;
    calls.push({
      id: typeof row.id === "string" && row.id ? row.id : `call_${index}`,
      type: "function",
      function: {
        name: fn.name,
        arguments: typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {}),
      },
    });
  });
  return calls;
}

function parseMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_MESSAGES) return null;
  const messages: ChatMessage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const role = String(row.role);
    if (!["system", "user", "assistant", "tool"].includes(role)) return null;
    const toolCalls = role === "assistant" ? sanitizeToolCalls(row.tool_calls) : [];
    let content = flattenContent(row.content);
    if (content === null && role === "assistant" && toolCalls.length) content = "";
    if (content === null) return null;
    const message: ChatMessage = { role: role as ChatMessage["role"], content };
    if (role === "tool") {
      if (typeof row.tool_call_id !== "string" || !row.tool_call_id) return null;
      message.tool_call_id = row.tool_call_id;
    }
    if (typeof row.name === "string" && row.name) message.name = row.name;
    if (toolCalls.length) message.tool_calls = toolCalls;
    messages.push(message);
  }
  return messages;
}

type ChatTool = { type: "function"; function: { name: string; description?: string; parameters?: unknown } };

function parseTools(value: unknown): ChatTool[] | undefined | null {
  if (typeof value === "undefined") return undefined;
  if (!Array.isArray(value) || value.length > 128) return null;
  const tools: ChatTool[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const fn = row.function && typeof row.function === "object" ? row.function as Record<string, unknown> : null;
    if (!fn || typeof fn.name !== "string" || !fn.name) return null;
    tools.push({
      type: "function",
      function: {
        name: fn.name,
        ...(typeof fn.description === "string" ? { description: fn.description } : {}),
        ...(fn.parameters && typeof fn.parameters === "object" ? { parameters: fn.parameters } : {}),
      },
    });
  }
  return tools;
}

function parseToolChoice(value: unknown): unknown {
  if (typeof value === "undefined") return undefined;
  if (value === "auto" || value === "none" || value === "required") return value;
  if (value && typeof value === "object") {
    const row = value as Record<string, unknown>;
    const fn = row.function && typeof row.function === "object" ? row.function as Record<string, unknown> : null;
    if (fn && typeof fn.name === "string" && fn.name) return { type: "function", function: { name: fn.name } };
  }
  return null;
}

function extractAssistant(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const body = value as { choices?: Array<{ finish_reason?: string; message?: { content?: unknown; tool_calls?: unknown } }>; usage?: unknown };
  const choice = body.choices?.[0];
  const content = flattenContent(choice?.message?.content ?? "");
  const toolCalls = sanitizeToolCalls(choice?.message?.tool_calls);
  if (content === null) return null;
  return { content, toolCalls, finishReason: choice?.finish_reason ?? "stop", usage: body.usage };
}

type Accumulated = { content: string; toolCalls: Map<number, ToolCall & { index: number }>; finishReason: string; usage?: unknown };

function newAccumulator(): Accumulated {
  return { content: "", toolCalls: new Map(), finishReason: "stop" };
}

function absorbEvent(acc: Accumulated, event: unknown) {
  if (!event || typeof event !== "object") return;
  const body = event as { choices?: Array<{ delta?: { content?: unknown; tool_calls?: unknown }; finish_reason?: string | null }>; usage?: unknown };
  const choice = body.choices?.[0];
  if (typeof choice?.delta?.content === "string") acc.content += choice.delta.content;
  if (Array.isArray(choice?.delta?.tool_calls)) {
    for (const raw of choice.delta.tool_calls) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as { index?: number; id?: string; function?: { name?: string; arguments?: string } };
      const index = typeof item.index === "number" ? item.index : acc.toolCalls.size;
      const existing = acc.toolCalls.get(index) ?? { index, id: `call_${index}`, type: "function" as const, function: { name: "", arguments: "" } };
      if (item.id) existing.id = item.id;
      if (item.function?.name) existing.function.name += item.function.name;
      if (typeof item.function?.arguments === "string") existing.function.arguments += item.function.arguments;
      acc.toolCalls.set(index, existing);
    }
  }
  if (choice?.finish_reason) acc.finishReason = choice.finish_reason;
  if (body.usage) acc.usage = body.usage;
}

function sseLinePayload(line: string): unknown | "DONE" | null {
  if (!line.startsWith("data:")) return null;
  const payload = line.slice(5).trim();
  if (payload === "[DONE]") return "DONE";
  if (!payload) return null;
  try { return JSON.parse(payload); } catch { return null; }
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
  if (!messages) return json({ error: { message: "Provide 1-200 messages with system, user, assistant, or tool roles", type: "invalid_request_error" } }, 400);
  const tools = parseTools(body.tools);
  if (tools === null) return json({ error: { message: "Invalid tools definition", type: "invalid_request_error" } }, 400);
  const toolChoice = parseToolChoice(body.tool_choice);
  if (toolChoice === null) return json({ error: { message: "Invalid tool_choice", type: "invalid_request_error" } }, 400);
  const temperature = typeof body.temperature === "number" ? Math.max(0, Math.min(1.5, body.temperature)) : 0.2;
  const maxTokens = typeof body.max_tokens === "number" ? Math.floor(Math.max(1, Math.min(MAX_TOKENS, body.max_tokens))) : 2_048;
  const providers = getHostProviders();
  if (!providers.length) return json({ error: { message: "No host providers are configured", type: "server_error" } }, 503);

  if (inFlight >= MAX_CONCURRENT_REQUESTS) {
    return json({ error: { message: "Router concurrency limit reached (10). Retry shortly.", type: "rate_limit_error" } }, 429, { "Retry-After": "5" });
  }
  inFlight += 1;
  try {
    const now = Date.now();
    const healthy = providers.filter((provider) => (unavailableUntil.get(`${provider.baseUrl}:${provider.model}`) ?? 0) <= now);
    const pool = healthy.length ? healthy : providers;
    const start = cursor++ % pool.length;
    const id = `chatcmpl-${randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);
    const overallDeadline = Date.now() + 240_000;
    for (let offset = 0; offset < pool.length; offset += 1) {
      const provider = pool[(start + offset) % pool.length];
      const providerKey = `${provider.baseUrl}:${provider.model}`;
      const attempt = new AbortController();
      const firstTimer = setTimeout(() => attempt.abort(), 20_000);
      let restTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        const response = await fetch(`${provider.baseUrl}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${provider.apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: provider.model,
            messages,
            temperature,
            max_tokens: maxTokens,
            stream: true,
            ...(tools?.length ? { tools } : {}),
            ...(typeof toolChoice !== "undefined" ? { tool_choice: toolChoice } : {}),
          }),
          signal: attempt.signal,
          cache: "no-store",
          redirect: "error",
        });
        const contentType = response.headers.get("content-type") ?? "";
        if (!response.ok || !response.body) {
          clearTimeout(firstTimer);
          unavailableUntil.set(providerKey, Date.now() + COOLDOWN_MS);
          continue;
        }
        if (!contentType.includes("text/event-stream")) {
          clearTimeout(firstTimer);
          const raw = await response.text();
          const assistant = raw.length <= 2_000_000 ? extractAssistant(JSON.parse(raw)) : null;
          if (!assistant || (!assistant.content && !assistant.toolCalls.length)) {
            unavailableUntil.set(providerKey, Date.now() + COOLDOWN_MS);
            continue;
          }
          unavailableUntil.delete(providerKey);
          if (body.stream === true) {
            const chunk = (delta: Record<string, unknown>, finishReason: string | null) =>
              `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model: "mirus-auto", choices: [{ index: 0, delta, finish_reason: finishReason }] })}\n\n`;
            const firstDelta: Record<string, unknown> = {
              role: "assistant",
              content: assistant.content ?? "",
              ...(assistant.toolCalls.length ? { tool_calls: assistant.toolCalls.map((toolCall, index) => ({ index, id: toolCall.id, type: "function", function: { name: toolCall.function.name, arguments: toolCall.function.arguments } })) } : {}),
            };
            return new Response(`${chunk(firstDelta, null)}${chunk({}, assistant.finishReason)}data: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
          }
          return json({ id, object: "chat.completion", created, model: "mirus-auto", choices: [{ index: 0, message: { role: "assistant", content: assistant.content || null, ...(assistant.toolCalls.length ? { tool_calls: assistant.toolCalls } : {}) }, finish_reason: assistant.finishReason }], ...(assistant.usage ? { usage: assistant.usage } : {}) });
        }
        const reader = response.body.getReader();
        const first = await reader.read();
        clearTimeout(firstTimer);
        if (first.done || !first.value) {
          unavailableUntil.set(providerKey, Date.now() + COOLDOWN_MS);
          continue;
        }
        unavailableUntil.delete(providerKey);
        restTimer = setTimeout(() => attempt.abort(), Math.max(1_000, overallDeadline - Date.now()));
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        if (body.stream === true) {
          let pending: Uint8Array | undefined = first.value;
          let buffer = "";
          const transformLine = (line: string): string => {
            const payload = sseLinePayload(line);
            if (payload === "DONE") return "data: [DONE]\n\n";
            if (payload && typeof payload === "object") return `data: ${JSON.stringify({ ...(payload as Record<string, unknown>), id, model: "mirus-auto" })}\n\n`;
            return `${line}\n`;
          };
          const stream = new ReadableStream<Uint8Array>({
            async pull(controller) {
              try {
                let chunkBytes = pending;
                pending = undefined;
                if (!chunkBytes) {
                  const result = await reader.read();
                  if (result.done) {
                    if (buffer.trim()) controller.enqueue(encoder.encode(transformLine(buffer)));
                    if (restTimer) clearTimeout(restTimer);
                    controller.close();
                    return;
                  }
                  chunkBytes = result.value;
                }
                buffer += decoder.decode(chunkBytes, { stream: true });
                let newline = buffer.indexOf("\n");
                while (newline >= 0) {
                  const line = buffer.slice(0, newline);
                  buffer = buffer.slice(newline + 1);
                  if (line.trim()) controller.enqueue(encoder.encode(transformLine(line)));
                  newline = buffer.indexOf("\n");
                }
              } catch {
                if (restTimer) clearTimeout(restTimer);
                try { controller.close(); } catch { /* already closed */ }
              }
            },
            cancel() {
              if (restTimer) clearTimeout(restTimer);
              attempt.abort();
              reader.cancel().catch(() => undefined);
            },
          });
          return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
        }
        const acc = newAccumulator();
        let textBuffer = "";
        const feed = (bytes: Uint8Array) => {
          textBuffer += decoder.decode(bytes, { stream: true });
          let newline = textBuffer.indexOf("\n");
          while (newline >= 0) {
            const line = textBuffer.slice(0, newline);
            textBuffer = textBuffer.slice(newline + 1);
            const payload = sseLinePayload(line);
            if (payload && payload !== "DONE") absorbEvent(acc, payload);
            newline = textBuffer.indexOf("\n");
          }
        };
        feed(first.value);
        let next = await reader.read();
        while (!next.done) {
          feed(next.value);
          next = await reader.read();
        }
        if (textBuffer.trim()) {
          const payload = sseLinePayload(textBuffer);
          if (payload && payload !== "DONE") absorbEvent(acc, payload);
        }
        if (restTimer) clearTimeout(restTimer);
        const toolCalls: ToolCall[] = [...acc.toolCalls.values()].sort((a, b) => a.index - b.index).map((entry) => ({ id: entry.id, type: "function", function: entry.function }));
        if (!acc.content && !toolCalls.length) {
          unavailableUntil.set(providerKey, Date.now() + COOLDOWN_MS);
          continue;
        }
        return json({ id, object: "chat.completion", created, model: "mirus-auto", choices: [{ index: 0, message: { role: "assistant", content: acc.content || null, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) }, finish_reason: acc.finishReason }], ...(acc.usage ? { usage: acc.usage } : {}) });
      } catch {
        clearTimeout(firstTimer);
        if (restTimer) clearTimeout(restTimer);
        unavailableUntil.set(providerKey, Date.now() + COOLDOWN_MS);
        // Fail over quietly. Never log request text, provider keys, or upstream URLs.
      }
    }
    return json({ error: { message: "All configured providers are temporarily unavailable", type: "server_error" } }, 502);
  } finally {
    inFlight -= 1;
  }
}
