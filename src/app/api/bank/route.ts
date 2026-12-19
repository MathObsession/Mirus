import { NextRequest, NextResponse } from "next/server";
import { rankBlueprints } from "@/lib/scorer";
import { stackAffinity } from "@/lib/stackMatch";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const count = Number(request.nextUrl.searchParams.get("k") ?? 5);
  const beta = Number(request.nextUrl.searchParams.get("beta") ?? 0.5);
  const safeBeta = Number.isFinite(beta) ? Math.max(0, Math.min(1, beta)) : 0.5;
  const requestedLimit = Number(request.nextUrl.searchParams.get("limit") ?? 48);
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(100, Math.round(requestedLimit))) : 48;
  const languages = (request.nextUrl.searchParams.get("stack") ?? "").split(",").flatMap((value) => {
    const [rawName, rawCount] = value.split(":", 2);
    const name = rawName.trim().slice(0, 32);
    const count = Number(rawCount);
    return /^[a-zA-Z#+.-]{1,32}$/.test(name) ? [{ name, count: Number.isFinite(count) ? Math.max(1, Math.min(100, Math.round(count))) : 1 }] : [];
  }).slice(0, 12);
  const ranked = (await rankBlueprints(count, safeBeta)).map((blueprint) => ({ ...blueprint, stackAffinity: stackAffinity(blueprint, languages), ...(languages.length ? { stackLanguages: languages.map((language) => language.name) } : {}) }))
    .sort((a, b) => ((1 - safeBeta) * b.viabilityScore + safeBeta * b.blindSpotScore + (b.stackAffinity ?? 0) * 0.04) - ((1 - safeBeta) * a.viabilityScore + safeBeta * a.blindSpotScore + (a.stackAffinity ?? 0) * 0.04))
  const titleCounts = new Map<string, number>();
  const firstPass = ranked.filter((blueprint) => {
    const count = titleCounts.get(blueprint.title) ?? 0;
    if (count >= 2) return false;
    titleCounts.set(blueprint.title, count + 1);
    return true;
  });
  const selectedIds = new Set(firstPass.map((blueprint) => blueprint.id));
  const blueprints = [...firstPass, ...ranked.filter((blueprint) => !selectedIds.has(blueprint.id))].slice(0, limit);
  const points = blueprints.map((item) => ({ id: item.id, viabilityScore: item.viabilityScore, blindSpotScore: item.blindSpotScore, primitiveCount: item.primitiveCount, stackAffinity: item.stackAffinity ?? 0 }));
  return NextResponse.json({ blueprints, points, count: blueprints.length }, { headers: { "Cache-Control": "private, max-age=10" } });
}
