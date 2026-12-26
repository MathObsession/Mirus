import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { validatePostRequest } from "@/lib/requestSecurity";
import { auth } from "@/lib/auth";
import { accountKey, isSuspended, usageStatus } from "@/lib/sandboxUsage";
import { pushSandboxConfig } from "@/lib/azureSandbox";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const apiKey = process.env.AZURE_MODEL_API_KEY;
  const baseUrl = process.env.AZURE_MODEL_URL?.replace(/\/$/, "");
  if (!apiKey || !baseUrl) {
    return NextResponse.json({ error: "terminal_not_configured", message: "Azure sandbox terminal is not configured." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as { sessionId?: unknown; byokBaseUrl?: unknown; byokModel?: unknown; byokApiKey?: unknown };
  if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{4,32}$/.test(body.sessionId)) {
    return NextResponse.json({ error: "invalid_request", message: "A valid sandbox session is required." }, { status: 400 });
  }
  const email = (await auth().catch(() => null))?.user?.email;
  const account = accountKey(email, body.sessionId);
  if (await isSuspended(account) || await isSuspended(accountKey(null, body.sessionId))) {
    return NextResponse.json({ error: "account_suspended", message: "This account was suspended after a prohibited terminal action. Sandbox access is disabled." }, { status: 403 });
  }
  const usage = await usageStatus(account);
  if (usage.tokensRemaining <= 0) {
    return NextResponse.json({ error: "token_limit", message: `Daily token allowance reached (${usage.tokensUsedToday.toLocaleString()} / ${usage.tokenLimit.toLocaleString()}).` }, { status: 429 });
  }
  if (usage.sandboxSecondsRemaining <= 0) {
    return NextResponse.json({ error: "sandbox_limit", message: "Daily sandbox time limit reached (5h/day). It resets at UTC midnight." }, { status: 429 });
  }
  const byokBaseUrl = typeof body.byokBaseUrl === "string" ? body.byokBaseUrl.trim() : "";
  const byokModel = typeof body.byokModel === "string" ? body.byokModel.trim() : "";
  const byokApiKey = typeof body.byokApiKey === "string" ? body.byokApiKey : "";
  if (byokBaseUrl && byokModel && byokBaseUrl.startsWith("https://") && byokBaseUrl.length <= 300 && !byokBaseUrl.includes("@") && byokModel.length <= 200 && !/\s/.test(byokModel) && byokApiKey.length <= 512) {
    await pushSandboxConfig(body.sessionId, { byokBaseUrl, byokModel, byokApiKey });
  }
  const exp = Math.floor(Date.now() / 1000) + 120;
  const sig = createHmac("sha256", apiKey).update(`${body.sessionId}:${exp}`).digest("hex");
  const wsBase = baseUrl.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
  return NextResponse.json(
    { url: `${wsBase}/sandbox/${body.sessionId}/terminal/ws?token=${exp}.${sig}`, usage },
    { headers: { "Cache-Control": "no-store" } },
  );
}
