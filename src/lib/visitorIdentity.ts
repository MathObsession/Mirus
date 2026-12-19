import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { localAppSecret } from "@/lib/localAppSecret";

export const VISITOR_COOKIE = "mirus_visitor";
const maxAgeSeconds = 60 * 60 * 24 * 365;

function signingKey() {
  return localAppSecret();
}

function sign(id: string) {
  return createHmac("sha256", signingKey()).update(id).digest("base64url");
}

export function visitorId(request: NextRequest) {
  const value = request.cookies.get(VISITOR_COOKIE)?.value;
  if (!value) return null;
  const [id, signature] = value.split(".");
  if (!id || !signature || !/^[a-f0-9]{48}$/.test(id)) return null;
  const expected = Buffer.from(sign(id));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? id : null;
}

export function setVisitorCookie(response: NextResponse, id: string, request?: NextRequest) {
  const forwardedProtocol = request?.headers.get("x-forwarded-proto")?.split(",", 1)[0]?.trim();
  const host = request?.nextUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const localHost = host === "localhost" || host === "::1" || Boolean(host?.startsWith("127.")) || host?.endsWith(".localhost");
  const secure = forwardedProtocol ? forwardedProtocol === "https" : request ? request.nextUrl.protocol === "https:" || process.env.NODE_ENV === "production" && !localHost : process.env.NODE_ENV === "production";
  response.cookies.set(VISITOR_COOKIE, `${id}.${sign(id)}`, {
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
}

export function createVisitorId() {
  return randomBytes(24).toString("hex");
}
