import { NextRequest, NextResponse } from "next/server";
import { validatePostRequest } from "@/lib/requestSecurity";
import { auth } from "@/lib/auth";
import { accountKey, suspendAccount } from "@/lib/sandboxUsage";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { sessionId?: unknown };
  if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{4,32}$/.test(body.sessionId)) {
    return NextResponse.json({ error: "invalid_request", message: "A valid sandbox session is required." }, { status: 400 });
  }
  const email = (await auth().catch(() => null))?.user?.email;
  await suspendAccount(accountKey(email, body.sessionId));
  await suspendAccount(accountKey(null, body.sessionId));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
