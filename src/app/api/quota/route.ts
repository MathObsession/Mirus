import { NextRequest, NextResponse } from "next/server";
import { quotaIdentity, quotaStatus } from "@/lib/quotaStore";
import { createVisitorId, setVisitorCookie, visitorId } from "@/lib/visitorIdentity";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const existing = visitorId(request);
  const id = existing ?? createVisitorId();
  const identity = await quotaIdentity(request, id);
  const quota = await quotaStatus(identity);
  const response = NextResponse.json({ remaining: quota.remaining, resetsAt: quota.resetsAt, demo: false }, { headers: { "Cache-Control": "no-store" } });
  if (!existing) setVisitorCookie(response, id, request);
  return response;
}
