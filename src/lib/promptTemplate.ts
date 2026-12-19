import type { Blueprint } from "@/lib/types";

export function buildEngineeringPrompt(blueprint: Blueprint, customSpark = "") {
  return `SYSTEM OBJECTIVE\n${customSpark.trim() || blueprint.thesis}\n\nCORE ENGINE WIRING\n${blueprint.corePrimitives.map((item) => `- ${item.name}: ${item.description}`).join("\n")}\n\nMODULAR EXTENSIONS\n${blueprint.modularExtensions.map((item) => `- ${item.name}: ${item.description}`).join("\n") || "- No optional extensions."}\n\nDATA & LATENCY CONSTRAINTS\nKeep the first release bounded, local-first, and easy to test. Bound payload sizes and make retries idempotent.\n\n48-HOUR MVP SCOPE\nDeliver one narrow end-to-end user flow, one persisted record, and one documented failure path. Defer optional extensions behind clear interfaces.`;
}
