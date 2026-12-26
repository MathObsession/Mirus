import { NextRequest, NextResponse } from "next/server";
import type { ProjectFile } from "@/lib/types";
import { safeProjectFiles, validatePostRequest } from "@/lib/requestSecurity";
import { azureSandboxConfigured, runSandboxAction, sandboxErrorResponse, type SandboxByok } from "@/lib/azureSandbox";
import { auth } from "@/lib/auth";
import { accountKey, isSuspended, recordSandboxSeconds, recordTokens, suspendAccount, usageStatus } from "@/lib/sandboxUsage";

export const runtime = "nodejs";
export const maxDuration = 300;

const sessionPattern = /^[a-zA-Z0-9_-]{4,32}$/;
const allowedActions = new Set(["start", "build", "test"]);

function parseByok(body: Record<string, unknown>): SandboxByok | null {
  const baseUrl = typeof body.byokBaseUrl === "string" ? body.byokBaseUrl.trim() : "";
  const model = typeof body.byokModel === "string" ? body.byokModel.trim() : "";
  const apiKey = typeof body.byokApiKey === "string" ? body.byokApiKey : "";
  if (!baseUrl || !model) return null;
  if (!baseUrl.startsWith("https://") || baseUrl.length > 300 || baseUrl.includes("@") || model.length > 200 || /\s/.test(model) || apiKey.length > 512) return null;
  return { byokBaseUrl: baseUrl, byokModel: model, byokApiKey: apiKey };
}

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { action?: string; files?: ProjectFile[]; sessionId?: string; prompt?: unknown; byokBaseUrl?: unknown; byokModel?: unknown; byokApiKey?: unknown };
  if (typeof body.action !== "string" || !allowedActions.has(body.action) || typeof body.sessionId !== "string" || !sessionPattern.test(body.sessionId) || !safeProjectFiles(body.files)) {
    return NextResponse.json({ error: "invalid_request", message: "Choose a supported preview action and provide a safe project file tree." }, { status: 400 });
  }

  const email = (await auth().catch(() => null))?.user?.email;
  const account = accountKey(email, body.sessionId);
  if (await isSuspended(account)) {
    return NextResponse.json({ error: "account_suspended", message: "This account was suspended after a prohibited terminal action. Sandbox access is disabled." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const before = await usageStatus(account);
  if (before.tokensRemaining <= 0) {
    return NextResponse.json({ error: "token_limit", message: `Daily token allowance reached (${before.tokensUsedToday.toLocaleString()} / ${before.tokenLimit.toLocaleString()}). The allowance doubles in the last hour before UTC midnight.` }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  if (before.sandboxSecondsRemaining <= 0) {
    return NextResponse.json({ error: "sandbox_limit", message: "Daily sandbox time limit reached (5h/day). It resets at UTC midnight." }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }

  const files = body.files;
  const hasApp = files.some((file) => file.path === "src/app/page.tsx" || file.path === "index.html");
  const hasCore = files.some((file) => file.path.includes("engine") || file.path.includes("core"));
  const action = body.action as "start" | "build" | "test";
  const byok = parseByok(body as Record<string, unknown>);
  if (azureSandboxConfigured()) {
    try {
      const result = await runSandboxAction(action, body.sessionId, files, typeof body.prompt === "string" && body.prompt.trim() ? body.prompt.trim().slice(0, 2000) : undefined, byok);
      await recordTokens(account, result.tokensUsed);
      await recordSandboxSeconds(account, result.elapsedSeconds);
      return NextResponse.json({ ...result, usage: await usageStatus(account) }, { headers: { "Cache-Control": "no-store" } });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (message.includes("account_suspended")) {
        await suspendAccount(account);
        return NextResponse.json({ error: "account_suspended", message: "This account was suspended after a prohibited terminal action. Sandbox access is disabled." }, { status: 403, headers: { "Cache-Control": "no-store" } });
      }
      const fallback = sandboxErrorResponse(error);
      return NextResponse.json({ state: fallback.status, ok: false, demo: false, code: fallback.code, message: fallback.message, logs: [fallback.message] }, { status: fallback.status === "COOLDOWN" ? 429 : 503, headers: { "Cache-Control": "no-store" } });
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
