import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { accountKey, usageStatus } from "@/lib/sandboxUsage";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const sessionIdParam = request.nextUrl.searchParams.get("sessionId") ?? undefined;
  const sessionId = sessionIdParam && /^[a-zA-Z0-9_-]{4,32}$/.test(sessionIdParam) ? sessionIdParam : undefined;
  const email = (await auth().catch(() => null))?.user?.email;
  const account = accountKey(email, sessionId);
  return NextResponse.json(await usageStatus(account), { headers: { "Cache-Control": "no-store" } });
}
