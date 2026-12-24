import { timingSafeEqual } from "node:crypto";
import { getHostProviders } from "@/lib/hostProviderPool";

export const runtime = "nodejs";

function authorized(request: Request) {
  const expected = process.env.MIRUS_ROUTER_API_KEY ?? "";
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (expected.length < 32 || supplied.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(expected));
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return Response.json(
      { error: { message: "Unauthorized", type: "authentication_error" } },
      { status: 401, headers: { "Cache-Control": "no-store", "WWW-Authenticate": "Bearer" } },
    );
  }
  if (!getHostProviders().length) {
    return Response.json(
      { error: { message: "No host providers are configured", type: "server_error" } },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { object: "list", data: [{ id: "mirus-auto", object: "model", owned_by: "mirus" }] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
