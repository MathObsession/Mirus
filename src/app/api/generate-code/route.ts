import { NextRequest, NextResponse } from "next/server";
import type { Blueprint, ProjectFile } from "@/lib/types";
import { generateProjectWithOllama, getOllamaStatus } from "@/lib/localOllama";
import { generateProject, type ByokSettings } from "@/lib/computeRouter";
import { commitQuota, quotaIdentity, releaseQuota, reserveQuota } from "@/lib/quotaStore";
import { createVisitorId, setVisitorCookie, visitorId } from "@/lib/visitorIdentity";
import { sanitizeProductText, sanitizeProductValue } from "@/lib/productLanguage";
import { isBlueprint, safeProjectFiles, validatePostRequest } from "@/lib/requestSecurity";
import { gatewayHealth, gatewayRequest } from "@/lib/gateway";
import { buildEngineeringPrompt } from "@/lib/promptTemplate";

export const runtime = "nodejs";
export const maxDuration = 600;

function responseWithCookie(body: unknown, request: NextRequest, visitor: string, existing: string | null, init?: ResponseInit) {
  const response = NextResponse.json(sanitizeProductValue(body), init);
  if (!existing) setVisitorCookie(response, visitor, request);
  return response;
}

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { mode?: string; blueprint?: Blueprint; files?: ProjectFile[]; customSpark?: string; byok?: ByokSettings };
  const mode = request.headers.get("x-compute-mode") ?? body.mode;
  if (!mode || !["local-mac", "host-pool-7", "byok", "dell-9b"].includes(mode)) return NextResponse.json({ error: "invalid_mode", message: "Choose Local Mac, Host Pool, or BYOK." }, { status: 400 });
  if (!isBlueprint(body.blueprint) || !safeProjectFiles(body.files)) return NextResponse.json({ error: "invalid_request", message: "A valid blueprint and safe starter file tree are required." }, { status: 400 });
  if (typeof body.customSpark !== "undefined" && typeof body.customSpark !== "string") return NextResponse.json({ error: "invalid_custom_spark", message: "Custom Spark must be text." }, { status: 400 });

  const blueprint = sanitizeProductValue(body.blueprint);
  const files = sanitizeProductValue(body.files);
  const customSpark = sanitizeProductText(body.customSpark ?? "").slice(0, 280);

  if (mode === "byok") {
    try {
      const byok = { provider: request.headers.get("x-byok-provider") ?? "", apiKey: request.headers.get("x-byok-api-key") ?? "", model: request.headers.get("x-byok-model") ?? "", baseUrl: request.headers.get("x-byok-base-url") ?? "" };
      if (!byok.apiKey) return NextResponse.json({ error: "byok_key_required", message: "Save your API key in Compute & API first." }, { status: 400 });
      return NextResponse.json(sanitizeProductValue({ ...(await generateProject(mode, blueprint, files, customSpark, byok)), mode }), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      return NextResponse.json({ error: "byok_generation_failed", message: error instanceof Error ? error.message : "The BYOK provider failed." }, { status: 502 });
    }
  }
  if (mode === "dell-9b") {
    if (!(await gatewayHealth()).remoteLowUsage) return NextResponse.json({ error: "server_busy", message: "Private compute is busy or unavailable. Select Host Pool or BYOK." }, { status: 503 });
    try {
      const value = await gatewayRequest<{ text: string }>("/code-9b", { prompt: buildEngineeringPrompt(blueprint, customSpark), files }, 600_000);
      const result = JSON.parse(value.text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as { files?: unknown };
      if (!safeProjectFiles(result.files) || !result.files.length) throw new Error("The private model returned an invalid project.");
      return NextResponse.json(sanitizeProductValue({ files: result.files, mode, demo: false }));
    } catch { return NextResponse.json({ error: "private_compute_failed", message: "Private compute could not finish. Select Host Pool or BYOK." }, { status: 503 }); }
  }
  if (mode === "host-pool-7") {
    const existing = visitorId(request);
    const visitor = existing ?? createVisitorId();
    const identity = await quotaIdentity(request, visitor);
    const reservation = await reserveQuota(identity);
    if (!reservation.allowed || !reservation.reservation) {
      return responseWithCookie({ error: reservation.busy ? "generation_in_progress" : "weekly_quota_exhausted", message: reservation.busy ? "A Host Pool generation is already in progress." : "Host Pool generation is limited to one successful project per rolling seven days.", resetsAt: reservation.resetsAt }, request, visitor, existing, { status: 429, headers: { "Cache-Control": "no-store" } });
    }
    try {
      const result = await generateProject(mode, blueprint, files, customSpark);
      if (result.demo) {
        await releaseQuota(identity, reservation.reservation);
        return responseWithCookie({ ...result, mode }, request, visitor, existing, { headers: { "Cache-Control": "no-store" } });
      }
      if (!(await commitQuota(identity, reservation.reservation))) throw new Error("Could not commit the weekly quota reservation.");
      return responseWithCookie({ ...result, mode }, request, visitor, existing, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      await releaseQuota(identity, reservation.reservation);
      return responseWithCookie({ error: "host_pool_generation_failed", message: error instanceof Error ? error.message : "All configured providers failed." }, request, visitor, existing, { status: 502, headers: { "Cache-Control": "no-store" } });
    }
  }
  const status = await getOllamaStatus();
  if (!status.ollamaCodeAvailable) return NextResponse.json({ files, demo: true, reason: "ollama-model-unavailable" }, { headers: { "Cache-Control": "no-store" } });

  try {
    const generated = await generateProjectWithOllama(blueprint, files, customSpark);
    const completeProject = new Map(files.map((file) => [file.path, file]));
    for (const file of generated) completeProject.set(file.path, file);
    return NextResponse.json(sanitizeProductValue({ files: [...completeProject.values()], demo: false, model: status.ollamaCodeModel }), { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ files, demo: true, reason: "local-generation-fallback" }, { headers: { "Cache-Control": "no-store" } });
  }
}
