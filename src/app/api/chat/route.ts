import { NextRequest, NextResponse } from "next/server";
import type { Blueprint, ProjectFile } from "@/lib/types";
import { sanitizeProductText, sanitizeProductValue } from "@/lib/productLanguage";
import { isBlueprint, safeProjectFiles, validatePostRequest } from "@/lib/requestSecurity";
import { chatWithOllama } from "@/lib/localOllama";
import { chatWithByok, type ByokSettings } from "@/lib/computeRouter";
import { chatFromHostPool } from "@/lib/hostProviderPool";
import { gatewayChat } from "@/lib/gateway";

export const runtime = "nodejs";

function localFallback(blueprint: Blueprint, files: ProjectFile[], message: string) {
  const asksForSchema = /schema|database|sql|table/i.test(message);
  const asksForTests = /test|testing|case|regression/i.test(message);
  const path = asksForSchema ? "src/db/schema.sql" : asksForTests ? "src/core/engine.test.ts" : files[0]?.path ?? "src/core/engine.ts";
  const content = asksForSchema
    ? "CREATE TABLE IF NOT EXISTS work_items (\n  id TEXT PRIMARY KEY,\n  label TEXT NOT NULL,\n  status TEXT NOT NULL CHECK (status IN ('open', 'done')),\n  created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n);\n\nCREATE INDEX IF NOT EXISTS work_items_status_idx ON work_items (status);\n"
    : asksForTests
      ? `import { describe, expect, it } from "vitest";\nimport { updateWorkItem } from "./engine";\n\ndescribe("${blueprint.title}", () => {\n  it("rejects an unknown item id", () => {\n    expect(() => updateWorkItem([], "missing", "done")).toThrow();\n  });\n});\n`
      : `export type OperationResult = { ok: true; reference: string } | { ok: false; reason: string };\n\nexport function handleOperation(input: { source?: string; payload?: unknown }): OperationResult {\n  if (!input.source || input.payload === undefined) {\n    return { ok: false, reason: "A source and payload are required" };\n  }\n\n  return { ok: true, reference: \`${blueprint.id}-\${Date.now().toString(36)}\` };\n}\n`;
  const answer = asksForSchema
    ? "A starter schema is ready. It uses synthetic app records; review retention, access control, and domain-specific rules before connecting real data."
    : asksForTests
      ? "I prepared a small regression test around the Core Engine. Review the import path and install your project's test runner before applying it."
      : `For ${blueprint.title}, keep ${blueprint.corePrimitives[0]?.name ?? "the Core Engine"} behind one service boundary. I prepared a small validation-first edit for the current project. Start Ollama for model-assisted file edits.`;
  return { demo: true, source: "demo" as const, answer, edit: { path, content, summary: asksForSchema ? "Add a starter app data table" : asksForTests ? "Add a Core Engine regression case" : "Add explicit input validation and typed result handling" } };
}

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { blueprint?: Blueprint; files?: ProjectFile[]; message?: string; messages?: Array<{ role?: string; content?: string }> };
  if (!isBlueprint(body.blueprint) || typeof body.message !== "string" || body.message.length > 1500 || body.files !== undefined && !safeProjectFiles(body.files)) {
    return NextResponse.json({ error: "invalid_request", message: "A valid blueprint, message, and safe project tree are required." }, { status: 400 });
  }
  const blueprint = sanitizeProductValue(body.blueprint);
  const files = sanitizeProductValue(body.files ?? []);
  const message = sanitizeProductText(body.message);
  const history = (Array.isArray(body.messages) ? body.messages : []).flatMap((turn) => turn && (turn.role === "assistant" || turn.role === "user") && typeof turn.content === "string"
    ? [{ role: turn.role as "assistant" | "user", content: sanitizeProductText(turn.content).slice(0, 1200) }]
    : []).slice(-6);

  const byok = { provider: request.headers.get("x-byok-provider") ?? "", apiKey: request.headers.get("x-byok-api-key") ?? "", model: request.headers.get("x-byok-model") ?? "", baseUrl: request.headers.get("x-byok-base-url") ?? "" } satisfies ByokSettings;
  if (byok.apiKey) {
    try { return NextResponse.json(sanitizeProductValue({ ...(await chatWithByok(byok, blueprint, files, message)), source: "byok" })); }
    catch { return NextResponse.json({ error: "byok_chat_failed", message: "Your provider could not complete this request. Check its settings and retry." }, { status: 502 }); }
  }
  try {
    return NextResponse.json(sanitizeProductValue(await chatWithOllama(blueprint, files, message, history)));
  } catch {
    try {
      if (process.env.C1_BLOOM_SERVER_URL) return NextResponse.json(sanitizeProductValue(await gatewayChat(blueprint, files, message)));
    } catch { /* Host Pool remains the next available server path. */ }
    try {
      const hosted = await chatFromHostPool(blueprint, files, message);
      if (hosted) return NextResponse.json(sanitizeProductValue({ ...hosted, source: "host-pool" }));
    } catch { /* Keep the deterministic local fallback available when providers fail. */ }
    return NextResponse.json(sanitizeProductValue(localFallback(blueprint, files, message)));
  }
}
