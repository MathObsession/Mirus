import { NextRequest, NextResponse } from "next/server";
import type { ProjectFile } from "@/lib/types";
import { safeProjectFiles, validatePostRequest } from "@/lib/requestSecurity";
import { instaboxConfigured, runSandboxAction, sandboxErrorResponse } from "@/lib/instabox";

export const runtime = "nodejs";

const sessionPattern = /^[a-zA-Z0-9_-]{4,32}$/;
const allowedActions = new Set(["start", "build", "test"]);

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { action?: string; files?: ProjectFile[]; sessionId?: string };
  if (typeof body.action !== "string" || !allowedActions.has(body.action) || typeof body.sessionId !== "string" || !sessionPattern.test(body.sessionId) || !safeProjectFiles(body.files)) {
    return NextResponse.json({ error: "invalid_request", message: "Choose a supported preview action and provide a safe project file tree." }, { status: 400 });
  }

  const files = body.files;
  const hasApp = files.some((file) => file.path === "src/app/page.tsx" || file.path === "index.html");
  const hasCore = files.some((file) => file.path.includes("engine") || file.path.includes("core"));
  const action = body.action as "start" | "build" | "test";
  if (instaboxConfigured()) {
    try {
      return NextResponse.json(await runSandboxAction(action, body.sessionId, files), { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const fallback = sandboxErrorResponse(error);
      const details = error && typeof error === "object"
        ? ["stdout", "stderr"].map((key) => (error as Record<string, unknown>)[key]).filter((value): value is string => typeof value === "string" && value.trim().length > 0).join("\n")
        : "";
      return NextResponse.json({ state: fallback.status, ok: false, demo: false, code: fallback.code, message: fallback.message, logs: [fallback.message, ...(details ? [details.slice(-8_000)] : [])] }, { status: fallback.status === "COOLDOWN" ? 429 : 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  const logs = action === "start"
    ? [`DEMO SANDBOX · SIMULATED`, `Session ${body.sessionId} accepted.`, `${files.length} project files loaded for preview.`, hasApp ? "App entry file found." : "No app entry file found yet; use Export .ZIP or Sync to Local Folder to continue locally."]
    : action === "build"
      ? [`DEMO SANDBOX · SIMULATED`, `${files.length} project file paths checked.`, hasCore ? "Core Engine file found." : "Core Engine file is missing.", "No project code was executed in this preview."]
      : [`DEMO SANDBOX · SIMULATED`, `${files.length} project files reviewed.`, files.length > 0 ? "Starter file tree is available for manual review." : "Generate a project before running checks.", "No project code was executed in this preview."];
  const ok = action === "test" ? files.length > 0 : action === "build" ? files.length > 0 && hasCore : true;

  return NextResponse.json({ state: "RUNNING", ok, demo: true, message: `${action.toUpperCase()} PREVIEW COMPLETE · SIMULATED`, logs }, { headers: { "Cache-Control": "no-store" } });
}
