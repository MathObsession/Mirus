import { NextResponse } from "next/server";
import { getScorerBankStatus } from "@/lib/scorer";
import { getOllamaStatus } from "@/lib/localOllama";
import { getHostProviders } from "@/lib/hostProviderPool";
import { gatewayHealth } from "@/lib/gateway";
import { getLiveScorerStatus, isLiveScorerConfigured } from "@/lib/remoteScorer";

export const dynamic = "force-dynamic";

export async function GET() {
  const [scorer, ollama, gateway] = await Promise.all([getScorerBankStatus(), getOllamaStatus(), gatewayHealth()]);
  return NextResponse.json({ ...scorer, ...ollama, ...gateway, liveScorerConfigured: isLiveScorerConfigured(), liveScorerStatus: getLiveScorerStatus(), hostProviderCount: getHostProviders().length, azureSandboxConfigured: Boolean(process.env.AZURE_MODEL_URL && process.env.AZURE_MODEL_API_KEY), draftModelAvailable: ollama.ollamaAvailable }, { headers: { "Cache-Control": "no-store" } });
}
