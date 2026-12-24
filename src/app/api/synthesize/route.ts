import { NextRequest, NextResponse } from "next/server";
import type { Blueprint } from "@/lib/types";
import { classifyProductDomain, meetsBlueprintThresholds, meetsScoreThresholds, rankLocalBlueprints, type ProductDomain } from "@/lib/ideaSelection";
import { buildEngineeringPrompt } from "@/lib/promptTemplate";
import { sanitizeProductText, sanitizeProductValue } from "@/lib/productLanguage";
import { isBlueprint, validatePostRequest } from "@/lib/requestSecurity";
import { draftProductIdea } from "@/lib/localOllama";
import { applyProductDirection } from "@/lib/productConcept";
import { applyLiveCombination, scoreLiveSpark } from "@/lib/remoteScorer";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { blueprint?: Blueprint; customSpark?: string; primitiveCount?: number; beta?: number };
  if (!isBlueprint(body.blueprint) || typeof body.customSpark !== "string" || body.customSpark.length > 1000) {
    return NextResponse.json({ error: "invalid_request", message: "A valid blueprint and Custom Spark are required." }, { status: 400 });
  }

  const current = sanitizeProductValue(body.blueprint);
  const customSpark = sanitizeProductText(body.customSpark).trim().slice(0, 280);
  if (!customSpark) return NextResponse.json({ error: "spark_required", message: "Enter a Custom Spark to pair with this app idea." }, { status: 400 });

  const sparkDomain = classifyProductDomain(customSpark);
  const domain: ProductDomain | undefined = sparkDomain === "general" ? current.productDomain : sparkDomain;
  const ranked = rankLocalBlueprints({
    topic: customSpark,
    primitiveCount: body.primitiveCount ?? current.primitiveCount,
    beta: body.beta ?? 0.5,
    avoidIds: [current.id.replace(/-spark$/, "")],
    preferredDomain: domain,
  });
  const passingLocal = ranked.find((entry) => meetsBlueprintThresholds(entry.blueprint))?.blueprint;
  const localSelected = passingLocal ?? ranked[0]?.blueprint ?? current;
  const liveCombination = await scoreLiveSpark(`${customSpark}\nCurrent app: ${current.title}\nCurrent Core Engine: ${current.corePrimitives.map((item) => item.name).join(", ")}`, body.primitiveCount ?? current.primitiveCount);
  const livePasses = Boolean(liveCombination && meetsScoreThresholds(liveCombination.viabilityScore, liveCombination.blindSpotScore));
  const selected = livePasses && liveCombination ? applyLiveCombination(localSelected, liveCombination, customSpark) : passingLocal;
  if (!selected) {
    return NextResponse.json({ error: "no_blueprint_meets_thresholds", message: "No idea paired with this Custom Spark clears viability >65 and blind-spot >70 yet. Reword the spark or try another primitive count." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  let draft = null;
  try { draft = await draftProductIdea(customSpark, selected); } catch { /* Keep Custom Spark useful with the local matching fallback. */ }
  const blueprint = { ...applyProductDirection(selected, customSpark, draft), id: `${selected.id}-spark` };
  const scores = ranked.filter((entry) => meetsBlueprintThresholds(entry.blueprint)).slice(0, 12).map(({ blueprint: item, topicMatch, combinedScore }) => ({
    id: item.id,
    title: item.title,
    primitiveCount: item.primitiveCount,
    corePrimitives: item.corePrimitives,
    modularExtensions: item.modularExtensions,
    domainTags: item.domainTags,
    viabilityScore: item.viabilityScore,
    blindSpotScore: item.blindSpotScore,
    topicMatch: Math.round(topicMatch * 100),
    combinedScore: Math.round(combinedScore * 100) / 100,
  }));
  const prompt = buildEngineeringPrompt(blueprint, customSpark);

  return NextResponse.json(sanitizeProductValue({
    demo: !livePasses,
    blueprint,
    thesis: blueprint.thesis,
    scoring: { source: livePasses ? "RELEASED C1 BLOOM MODEL" : "LOCAL CURATED MATCH", scores: livePasses ? [{ ...selected, topicMatch: 100 }] : scores },
    prompt,
  }), { headers: { "Cache-Control": "no-store" } });
}
