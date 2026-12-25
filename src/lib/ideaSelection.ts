import { mockBlueprints } from "@/data/mockBlueprints";
import type { Blueprint, ProductDomain } from "@/lib/types";

export type { ProductDomain } from "@/lib/types";
type ProductIntentDomain = ProductDomain | "general";

export const MIN_VIABILITY_SCORE = 65;
export const MIN_BLIND_SPOT_SCORE = 70;

export function meetsScoreThresholds(viabilityScore: number, blindSpotScore: number) {
  return viabilityScore > MIN_VIABILITY_SCORE && blindSpotScore > MIN_BLIND_SPOT_SCORE;
}

export function meetsBlueprintThresholds(blueprint: Blueprint) {
  return meetsScoreThresholds(blueprint.viabilityScore, blueprint.blindSpotScore);
}

const domainRules: Array<{ domain: ProductDomain; pattern: RegExp }> = [
  { domain: "healthcare", pattern: /\b(health|healthcare|medical|medicine|clinic|hospital|patient|nurse|nursing|pharmacy|medication|diagnosis|wellness|care team|lab sample)\b/i },
  { domain: "mathematics", pattern: /\b(math|mathematics|algebra|calculus|geometry|equation|formula|fraction|proof|theorem|unit conversion|statistics|numerical)\b/i },
  { domain: "cybersecurity", pattern: /\b(security|cybersecurity|hacking|threat|breach|vulnerability|credential|passkey|permission|privacy|incident response)\b/i },
  { domain: "finance", pattern: /\b(finance|financial|bank|lending|loan|budget|payment|accounting|invoice)\b/i },
  { domain: "logistics", pattern: /\b(logistics|supply chain|shipment|inventory|warehouse|delivery|fleet|cold chain)\b/i },
  { domain: "developer-tools", pattern: /\b(code|coding|developer|software|website|web app|app|api|database|debug|test|build|deploy|repository|plugin|frontend|backend|programming|saas|tooling)\b/i },
];

const stopWords = new Set(["about", "after", "also", "and", "app", "apps", "build", "can", "for", "from", "help", "into", "make", "that", "the", "their", "this", "through", "with", "website", "websites"]);

export function classifyProductDomain(text: string): ProductIntentDomain {
  for (const rule of domainRules) if (rule.pattern.test(text)) return rule.domain;
  return "general";
}

function tokens(text: string) {
  return new Set((text.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []).filter((word) => !stopWords.has(word)));
}

function overlapScore(topicWords: Set<string>, blueprint: Blueprint) {
  const candidate = tokens([
    blueprint.title,
    blueprint.thesis,
    ...blueprint.domainTags,
    ...blueprint.corePrimitives.flatMap((primitive) => [primitive.name, primitive.domain, primitive.description]),
    ...blueprint.modularExtensions.flatMap((primitive) => [primitive.name, primitive.domain, primitive.description]),
  ].join(" "));
  let score = 0;
  for (const word of topicWords) if (candidate.has(word)) score += 1;
  return score / Math.max(1, topicWords.size);
}

export function rankLocalBlueprints(options: {
  topic: string;
  primitiveCount: number;
  beta: number;
  avoidIds?: Iterable<string>;
  preferredDomain?: ProductDomain;
}) {
  const safeCount = Math.max(3, Math.min(7, Math.round(options.primitiveCount)));
  const beta = Math.max(0, Math.min(1, options.beta));
  const topic = options.topic.trim();
  const domain = options.preferredDomain ?? classifyProductDomain(topic);
  const words = tokens(topic);
  const avoided = new Set(options.avoidIds ?? []);
  const sameSize = mockBlueprints.filter((blueprint) => blueprint.primitiveCount === safeCount);
  const matchingDomain = domain === "general" ? sameSize : sameSize.filter((blueprint) => blueprint.productDomain === domain);
  const pool = matchingDomain.length
    ? matchingDomain
    : domain === "healthcare" || domain === "mathematics"
      ? []
      : sameSize.filter((blueprint) => blueprint.productDomain === "developer-tools").length
        ? sameSize.filter((blueprint) => blueprint.productDomain === "developer-tools")
        : sameSize;
  const scorePool = (candidates: Blueprint[]) => candidates.map((blueprint) => {
    const topicMatch = overlapScore(words, blueprint);
    const combinedScore = (1 - beta) * blueprint.viabilityScore + beta * blueprint.blindSpotScore;
    return { blueprint, topicMatch, combinedScore };
  }).sort((left, right) => right.topicMatch - left.topicMatch || right.combinedScore - left.combinedScore || left.blueprint.id.localeCompare(right.blueprint.id));
  const ranked = scorePool(pool);

  const fresh = ranked.filter(({ blueprint }) => !avoided.has(blueprint.id));
  if (fresh.length) return fresh;
  // Widen instead of repeating: same size any domain, then any size — always
  // excluding recently shown ids so repeated generation keeps moving.
  const widenedSameCount = scorePool(sameSize.filter((blueprint) => !avoided.has(blueprint.id)));
  if (widenedSameCount.length) return widenedSameCount;
  const widenedAnyCount = scorePool(mockBlueprints.filter((blueprint) => !avoided.has(blueprint.id)));
  return widenedAnyCount.length ? widenedAnyCount : ranked;
}

export function selectLocalBlueprint(options: Parameters<typeof rankLocalBlueprints>[0]): Blueprint {
  const ranked = rankLocalBlueprints(options);
  if (ranked.length) return ranked[0].blueprint;
  const fallback = mockBlueprints.find((blueprint) => blueprint.primitiveCount === 3 && blueprint.productDomain === "developer-tools");
  return fallback ?? mockBlueprints[0];
}

export function applyCustomSpark(blueprint: Blueprint, spark: string): Blueprint {
  const cleaned = spark.trim().replace(/[\r\n]+/g, " ").slice(0, 240);
  if (!cleaned) return blueprint;
  const thesis = `${blueprint.thesis} Custom Spark: ${cleaned}.`;
  const sampleFiles = blueprint.sampleFiles.map((file) => file.path === "README.md"
    ? { ...file, content: `${file.content.trim()}\n\n## Custom Spark\n${cleaned}\n` }
    : file);
  return { ...blueprint, thesis, sampleFiles };
}
