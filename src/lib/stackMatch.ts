import type { Blueprint } from "@/lib/types";

const languageSignals: Record<string, string[]> = {
  typescript: ["web", "developer", "software", "identity", "security", "network", "distributed", "database", "testing", "tooling"],
  javascript: ["web", "developer", "software", "identity", "security", "network", "distributed", "database", "testing", "tooling"],
  python: ["data", "privacy", "probabilistic", "automation", "science", "machine", "cryptography", "security", "monitoring", "research"],
  go: ["distributed", "network", "storage", "systems", "security", "infrastructure", "service"],
  rust: ["security", "cryptography", "storage", "systems", "formal", "network", "privacy", "performance"],
  java: ["distributed", "enterprise", "database", "identity", "security", "service", "infrastructure"],
  kotlin: ["identity", "security", "distributed", "application", "service"],
  "c#": ["enterprise", "identity", "security", "database", "service", "application"],
  sql: ["data", "database", "storage", "search", "records"],
  c: ["systems", "network", "security", "storage", "firmware", "hardware"],
  "c++": ["systems", "network", "security", "storage", "firmware", "hardware"],
};

export type StackLanguage = { name: string; count: number };

export function stackAffinity(blueprint: Blueprint, languages: StackLanguage[]) {
  if (!languages.length) return 0;
  const context = [...blueprint.domainTags, ...blueprint.corePrimitives.map((item) => item.domain), ...blueprint.modularExtensions.map((item) => item.domain), blueprint.title].join(" ").toLowerCase();
  const scores = languages.flatMap((language) => {
    const signals = languageSignals[language.name.toLowerCase()] ?? [];
    return signals.length ? [{
      score: signals.filter((signal) => context.includes(signal)).length / signals.length,
      weight: Math.max(1, Math.min(100, Math.round(language.count))),
    }] : [];
  });
  const totalWeight = scores.reduce((total, item) => total + item.weight, 0);
  return totalWeight ? Math.round((scores.reduce((total, item) => total + item.score * item.weight, 0) / totalWeight) * 100) : 0;
}
