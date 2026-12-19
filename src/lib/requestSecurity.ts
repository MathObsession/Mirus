import { NextRequest, NextResponse } from "next/server";

export function validatePostRequest(request: NextRequest) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return NextResponse.json({ error: "cross_origin_request", message: "This action must come from the Mirus app." }, { status: 403 });
  if (origin) {
    try {
      const suppliedOrigin = new URL(origin);
      const forwardedHost = request.headers.get("x-forwarded-host")?.split(",", 1)[0]?.trim();
      const requestHost = (forwardedHost || request.headers.get("host") || request.nextUrl.host).toLowerCase();
      if (!/^(https?):$/.test(suppliedOrigin.protocol) || suppliedOrigin.host.toLowerCase() !== requestHost) return NextResponse.json({ error: "cross_origin_request", message: "This action must come from the Mirus app." }, { status: 403 });
    } catch { return NextResponse.json({ error: "invalid_origin", message: "The request origin is invalid." }, { status: 403 }); }
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 2_000_000) return NextResponse.json({ error: "request_too_large", message: "This request exceeds the project size limit." }, { status: 413 });
  return null;
}

export function isBlueprint(value: unknown): value is import("@/lib/types").Blueprint {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string" || row.id.length > 100 || typeof row.title !== "string" || row.title.length > 180 || typeof row.thesis !== "string" || row.thesis.length > 5000) return false;
  if (!Array.isArray(row.corePrimitives) || row.corePrimitives.length < 2 || row.corePrimitives.length > 3 || !Array.isArray(row.modularExtensions) || row.modularExtensions.length > 4) return false;
  if (!Number.isInteger(row.primitiveCount) || Number(row.primitiveCount) < 3 || Number(row.primitiveCount) > 7) return false;
  const primitives = [...row.corePrimitives, ...row.modularExtensions];
  if (primitives.length !== Number(row.primitiveCount)) return false;
  return primitives.every((value) => {
    if (!value || typeof value !== "object") return false;
    const primitive = value as Record<string, unknown>;
    return ["name", "domain", "role", "description"].every((key) => typeof primitive[key] === "string" && (primitive[key] as string).length <= 500);
  });
}

export function safeProjectFiles(value: unknown, limits = { count: 100, bytes: 900_000 }): value is import("@/lib/types").ProjectFile[] {
  if (!Array.isArray(value) || value.length > limits.count) return false;
  let bytes = 0;
  for (const item of value) {
    if (!item || typeof item !== "object") return false;
    const file = item as Record<string, unknown>;
    if (typeof file.path !== "string" || typeof file.content !== "string" || file.path.length > 180 || file.content.length > 100_000 || file.path.startsWith("/") || file.path.includes("\\")) return false;
    const segments = file.path.split("/");
    if (segments.some((part) => !part || part === "." || part === ".." || !/^[a-zA-Z0-9._-]+$/.test(part)) || segments.includes(".git") || segments.includes("node_modules") || /^\.env(?:$|\.)/.test(file.path) && !file.path.endsWith(".example")) return false;
    bytes += Buffer.byteLength(file.content);
    if (bytes > limits.bytes) return false;
  }
  return true;
}
