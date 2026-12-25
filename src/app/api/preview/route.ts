import { NextRequest, NextResponse } from "next/server";
import { safeProjectFiles, validatePostRequest } from "@/lib/requestSecurity";

export const runtime = "nodejs";
export const maxDuration = 360;

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const baseUrl = process.env.AZURE_MODEL_URL?.replace(/\/$/, "");
  const apiKey = process.env.AZURE_MODEL_API_KEY;
  if (!baseUrl || !apiKey) {
    return NextResponse.json({ error: "preview_not_configured", message: "Azure sandbox preview is not configured." }, { status: 503 });
  }
  const body = await request.json().catch(() => ({})) as { files?: unknown; sessionId?: unknown };
  if (!safeProjectFiles(body.files)) {
    return NextResponse.json({ error: "invalid_request", message: "Provide a safe project file tree to preview." }, { status: 400 });
  }
  const sessionId = typeof body.sessionId === "string" && /^[a-zA-Z0-9_-]{4,32}$/.test(body.sessionId) ? body.sessionId : undefined;
  try {
    const response = await fetch(`${baseUrl}/preview/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "ngrok-skip-browser-warning": "true",
      },
      body: JSON.stringify({ sessionId, files: body.files }),
      signal: AbortSignal.timeout(330_000),
      cache: "no-store",
      redirect: "error",
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return NextResponse.json({ error: "preview_failed", message: "The Azure sandbox preview check failed. Try again or export the project locally." }, { status: 502 });
    }
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "preview_unavailable", message: "Azure sandbox preview is unreachable. Export the project locally to run it." }, { status: 502 });
  }
}
