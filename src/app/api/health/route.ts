import { NextResponse } from "next/server";
import { getScorerBankStatus } from "@/lib/scorer";
import { getOllamaStatus } from "@/lib/localOllama";
import { getHostProviders } from "@/lib/hostProviderPool";
import { gatewayHealth } from "@/lib/gateway";

export const dynamic = "force-dynamic";

export async function GET() {
  const [scorer, ollama, gateway] = await Promise.all([getScorerBankStatus(), getOllamaStatus(), gatewayHealth()]);
  return NextResponse.json({ ...scorer, ...ollama, ...gateway, hostProviderCount: getHostProviders().length, instaboxConfigured: Boolean(process.env.INSTABOX_API_KEY || process.env.INSTABOX_API) }, { headers: { "Cache-Control": "no-store" } });
}
