import { NextRequest, NextResponse } from "next/server";
import { mockBlueprints } from "@/data/mockBlueprints";
import { meetsBlueprintThresholds, meetsScoreThresholds, rankLocalBlueprints } from "@/lib/ideaSelection";
import { sanitizeProductText, sanitizeProductValue } from "@/lib/productLanguage";
import { applyProductDirection } from "@/lib/productConcept";
import { validatePostRequest } from "@/lib/requestSecurity";
import type { Blueprint, ResearchReport } from "@/lib/types";
import { applyLiveCombination, generateLiveBlueprint } from "@/lib/remoteScorer";
import { generateCoherenceCombination } from "@/lib/azureModel";
import { generateAlienCombination } from "@/lib/alienScorer";
import { draftWithNim } from "@/lib/nimDraft";

export const runtime = "nodejs";

function buildSections(topic: string, blueprint: Blueprint) {
  const core = blueprint.corePrimitives;
  const extensions = blueprint.modularExtensions;
  const primaryUser = /student|teacher|homework|exam|algebra|math/i.test(topic) ? "a student or teacher"
    : /patient|doctor|clinic|health|medical|medication|appointment/i.test(topic) ? "a patient or care-team member"
      : /small business|shop|store|restaurant|customer|owner/i.test(topic) ? "a small-business owner or customer"
        : /developer|code|coding|programming|api|website|debug|build/i.test(topic) ? "a developer or small team"
          : "someone who needs to complete this task";
  return [
    {
      title: "App idea",
      body: blueprint.thesis,
      bullets: [
        `Primary user: ${primaryUser}.`,
        `First release: a local web app for ${topic.toLowerCase()}.`,
        "Keep one useful workflow working before adding integrations or automation.",
      ],
    },
    {
      title: "Core Engine",
      body: "Build the first user flow around these Technical Primitives:",
      bullets: core.map((item) => `${item.name} — ${item.description}`),
    },
    {
      title: "Modular Extensions",
      body: extensions.length ? "Put these supporting capabilities behind separate interfaces and add them when the first version needs them." : "The first release can stay focused without optional modules.",
      bullets: extensions.map((item) => `${item.name} — ${item.description}`),
    },
    {
      title: "Build first",
      body: blueprint.scope === "48-HOUR MVP" ? "The Core Engine fits a focused two-day prototype." : "Start with one Core Engine flow in the first two days, then add the remaining modules in later iterations.",
      bullets: ["Hours 0–4: sketch the main screen and define its input and result.", "Hours 4–18: build the happy path with local sample data.", "Hours 18–32: add validation, empty states, and one useful failure path.", "Hours 32–48: test with a real user and document setup and limits."],
    },
    {
      title: "Scope check",
      body: "Viability Score and Blind-Spot Score are ranking signals for this combination. They do not show that users want the product or that it is safe for production.",
      bullets: ["Confirm the workflow with someone who would use it.", "Measure one outcome, such as time saved or errors caught.", "For healthcare ideas, keep the prototype away from diagnosis and treatment decisions; use synthetic data."],
    },
  ];
}

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const body = await request.json().catch(() => ({})) as { topic?: unknown; primitiveCount?: unknown; beta?: unknown; avoidIds?: unknown; seedTokenIds?: unknown };
  if (typeof body.topic !== "string" || !body.topic.trim() || body.topic.length > 280) {
    return NextResponse.json({ error: "project_focus_required", message: "Enter a project or user problem of up to 280 characters." }, { status: 400 });
  }

  const topic = sanitizeProductText(body.topic.trim());
  const primitiveCount = Number.isFinite(Number(body.primitiveCount)) ? Math.max(3, Math.min(7, Math.round(Number(body.primitiveCount)))) : 5;
  const beta = Number.isFinite(Number(body.beta)) ? Math.max(0, Math.min(1, Number(body.beta))) : 0.5;
  const avoidIds = Array.isArray(body.avoidIds) ? body.avoidIds.filter((id): id is string => typeof id === "string").slice(0, 200) : [];
  const seedTokenIds = Array.isArray(body.seedTokenIds) ? [...new Set(body.seedTokenIds.filter((id): id is number => Number.isInteger(id) && id >= 0 && id <= 272))].slice(0, 7) : [];
  const ranked = rankLocalBlueprints({ topic, primitiveCount, beta, avoidIds });
  const passingLocal = ranked.find((entry) => meetsBlueprintThresholds(entry.blueprint))?.blueprint;
  const localSelected = passingLocal ?? ranked[0]?.blueprint ?? mockBlueprints.find((blueprint) => blueprint.primitiveCount === primitiveCount) ?? mockBlueprints[0];
  const c1Combination = await generateLiveBlueprint(topic, primitiveCount, beta, avoidIds);
  const c1Passes = Boolean(c1Combination && meetsScoreThresholds(c1Combination.viabilityScore, c1Combination.blindSpotScore) && !(c1Combination.id && avoidIds.includes(c1Combination.id)));
  const alienCombination = c1Passes ? null : await generateAlienCombination(topic, primitiveCount, beta, avoidIds);
  const alienPasses = Boolean(!c1Passes && alienCombination && meetsScoreThresholds(alienCombination.viabilityScore, alienCombination.blindSpotScore) && !(alienCombination.id && avoidIds.includes(alienCombination.id)));
  const azureCombination = c1Passes || alienPasses ? null : await generateCoherenceCombination(topic, primitiveCount, seedTokenIds.length ? seedTokenIds : undefined);
  const azurePasses = Boolean(!c1Passes && !alienPasses && azureCombination && meetsScoreThresholds(azureCombination.viabilityScore, azureCombination.blindSpotScore) && !(azureCombination.id && avoidIds.includes(azureCombination.id)));
  const liveCombination = c1Passes ? c1Combination : alienPasses ? alienCombination : azurePasses ? azureCombination : null;
  const selected = liveCombination ? applyLiveCombination(passingLocal ?? localSelected, liveCombination, topic) : passingLocal;
  if (!selected) {
    return NextResponse.json({ error: "no_blueprint_meets_thresholds", message: "No generated idea clears viability >65 and blind-spot >70 for this topic yet. Try a different topic, primitive count, or exploration level." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const avoidTitles = mockBlueprints.filter((item) => avoidIds.includes(item.id)).map((item) => item.title);
  let draft = null;
  try { draft = await draftWithNim(topic, selected, avoidTitles); } catch { /* Templates remain the fallback. */ }
  const source: ResearchReport["source"] = c1Passes ? "released-model-live" : alienPasses ? "alien-space" : azurePasses ? "azure-coherence" : "curated-fixtures";
  const blueprint = sanitizeProductValue(applyProductDirection(selected, topic, draft));
  const report: ResearchReport = {
    id: blueprint.id,
    topic,
    generatedAt: new Date().toISOString(),
    source,
    overview: blueprint.thesis,
    overviewSource: alienPasses ? "TWO-TOWER AVAILABILITY SCORER" : azurePasses ? "AZURE COHERENCE MODEL" : liveCombination ? "C1 BLOOM LIVE SCORER" : draft ? "NVIDIA NIM PRODUCT DRAFT" : "LOCAL PRODUCT BRIEF",
    sections: buildSections(topic, blueprint).map((section) => ({
      ...section,
      body: sanitizeProductText(section.body),
      ...(section.bullets ? { bullets: section.bullets.map((bullet) => sanitizeProductText(bullet)) } : {}),
    })),
  };

  return NextResponse.json(sanitizeProductValue({ blueprint, report, scorer: source, seedId: (passingLocal ?? localSelected).id }), { headers: { "Cache-Control": "no-store" } });
}
