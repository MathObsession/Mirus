import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { mockBlueprints } from "@/data/mockBlueprints";
import type { Blueprint, Primitive } from "@/lib/types";
import { sanitizeProductText } from "@/lib/productLanguage";

let bankPromise: Promise<Blueprint[]> | undefined;
let bankSource: "released-models" | "curated-fixtures" = "curated-fixtures";

function concisePrimitiveName(value: string) {
  const ignored = new Set(["a", "an", "and", "as", "at", "by", "for", "from", "in", "into", "of", "on", "or", "the", "through", "to", "using", "with", "while", "when", "because", "advanced", "strategic"]);
  const words = sanitizeProductText(value).match(/[A-Za-z0-9][A-Za-z0-9+.#-]*/g) ?? [];
  const selected: string[] = [];
  for (const word of words) {
    if (!selected.length && ignored.has(word.toLowerCase())) continue;
    if (ignored.has(word.toLowerCase())) continue;
    selected.push(word);
    if (selected.length === 4) break;
  }
  return selected.join(" ").slice(0, 52) || "Technical Primitive";
}

function toPrimitive(value: unknown, index: number): Primitive {
  if (typeof value === "string") return { name: concisePrimitiveName(value), domain: "Engineering", role: index < 3 ? "Primary mechanism" : "Optional extension", description: sanitizeProductText(value) };
  if (value && typeof value === "object") {
    const row = value as Partial<Primitive>;
    const description = sanitizeProductText(String(row.description ?? "A proven technical mechanism in this blueprint."));
    return { name: sanitizeProductText(String(row.name ?? concisePrimitiveName(description))).slice(0, 64), domain: sanitizeProductText(String(row.domain ?? "Engineering")), role: String(row.role ?? (index < 3 ? "Primary mechanism" : "Optional extension")), description };
  }
  return { name: `Technical Primitive ${index + 1}`, domain: "Engineering", role: index < 3 ? "Primary mechanism" : "Optional extension", description: "A proven technical mechanism in this blueprint." };
}

function starterFiles(title: string, thesis: string, core: Primitive[], extensions: Primitive[]): Blueprint["sampleFiles"] {
  const coreList = core.map((item) => `- ${item.name}: ${item.description}`).join("\n");
  const extensionList = extensions.map((item) => `- ${item.name}: ${item.description}`).join("\n") || "- None required for the first release.";
  const appTitle = JSON.stringify(title);
  const appThesis = JSON.stringify(thesis);
  const page = `"use client";\n\nimport { useState } from "react";\n\nconst title = ${appTitle};\nconst summary = ${appThesis};\n\nexport default function Home() {\n  const [sample, setSample] = useState("");\n  const [status, setStatus] = useState("Add a sample case to begin.");\n  function reviewCase() {\n    setStatus(sample.trim() ? \`Ready to review: \${sample.trim()}\` : "Enter a sample case first.");\n  }\n  return <main style={{ maxWidth: 880, margin: "48px auto", padding: 24, fontFamily: "Arial, sans-serif" }}>\n    <p>DEVELOPER TOOL · LOCAL MVP</p><h1>{title}</h1><p>{summary}</p>\n    <section style={{ borderTop: "1px solid #56717e", marginTop: 32, paddingTop: 24 }}><h2>Review a sample case</h2><label htmlFor="case-input">Request, fixture, or behavior to inspect</label><textarea id="case-input" value={sample} onChange={(event) => setSample(event.target.value)} rows={4} style={{ display: "block", width: "100%", margin: "12px 0" }} placeholder="Use sample data" /><button onClick={reviewCase}>Review sample</button><p role="status" aria-live="polite">{status}</p></section>\n  </main>;\n}\n`;
  const packageJson = JSON.stringify({ name: "mirus-developer-tool", private: true, scripts: { dev: "next dev --webpack", build: "next build --webpack", start: "next start" }, dependencies: { next: "16.5.3", react: "19.3.1", "react-dom": "19.3.1" }, devDependencies: { "@types/node": "^22.0.0", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0", typescript: "^6.0.0" } }, null, 2);
  return [
    { path: "package.json", language: "json", content: packageJson },
    { path: "tsconfig.json", language: "json", content: JSON.stringify({ compilerOptions: { target: "ES2017", lib: ["dom", "dom.iterable", "esnext"], allowJs: true, skipLibCheck: true, strict: true, noEmit: true, esModuleInterop: true, module: "esnext", moduleResolution: "bundler", resolveJsonModule: true, isolatedModules: true, jsx: "react-jsx", incremental: true, plugins: [{ name: "next" }], paths: { "@/*": ["./src/*"] } }, include: ["next-env.d.ts", ".next/types/**/*.ts", ".next/dev/types/**/*.ts", "**/*.ts", "**/*.tsx"], exclude: ["node_modules"] }, null, 2) },
    { path: "next.config.ts", language: "typescript", content: "import type { NextConfig } from \"next\";\n\nconst nextConfig: NextConfig = {};\nexport default nextConfig;\n" },
    { path: "README.md", language: "markdown", content: `# ${title}\n\n${thesis}\n\n## Core Engine\n${coreList}\n\n## Modular Extensions\n${extensionList}\n\n## Local run\n\nStart with one input path and keep optional mechanisms behind interfaces.\n` },
    { path: "src/app/layout.tsx", language: "tsx", content: `import type { Metadata } from "next";\nimport "./globals.css";\n\nexport const metadata: Metadata = { title: ${appTitle}, description: ${appThesis} };\n\nexport default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {\n  return <html lang="en"><body>{children}</body></html>;\n}\n` },
    { path: "src/app/globals.css", language: "css", content: ":root { color-scheme: dark; background: #101316; color: #e8f0ef; font-family: Arial, sans-serif; }\n* { box-sizing: border-box; }\nbody { margin: 0; min-height: 100vh; }\nbutton, textarea { font: inherit; }\nbutton { border: 1px solid #56717e; background: #a8c5cf; color: #101316; padding: 10px 14px; cursor: pointer; }\ntextarea { background: #26343d; border: 1px solid #56717e; color: #e8f0ef; padding: 12px; }\n" },
    { path: "src/app/page.tsx", language: "tsx", content: page },
    { path: "src/core/engine.ts", language: "typescript", content: `export type OperationResult = { ok: true; reference: string } | { ok: false; reason: string };\n\nexport function handleOperation(input: { source?: string; payload?: unknown }): OperationResult {\n  if (!input.source || input.payload === undefined) {\n    return { ok: false, reason: "A source and payload are required" };\n  }\n\n  return { ok: true, reference: \`operation-\${Date.now().toString(36)}\` };\n}\n` },
    { path: "src/core/policy.ts", language: "typescript", content: `export const policy = {\n  maxPayloadBytes: 64_000,\n  requireVerifiedSource: true,\n  retentionDays: 30,\n} as const;\n\nexport function isPayloadWithinLimit(bytes: number) {\n  return Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= policy.maxPayloadBytes;\n}\n` },
    { path: "ARCHITECTURE.md", language: "markdown", content: `# Architecture\n\n\`\`\`mermaid\nflowchart LR\n  A[Input] --> B[Core Engine]\n  B --> C[Policy checks]\n  C --> D[Verified result]\n\`\`\`\n\nThe first release connects the Core Engine in one narrow flow. Add Modular Extensions only after the first evaluation identifies a need.\n` },
  ];
}

function appConcept(core: Primitive[], extensions: Primitive[]) {
  const primitives = [...core, ...extensions];
  const signal = primitives.map((item) => `${item.name} ${item.description}`).join(" ").toLowerCase();
  const signature = primitives.map((item) => item.name.toLowerCase()).join("|");
  let hash = 2_166_136_261;
  for (const character of signature) hash = Math.imul(hash ^ character.charCodeAt(0), 16_777_619);
  const pick = (options: Array<{ title: string; thesis: string }>) => options[(hash >>> 0) % options.length];

  if (/prompt|instruction template|language model|transformer|neural network|model output|generation/.test(signal)) return pick([
    { title: "AI Feature Testbench", thesis: "A coding app for saving realistic examples of an AI feature, checking its answers after a change, and fixing problems before release." },
    { title: "Website Test Dashboard", thesis: "A developer website for saving important user flows, checking them after an update, and finding which part of a site stopped working." },
    { title: "Code Review Checklist", thesis: "A simple coding app that turns a proposed change into a clear review list and helps a team catch missed checks before merging." },
    { title: "Build Error Helper", thesis: "A coding app that saves a failed build, compares it with the last working version, and gives developers a clear place to start debugging." },
    { title: "API Test Dashboard", thesis: "A developer workspace for saving API examples, checking responses after a code change, and finding which endpoints need attention." },
    { title: "Project Setup Assistant", thesis: "A coding app that checks a project's basic setup, highlights common configuration problems, and gives developers a practical fix list." },
    { title: "Website Performance Checker", thesis: "A website that runs a saved set of common user actions after each update and makes slow pages easy to spot." },
    { title: "App Release Checklist", thesis: "A simple release app that groups the checks for one update and helps a small team track what still needs attention." },
    { title: "Bug Report Tracker", thesis: "A team workspace for recording bugs with clear steps to reproduce them, assigning a fix, and confirming the issue is gone." },
    { title: "Website Search Tester", thesis: "A developer app for checking whether visitors can still find the right pages after a site's content or search settings change." },
    { title: "Project Launch Checklist", thesis: "A simple web app that helps a small team plan a launch, track open tasks, and see what still needs to be done." },
  ]);
  if (/attention|context window|long-context|token budget|sequence length|gradient|learning rate|optimizer|training schedule/.test(signal)) return pick([
    { title: "App Speed Monitor", thesis: "A developer dashboard that shows whether an app update made common screens or requests slower, with a short list of examples to investigate." },
    { title: "Website Performance Checker", thesis: "A website that runs a saved set of common user actions after each update and makes slow pages easy to spot." },
    { title: "AI Feature Cost Tracker", thesis: "A developer tool that compares response time and usage costs for saved app examples before a team releases an update." },
  ]);
  if (/embedding|vector quant|representation|semantic search|retrieval/.test(signal)) return pick([
    { title: "Website Search Tester", thesis: "A developer app for checking whether visitors can still find the right pages after a site's content or search settings change." },
    { title: "Store Search Preview", thesis: "A simple product search app where a shop owner can try common customer searches and fix results that hide useful items." },
    { title: "Search Results Checker", thesis: "A coding tool that replays everyday searches after a website update and points out missing or out-of-order results." },
  ]);
  if (/honeytoken|decoy credential|credential misuse|permission|access control|security|policy/.test(signal)) return pick([
    { title: "Website Safety Checklist", thesis: "A developer app that checks a website's key safety settings, explains any change in plain language, and gives the owner a clear list to review." },
    { title: "Project Access Manager", thesis: "A small team app for seeing who can access a project, reviewing permission changes, and removing access that is no longer needed." },
    { title: "Password Leak Alert", thesis: "A private security dashboard that helps a small team review suspicious sign-in alerts and record the steps taken to secure an account." },
  ]);
  if (/offline|delay-tolerant|intermittent link|replica|consensus|replicated|conflict-free/.test(signal)) return pick([
    { title: "Offline Team Board", thesis: "A team task app that keeps working without a connection, saves everyone's changes, and shows clear next steps when devices reconnect." },
    { title: "Shared Notes App", thesis: "A notes website for small groups to write together, keep a readable edit history, and continue working when the network drops." },
    { title: "Family Plans Calendar", thesis: "A shared calendar that lets family members update plans from their own devices and resolve overlapping changes when they are back online." },
  ]);
  if (/merkle|threshold signature|signed artifact|cryptographic proof|content-addressed|erasure coding|artifact identity|hash/.test(signal)) return pick([
    { title: "Project Change History", thesis: "A developer website that keeps a clear history of project files, shows what changed, and helps restore a known working version." },
    { title: "Team Approval Tracker", thesis: "A small team app that collects approvals for an important change and keeps a clear record of who reviewed it." },
    { title: "File Backup Checker", thesis: "A local app that checks saved project backups, flags missing or changed files, and makes it easy to find a usable copy." },
  ]);
  if (/network|retry|packet|routing/.test(signal)) return pick([
    { title: "API Request Tester", thesis: "A developer website for trying common API requests, saving useful examples, and checking whether an update changed the results." },
    { title: "Website Uptime Monitor", thesis: "A small dashboard that checks whether a website's main pages are available and shows recent errors in one readable timeline." },
    { title: "Form Submission Checker", thesis: "A web app that helps a developer test signup and contact forms, catch failed submissions, and review what happens after each attempt." },
  ]);
  if (/queue|optimization|scheduling|capacity|routing|resource/.test(signal)) return pick([
    { title: "Team Task Planner", thesis: "A task planning app that helps a small team see what is due, balance the workload, and choose the next useful task." },
    { title: "Build Status Dashboard", thesis: "A developer website that shows which project builds are running or failing and helps a team find the next action to take." },
    { title: "Appointment Planner", thesis: "A scheduling app that helps a group find a time everyone can attend and keeps changes visible to the people involved." },
  ]);
  if (/compiler|syntax tree|compile error/.test(signal)) return pick([
    { title: "Build Error Helper", thesis: "A coding app that saves a failed build, compares it with the last working version, and gives developers a clear place to start debugging." },
    { title: "Code Error Reproducer", thesis: "A simple developer tool for saving the steps that caused a bug and replaying them after a fix or code update." },
    { title: "Website Debugging Guide", thesis: "A coding workspace that turns a website error into a short checklist of steps a developer can follow and verify." },
  ]);
  if (/differential testing|property-based|regression test|test case|formal method|proof-carrying|invariant|proof checking/.test(signal)) return pick([
    { title: "Website Test Dashboard", thesis: "A developer website for saving important user flows, checking them after an update, and finding which part of a site stopped working." },
    { title: "App Release Checklist", thesis: "A simple release app that groups the checks for one update and helps a small team track what still needs attention." },
    { title: "Bug Report Tracker", thesis: "A team workspace for recording bugs with clear steps to reproduce them, assigning a fix, and confirming the issue is gone." },
  ]);
  if (/program analysis|source code|code change|database|query|data|index|graph|search/.test(signal)) return pick([
    { title: "API Test Dashboard", thesis: "A developer workspace for saving API examples, checking responses after a code change, and finding which endpoints need attention." },
    { title: "Website Content Manager", thesis: "A small website for organizing pages and updates, with a clear preview so an editor can check changes before publishing." },
    { title: "Project Setup Assistant", thesis: "A coding app that checks a project's basic setup, highlights common configuration problems, and gives developers a practical fix list." },
  ]);
  return pick([
    { title: "Project Launch Checklist", thesis: "A simple web app that helps a small team plan a launch, track open tasks, and see what still needs to be done." },
    { title: "App Bug Tracker", thesis: "A small team website for recording app problems, sharing clear reproduction steps, and following each fix through to completion." },
    { title: "Team Project Board", thesis: "A straightforward project board for organizing work, assigning clear owners, and keeping progress easy to understand." },
  ]);
}

async function readBank(): Promise<Blueprint[]> {
  try {
    const cwd = process.cwd();
    const paths = [
      join(cwd, "artifacts", "c1_bloom_bank.json"),
      join(cwd, ".next", "standalone", "artifacts", "c1_bloom_bank.json"),
      join(cwd, "standalone", "artifacts", "c1_bloom_bank.json"),
      join(cwd, "..", "artifacts", "c1_bloom_bank.json"),
      join(cwd, "..", "standalone", "artifacts", "c1_bloom_bank.json"),
    ];
    let rows: unknown;
    try {
      rows = (await import("../../artifacts/c1_bloom_bank.json")).default as unknown;
    } catch {
      let contents = "";
      for (const path of [...new Set(paths)]) {
        try {
          contents = await readFile(path, "utf8");
          break;
        } catch { /* Try the next packaged standalone location. */ }
      }
      if (!contents) return mockBlueprints;
      rows = JSON.parse(contents) as unknown;
    }
    if (!Array.isArray(rows)) return mockBlueprints;
    const mapped = rows.flatMap((raw, index) => {
      if (!raw || typeof raw !== "object") return [];
      const row = raw as Record<string, unknown>;
      const all = Array.isArray(row.corePrimitives) ? row.corePrimitives.map(toPrimitive) : [];
      const rawExtensions = Array.isArray(row.modularExtensions) ? row.modularExtensions.map(toPrimitive) : [];
      const primitives = [...all, ...rawExtensions];
      const primitiveCount = Number(row.primitiveCount);
      if (primitiveCount < 3 || primitiveCount > 7 || primitives.length !== primitiveCount) return [];
      const core = all.slice(0, 3);
      const modularExtensions = [...all.slice(3), ...toArray(row.modularExtensions).map(toPrimitive)];
      const concept = appConcept(core, modularExtensions);
      const title = sanitizeProductText(concept.title);
      const thesis = sanitizeProductText(concept.thesis);
      const domainTags = Array.isArray(row.domainTags) ? row.domainTags.map((tag) => sanitizeProductText(String(tag))) : ["Engineering systems"];
      return [{
        id: String(row.id ?? `c1-bank-${index + 1}`),
        title,
        thesis,
        corePrimitives: core,
        modularExtensions: modularExtensions.slice(0, 4),
        primitiveCount,
        viabilityScore: Number.isFinite(Number(row.viabilityScore)) ? Number(row.viabilityScore) : 0,
        blindSpotScore: Number.isFinite(Number(row.blindSpotScore)) ? Number(row.blindSpotScore) : 0,
        domainTags,
        productDomain: "developer-tools",
        scope: primitiveCount <= 5 ? "48-HOUR MVP" : "MULTI-WEEK BUILD",
        get sampleFiles() { return starterFiles(title, thesis, core, modularExtensions); },
      } satisfies Blueprint];
    });
    if (!mapped.length) return mockBlueprints;
    bankSource = "released-models";
    return mapped;
  } catch { return mockBlueprints; }
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function loadBlueprintBank() {
  if (!bankPromise) {
    bankPromise = readBank().then((bank) => {
      if (bank === mockBlueprints) bankPromise = undefined;
      return bank;
    });
  }
  return bankPromise;
}

export async function getScorerBankStatus() {
  const bank = await loadBlueprintBank();
  return { scorerSource: bank === mockBlueprints ? "curated-fixtures" as const : bankSource, scorerBlueprintCount: bank.length };
}

export async function rankBlueprints(primitiveCount: number, beta: number) {
  const bank = await loadBlueprintBank();
  const safeCount = Number.isFinite(primitiveCount) ? Math.max(3, Math.min(7, Math.round(primitiveCount))) : 5;
  const safeBeta = Number.isFinite(beta) ? Math.max(0, Math.min(1, beta)) : 0.5;
  return bank.filter((blueprint) => blueprint.primitiveCount === safeCount)
    .map((blueprint) => ({ blueprint, score: (1 - safeBeta) * blueprint.viabilityScore + safeBeta * blueprint.blindSpotScore }))
    .sort((a, b) => b.score - a.score)
    .map(({ blueprint }) => blueprint);
}
