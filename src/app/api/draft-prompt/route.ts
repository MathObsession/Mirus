import { NextRequest, NextResponse } from "next/server";
import { buildEngineeringPrompt } from "@/lib/promptTemplate";
import { writeBuildPromptWithNim } from "@/lib/nimDraft";
import { isBlueprint, validatePostRequest } from "@/lib/requestSecurity";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { blueprint?: unknown; customSpark?: unknown };
  if (!isBlueprint(body.blueprint) || body.customSpark !== undefined && typeof body.customSpark !== "string") return NextResponse.json({ error: "invalid_request", message: "Provide a valid blueprint and Custom Spark." }, { status: 400 });
  const customSpark = String(body.customSpark ?? "").slice(0, 280);
  const blueprint = body.blueprint;
  try {
    const nimPrompt = await writeBuildPromptWithNim(customSpark || blueprint.title, blueprint);
    if (nimPrompt) {
      return NextResponse.json({ prompt: nimPrompt.slice(0, 16000), source: "nvidia-nim" }, { headers: { "Cache-Control": "no-store" } });
    }
  } catch { /* fall through to the local template */ }
  return NextResponse.json({ prompt: buildEngineeringPrompt(blueprint, customSpark), source: "local-template" }, { headers: { "Cache-Control": "no-store" } });
}
