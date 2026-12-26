import { NextRequest, NextResponse } from "next/server";
import { validatePostRequest } from "@/lib/requestSecurity";
import { auth } from "@/lib/auth";
import { accountKey, endHeartbeat, heartbeat, isSuspended } from "@/lib/sandboxUsage";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { sessionId?: unknown; phase?: unknown };
  if (typeof body.sessionId !== "string" || !/^[a-zA-Z0-9_-]{4,32}$/.test(body.sessionId)) {
    return NextResponse.json({ error: "invalid_request", message: "A valid sandbox session is required." }, { status: 400 });
  }
  const email = (await auth().catch(() => null))?.user?.email;
  const account = accountKey(email, body.sessionId);
  if (await isSuspended(account)) {
    return NextResponse.json({ error: "account_suspended", message: "This account was suspended after a prohibited terminal action." }, { status: 403 });
  }
  const id = `${account}:${body.sessionId}`;
  if (body.phase === "close") {
    const usage = await heartbeat(account, id);
    await endHeartbeat(id);
    return NextResponse.json({ ok: true, usage }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json({ ok: true, usage: await heartbeat(account, id) }, { headers: { "Cache-Control": "no-store" } });
}
