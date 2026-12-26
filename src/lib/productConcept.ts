import type { Blueprint } from "@/lib/types";
import type { ProductIdeaDraft } from "@/lib/localOllama";
import { classifyProductDomain } from "@/lib/ideaSelection";

function looksLikeMechanisms(spark: string, blueprint: Blueprint) {
  const text = spark.toLowerCase();
  const names = [...blueprint.corePrimitives, ...blueprint.modularExtensions]
    .map((item) => item.name.toLowerCase().split(/\s+/).slice(0, 4).join(" "));
  const hits = names.filter((name) => name.length > 12 && text.includes(name)).length;
  return hits >= 2 || (spark.length > 90 && /\b(integrating|by shifting|by employing|which evaluates|leveraging)\b/i.test(spark));
}

function topicTitle(spark: string) {
  let text = spark.trim().replace(/^a practical web app for [^:]+:\s*/i, "");
  text = text.split(/\s+for\s+(students|people|users|parents|teachers|developers|small|elderly|senior|high school)/i)[0];
  const stopTail = new Set(["in", "for", "on", "of", "the", "a", "an", "and", "to", "with"]);
  const parts = text.split(/\s+/).filter(Boolean).slice(0, 8);
  while (parts.length > 2 && stopTail.has(parts[parts.length - 1].toLowerCase())) parts.pop();
  const words = parts.join(" ");
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : "";
}

function fallbackTitle(spark: string, blueprint: Blueprint) {
  const text = spark.toLowerCase();
  const domain = classifyProductDomain(spark);
  if (looksLikeMechanisms(spark, blueprint)) return blueprint.title;
  const derived = topicTitle(spark);
  if (derived.split(/\s+/).filter(Boolean).length >= 2) return derived.slice(0, 64);
  // A domain-matched seed already has a specific title; prefer it over canned
  // titles so repeated generations don't collapse onto one generic name.
  if (domain !== "general" && blueprint.productDomain === domain) return blueprint.title;
  if (/appointment|doctor visit|clinic visit/.test(text)) return "Appointment Organizer";
  if (/medication|medicine|refill|pill reminder/.test(text)) return "Medication Reminder";
  if (/health|medical|wellness|symptom/.test(text)) return "Personal Health Planner";
  if (/algebra/.test(text)) return "Algebra Practice App";
  if (/geometry/.test(text)) return "Geometry Study App";
  if (/math|mathematics|homework|calculus|equation|formula/.test(text)) return "Math Study Planner";
  if (/budget|expense|spending|saving money/.test(text)) return "Budget Planner";
  if (/travel|trip|vacation/.test(text)) return "Trip Planner";
  if (/meal|recipe|food|grocery/.test(text)) return "Meal Planning App";
  if (/fitness|workout|exercise/.test(text)) return "Fitness Planner";
  if (/music|playlist|song/.test(text)) return "Music Playlist Maker";
  if (/plant|garden/.test(text)) return "Plant Care Tracker";
  if (domain === "cybersecurity") return "Account Safety Checker";
  if (domain === "finance") return "Budget Planner";
  if (domain === "logistics") return "Delivery Tracker";
  return blueprint.title;
}

export function describeBlueprintBenefit(blueprint: Blueprint) {
  const signal = [...blueprint.corePrimitives, ...blueprint.modularExtensions]
    .map((item) => `${item.name} ${item.description}`)
    .join(" ")
    .toLowerCase();
  if (/symbolic algebra|proof checking|constraint solving|property-based testing/.test(signal)) return "It checks work step by step and shows where an answer or result needs attention.";
  if (/spaced repetition/.test(signal)) return "It turns missed questions into short practice sessions the user can return to later.";
  if (/offline|local-first|conflict-free|replicated/.test(signal)) return "It keeps recent work available offline and brings device changes together when the connection returns.";
  if (/append-only event sourcing|causal graph/.test(signal)) return "It keeps a clear timeline of changes so the user can review what happened and continue with confidence.";
  if (/capability-based access|passkey|secure enclave|differential privacy/.test(signal)) return "It keeps personal details private and makes sharing choices clear to the user.";
  if (/differential testing|temporal logic|proof-carrying|invariant/.test(signal)) return "It checks saved examples after a change and makes unexpected results easy to spot.";
  if (/federated search|bloom filter|graph cut|quadtree|index|search/.test(signal)) return "It helps the user find the right saved information quickly, even as their list grows.";
  if (/queueing theory|scheduling|routing|capacity/.test(signal)) return "It highlights the next useful task and makes timing or wait changes easy to follow.";
  return "It saves progress, keeps changes easy to review, and gives the user a clear next step.";
}

function fallbackThesis(spark: string, blueprint: Blueprint) {
  if (looksLikeMechanisms(spark, blueprint) && blueprint.thesis.trim().length > 40) return blueprint.thesis;
  const domain = classifyProductDomain(spark) === "general" ? blueprint.productDomain : classifyProductDomain(spark);
  const audience = domain === "healthcare" ? "people organizing their own appointments, notes, or care tasks"
    : domain === "mathematics" ? "students learning and practicing math"
      : domain === "developer-tools" ? "developers building and maintaining web apps"
        : domain === "cybersecurity" ? "people who want to keep their accounts and projects safer"
          : domain === "finance" ? "people organizing everyday spending and savings"
            : domain === "logistics" ? "people keeping track of deliveries and shared items"
              : "people who want a simple way to finish this task";
  return `A practical web app for ${audience}, focused on: ${spark}. ${describeBlueprintBenefit(blueprint)}`;
}

export function applyProductDirection(blueprint: Blueprint, spark: string, draft: ProductIdeaDraft | null): Blueprint {
  const cleanedSpark = spark.trim().replace(/[\r\n]+/g, " ").slice(0, 280);
  const title = draft?.title ?? fallbackTitle(cleanedSpark, blueprint);
  const thesis = draft?.thesis ?? fallbackThesis(cleanedSpark, blueprint);
  const sampleFiles = blueprint.sampleFiles.map((file) => {
    let content = file.content.split(blueprint.title).join(title).split(blueprint.thesis).join(thesis);
    if (file.path === "README.md") content = `${content.trim()}\n\n## User focus\n${cleanedSpark}\n`;
    return { ...file, content };
  });
  return { ...blueprint, title, thesis, sampleFiles };
}
