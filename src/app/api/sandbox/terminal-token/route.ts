import { NextRequest, NextResponse } from "next/server";
import { createHmac } from "node:crypto";
import { validatePostRequest } from "@/lib/requestSecurity";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const apiKey = process.env.AZURE_MODEL_API_KEY;
  const baseUrl = process.env.AZURE_MODEL_URL?.replace(/\/$/, "");
  if (!apiKey || !baseUrl) {
    return NextResponse.json({ error: "terminal_not_configured", message: "Azure sandbox terminal is not configured." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as { sessionId?: unknown };
  if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{4,32}$/.test(body.sessionId)) {
    return NextResponse.json({ error: "invalid_request", message: "A valid sandbox session is required." }, { status: 400 });
  }
  const exp = Math.floor(Date.now() / 1000) + 120;
  const sig = createHmac("sha256", apiKey).update(`${body.sessionId}:${exp}`).digest("hex");
  const wsBase = baseUrl.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
  return NextResponse.json(
    { url: `${wsBase}/sandbox/${body.sessionId}/terminal/ws?token=${exp}.${sig}` },
    { headers: { "Cache-Control": "no-store" } },
  );
}
