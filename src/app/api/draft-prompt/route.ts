import { NextRequest, NextResponse } from "next/server";
import { buildEngineeringPrompt } from "@/lib/promptTemplate";
import { blueprintContext, gatewayRequest } from "@/lib/gateway";
import { isBlueprint, validatePostRequest } from "@/lib/requestSecurity";
import { sanitizeProductValue } from "@/lib/productLanguage";
import { draftProductIdea } from "@/lib/localOllama";
import { applyProductDirection } from "@/lib/productConcept";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { blueprint?: unknown; customSpark?: unknown };
  if (!isBlueprint(body.blueprint) || body.customSpark !== undefined && typeof body.customSpark !== "string") return NextResponse.json({ error: "invalid_request", message: "Provide a valid blueprint and Custom Spark." }, { status: 400 });
  const blueprint = body.blueprint;
  const customSpark = String(body.customSpark ?? "").slice(0, 280);
  try {
    const value = await gatewayRequest<{ prompt?: string }>("/draft-prompt", { blueprint: blueprintContext(blueprint), customSpark }, 60_000);
    const headings = ["SYSTEM OBJECTIVE", "CORE ENGINE WIRING", "MODULAR EXTENSIONS", "DATA & LATENCY CONSTRAINTS", "48-HOUR MVP SCOPE"];
    let cursor = -1;
    if (typeof value.prompt !== "string" || !headings.every((heading) => { const index = value.prompt!.indexOf(heading, cursor + 1); if (index < 0) return false; cursor = index; return true; })) throw new Error("Invalid brief format");
    return NextResponse.json(sanitizeProductValue({ prompt: value.prompt.slice(0, 16000), source: "gateway" }), { headers: { "Cache-Control": "no-store" } });
  } catch {
    try {
      const draft = await draftProductIdea(customSpark || blueprint.title, blueprint);
      if (draft) {
        const drafted = applyProductDirection(blueprint, customSpark, draft);
        return NextResponse.json(sanitizeProductValue({ prompt: buildEngineeringPrompt(drafted, customSpark), source: "azure-draft-model" }), { headers: { "Cache-Control": "no-store" } });
      }
    } catch { /* fall through to the local template */ }
    return NextResponse.json({ prompt: buildEngineeringPrompt(blueprint, customSpark), source: "local-template" }, { headers: { "Cache-Control": "no-store" } });
  }
}
