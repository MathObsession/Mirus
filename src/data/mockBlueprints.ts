import type { Blueprint, Primitive, ProductDomain } from "@/lib/types";

const primitiveCatalog: Primitive[] = [
  { name: "Conflict-free replicated data types", domain: "Distributed systems", role: "State merge", description: "Merge concurrent edits without requiring a central coordinator." },
  { name: "Capability-based access control", domain: "Security", role: "Permission boundary", description: "Grant narrow, revocable authority through possession of explicit capabilities." },
  { name: "Merkle inclusion proofs", domain: "Cryptography", role: "Tamper evidence", description: "Prove a record belongs to a committed log without exposing every record." },
  { name: "Delay-tolerant networking", domain: "Networking", role: "Offline delivery", description: "Carry messages across intermittent links using store-and-forward routing." },
  { name: "Differential privacy", domain: "Privacy engineering", role: "Safe aggregation", description: "Bound what an aggregate can reveal about any one participant." },
  { name: "Honeytoken credentials", domain: "Threat detection", role: "Abuse signal", description: "Detect misuse by placing traceable decoy credentials in sensitive flows." },
  { name: "WebAuthn passkeys", domain: "Identity", role: "Device identity", description: "Bind sign-in to a device-held key with phishing-resistant challenges." },
  { name: "Append-only event sourcing", domain: "Data architecture", role: "Audit history", description: "Record state changes as an ordered history that can be replayed." },
  { name: "Local-first storage", domain: "Databases", role: "Offline writes", description: "Keep user data writable on-device and synchronize when a link returns." },
  { name: "Bloom filters", domain: "Probabilistic data", role: "Compact lookup", description: "Test likely membership with a small memory footprint and tunable false positives." },
  { name: "Secure enclaves", domain: "Trusted computing", role: "Isolated execution", description: "Run a narrow computation inside hardware-backed memory isolation." },
  { name: "Content-addressed storage", domain: "Storage systems", role: "Artifact identity", description: "Identify immutable data by its content hash rather than its location." },
  { name: "Graph cut optimization", domain: "Operations research", role: "Boundary selection", description: "Choose low-cost separation points in a connected dependency graph." },
  { name: "Temporal logic monitoring", domain: "Formal methods", role: "Invariant checks", description: "Check whether event sequences satisfy rules over time." },
  { name: "Verifiable credentials", domain: "Identity", role: "Portable claims", description: "Present issuer-signed claims that can be verified without contacting the issuer." },
  { name: "Federated search", domain: "Information retrieval", role: "Cross-source lookup", description: "Query separate sources while keeping their records in place." },
  { name: "Rate-distortion coding", domain: "Signal processing", role: "Loss-aware compression", description: "Trade representation size against a defined measure of useful fidelity." },
  { name: "Queueing theory", domain: "Performance engineering", role: "Capacity planning", description: "Estimate waiting time and saturation from arrival and service rates." },
  { name: "Shamir secret sharing", domain: "Cryptography", role: "Threshold recovery", description: "Split a secret into shares where only a chosen threshold can reconstruct it." },
  { name: "Monotonic counters", domain: "Trusted computing", role: "Replay defense", description: "Reject stale operations using a value that can only move forward." },
  { name: "Sketch-based cardinality", domain: "Streaming systems", role: "Scale estimate", description: "Estimate distinct values from a compact streaming summary." },
  { name: "Proof-carrying code", domain: "Program analysis", role: "Execution guard", description: "Pair a program with machine-checkable evidence that it meets a policy." },
  { name: "Geospatial quadtrees", domain: "Geospatial systems", role: "Spatial index", description: "Partition coordinates hierarchically for fast regional queries." },
  { name: "Threshold signatures", domain: "Cryptography", role: "Joint approval", description: "Require several key holders to jointly authorize one verifiable signature." },
  { name: "Differential testing", domain: "Software testing", role: "Behavior comparison", description: "Compare independent implementations to find mismatched behavior." },
  { name: "Causal graphs", domain: "Data science", role: "Dependency reasoning", description: "Represent directional dependencies to distinguish causes from correlation." },
  { name: "Content security policies", domain: "Web security", role: "Browser boundary", description: "Restrict which executable resources a browser is allowed to load." },
  { name: "Erasure coding", domain: "Storage systems", role: "Fault recovery", description: "Reconstruct data from a subset of redundant fragments." },
  { name: "Symbolic algebra", domain: "Mathematics", role: "Exact expression engine", description: "Manipulate equations and expressions while preserving their mathematical meaning." },
  { name: "Constraint solving", domain: "Mathematics", role: "Valid solution search", description: "Find values that satisfy a defined set of equations, rules, and bounds." },
  { name: "Spaced repetition", domain: "Learning systems", role: "Practice scheduling", description: "Schedule a learner's next review based on recall and past mistakes." },
  { name: "Property-based testing", domain: "Software testing", role: "Invariant checking", description: "Generate many inputs and check that a defined property always holds." },
  { name: "Dimensional analysis", domain: "Mathematics", role: "Unit validation", description: "Check whether units in a formula combine into a valid result." },
  { name: "Proof checking", domain: "Formal methods", role: "Reasoning validation", description: "Verify each step of a proof against explicit rules and assumptions." },
  { name: "Medication schedule rules", domain: "Healthcare software", role: "Schedule validation", description: "Check reminders and medication schedules against clinician-entered instructions." },
  { name: "Formula parsing", domain: "Developer tools", role: "Expression input", description: "Turn typed formulas into a structured expression that can be checked and evaluated." },
];

type Seed = { title: string; thesis: string; ids: number[]; scores: [number, number]; scope?: Blueprint["scope"]; productDomain?: ProductDomain };

const seeds: Seed[] = [
  { title: "Signed incident trails for offline field robotics", thesis: "Let a robot team record actions while disconnected, then reconcile a verifiable chain when the network returns.", ids: [0, 2, 3, 6, 7], scores: [91, 84] },
  { title: "Privacy-preserving abuse signals for shared devices", thesis: "Spot credential misuse across a fleet without building a central history of every person.", ids: [1, 4, 5, 19], scores: [86, 78] },
  { title: "Passkey recovery through trusted community shares", thesis: "Recover access after device loss through a threshold of trusted contacts, without a master recovery server.", ids: [6, 18, 23], scores: [82, 71] },
  { title: "Personal health journal", thesis: "A private app for keeping appointment notes, daily symptoms, and health routines together in one timeline. It works offline and keeps a clear edit history; it organizes notes without making diagnoses.", ids: [0, 7, 8, 2], scores: [88, 81], productDomain: "healthcare" },
  { title: "Tamper-evident sensor inventory for cold chains", thesis: "Track temperature custody across low-connectivity shipments with compact proofs and reconstructable logs.", ids: [2, 3, 11, 27, 19], scores: [90, 87], productDomain: "logistics" },
  { title: "Private breach canaries for small organizations", thesis: "A security dashboard that plants decoy credentials, detects when one is used, and shares only bounded incident signals.", ids: [4, 5, 10, 20], scores: [79, 90], productDomain: "cybersecurity" },
  { title: "Dependency safety checker", thesis: "A developer app that shows what a project dependency can access, flags permission changes after an update, and gives maintainers a clear review step before merging.", ids: [1, 13, 21], scores: [87, 74], productDomain: "developer-tools" },
  { title: "Portable maintenance credentials for public infrastructure", thesis: "Verify a technician's narrow work authorization offline and revoke it through monotonic updates.", ids: [6, 14, 19, 3], scores: [85, 82] },
  { title: "Fault-tolerant evidence bundles for disaster response", thesis: "Replicate only the evidence needed to reconstruct a response record after multiple devices fail.", ids: [2, 3, 11, 27, 18, 7], scores: [88, 92] },
  { title: "Local redaction checks for shared research datasets", thesis: "Test whether a released dataset leaks rare records while keeping source data on its owner's machine.", ids: [4, 8, 13], scores: [80, 77] },
  { title: "Cross-agency search without centralizing case files", thesis: "Search multiple agencies in place and return proof-backed references rather than copied records.", ids: [2, 15, 14, 1], scores: [83, 85] },
  { title: "Edge alarms with bounded false positives", thesis: "Estimate rare event frequency at the edge, then send only privacy-bounded alarms upstream.", ids: [4, 20, 9, 17, 16], scores: [84, 80] },
  { title: "Reproducible firmware attestations for repair shops", thesis: "Compare independent firmware checks and bind the result to a signed maintenance record.", ids: [6, 24, 7], scores: [89, 73] },
  { title: "Verifiable volunteer dispatch under weak connectivity", thesis: "Route tasks over delay-tolerant links and verify that only authorized volunteers can claim them.", ids: [3, 14, 1, 22], scores: [86, 89] },
  { title: "Joint approval for emergency key rotation", thesis: "Rotate a compromised service key with a threshold of maintainers and a replay-proof audit record.", ids: [23, 19, 7], scores: [92, 70] },
  { title: "Compact regional risk maps from private reports", thesis: "Aggregate neighborhood reports with privacy bounds and query them through a spatial index.", ids: [4, 22, 20, 15], scores: [81, 83] },
  { title: "Offline identity checks for community lending", thesis: "A lending app for community groups that verifies a member's portable credentials and reconciles loan records when devices reconnect.", ids: [8, 14, 3], scores: [83, 76], productDomain: "finance" },
  { title: "Project access dashboard", thesis: "A team dashboard that shows which project tools and extensions can read or change, keeps a history of permission updates, and makes access reviews easy to finish.", ids: [1, 7, 13, 25, 26], scores: [79, 88], productDomain: "developer-tools" },
  { title: "Repairable audit storage for remote stations", thesis: "Keep signed audit records available after disk loss using content identity and erasure-coded fragments.", ids: [2, 11, 27, 7], scores: [87, 86] },
  { title: "Queue-aware task routing for volunteer networks", thesis: "Balance incoming requests against local capacity while preserving offline task ownership.", ids: [3, 17, 0, 22], scores: [85, 79] },
  { title: "Medication and refill organizer", thesis: "A patient-facing app for keeping a medication list, refill dates, and clinician-provided instructions in one place. It sends reminders and flags missing details for the user to confirm.", ids: [9, 15, 4], scores: [77, 85], productDomain: "healthcare" },
  { title: "Safe command review tool", thesis: "A developer tool that explains what a project command will change, checks it against a short safety policy, and keeps an approval record before the command runs.", ids: [21, 13, 2, 6, 1, 19], scores: [91, 88], productDomain: "developer-tools" },
  { title: "Bandwidth-aware evidence sync for field teams", thesis: "Compress evidence according to operational value and resume synchronization over intermittent links.", ids: [16, 3, 11, 0, 17], scores: [84, 82] },
  { title: "Credential misuse discovery without identity graphs", thesis: "Detect reuse of decoy credentials using private aggregation and low-cost streaming estimates.", ids: [5, 4, 20, 10], scores: [86, 91] },
  { title: "Portable consent receipts for shared labs", thesis: "Let a participant verify what data use they agreed to across systems without a shared identity database.", ids: [14, 2, 8], scores: [78, 77] },
  { title: "Causal incident review for distributed services", thesis: "Reconstruct likely failure paths from signed events while keeping service records with each team.", ids: [25, 7, 2, 15, 13, 17], scores: [82, 89] },
  { title: "Geo-fenced device recovery with threshold custody", thesis: "Recover a lost device only when a location proof and multiple trusted custodians agree.", ids: [22, 23, 18, 6], scores: [88, 90] },
  { title: "AI feature testbench", thesis: "A developer workspace for saving example inputs and expected results, rerunning them after an AI feature changes, and quickly spotting broken behavior before release.", ids: [24, 7, 21], scores: [89, 84], productDomain: "developer-tools" },
  { title: "Private queue health across mutual-aid groups", thesis: "Share capacity estimates between groups without revealing individual request histories.", ids: [17, 4, 20, 3, 0], scores: [80, 86] },
  { title: "Website and API test dashboard", thesis: "A developer workspace for saving API requests and expected results, rerunning them after a code change, and seeing which parts of a website no longer behave as expected.", ids: [24, 13, 7, 21], scores: [88, 85], productDomain: "developer-tools" },
  { title: "Build error debugger", thesis: "A local developer tool that compares a successful build with a failed one, highlights changed dependencies and settings, and helps a team reproduce the issue.", ids: [11, 24, 7, 1, 13, 16, 17], scores: [89, 90], productDomain: "developer-tools" },
  { title: "Appointment prep and visit notes", thesis: "A patient app for saving questions before an appointment, writing visit notes afterward, and keeping important dates together in a private timeline.", ids: [8, 0, 7], scores: [88, 82], productDomain: "healthcare" },
  { title: "Medication reminder and refill tracker", thesis: "A simple app that turns clinician-provided instructions into reminders, tracks refill dates, and lets a person keep an up-to-date medication list. It does not make treatment decisions.", ids: [34, 1, 7, 8], scores: [86, 79], productDomain: "healthcare" },
  { title: "Personal appointment planner", thesis: "A patient-facing app for organizing appointments, reminders, and follow-up tasks, with privacy controls for shared household devices.", ids: [17, 22, 4, 8, 7], scores: [84, 86], productDomain: "healthcare" },
  { title: "Personal health records timeline", thesis: "A private place to organize visit summaries, test-result files, and care notes into a timeline that is easy to search and share with a chosen provider.", ids: [2, 3, 11, 7, 1, 8], scores: [89, 88], productDomain: "healthcare" },
  { title: "Family health organizer", thesis: "A shared family app for keeping appointments, routine reminders, and care tasks together. Each person can update the list from their own device, even when temporarily offline.", ids: [9, 17, 4, 8, 7, 0, 3], scores: [83, 88], productDomain: "healthcare" },
  { title: "Step-by-step math tutor", thesis: "A math learning app that checks a student's work one step at a time, points out where a solution changed incorrectly, and suggests a short practice set for that skill.", ids: [28, 30, 31], scores: [85, 78], productDomain: "mathematics" },
  { title: "Math homework workspace", thesis: "A shared notebook where students can work through homework together, compare solution steps, and see how their answers changed over time.", ids: [28, 0, 33, 7], scores: [86, 82], productDomain: "mathematics" },
  { title: "Geometry homework helper", thesis: "A student app for practicing geometry problems, drawing a construction, and checking whether the chosen measurements satisfy the problem's rules.", ids: [29, 31, 0, 33, 30], scores: [84, 85], productDomain: "mathematics" },
  { title: "Formula calculator", thesis: "A browser calculator for students that parses a formula, checks units, and explains an invalid operation before displaying a result.", ids: [32, 35, 31, 25, 17, 29], scores: [87, 80], productDomain: "mathematics" },
  { title: "Math study notebook", thesis: "A personal math notebook that saves practice attempts, checks each submitted step against clear rules, and lets students pick up where they left off.", ids: [33, 21, 0, 7, 30, 31, 29], scores: [88, 87], productDomain: "mathematics" },
  { title: "Personalized math practice planner", thesis: "A study planner that turns missed math questions into short review sessions and tracks which skills a student has practiced recently.", ids: [28, 30, 31, 25], scores: [81, 83], productDomain: "mathematics" },
  { title: "Fraction calculator", thesis: "A simple math website that reduces fractions exactly, shows each step, and handles negative values and zero-denominator errors clearly.", ids: [28, 35, 31], scores: [82, 76], productDomain: "mathematics" },
  { title: "Daily wellness routine tracker", thesis: "A personal app for tracking clinician-approved routines and follow-up tasks, with gentle reminders and a private history the user can review.", ids: [34, 7, 1], scores: [87, 81], productDomain: "healthcare" },
  { title: "Appointment and follow-up tracker", thesis: "A personal health organizer that keeps appointment dates, referral details, and next steps in one simple list with reminders and a clear activity history.", ids: [7, 17, 14, 1], scores: [86, 84], productDomain: "healthcare" },
  { title: "Appointment finder and waitlist", thesis: "A patient app that stores preferred appointment times, tracks waitlist offers, and helps users keep scheduling details together without displaying private notes on shared screens.", ids: [17, 29, 4, 8, 7], scores: [85, 88], productDomain: "healthcare" },
  { title: "Family caregiving planner", thesis: "A shared planner for family caregivers to coordinate visits, reminders, and household care tasks across several calendars and devices.", ids: [22, 29, 3, 0, 7, 14], scores: [88, 86], productDomain: "healthcare" },
  { title: "Healthy habits planner", thesis: "A personal wellness app that helps people schedule routines they have chosen with a professional, keep lightweight progress notes, and review changes over time.", ids: [29, 12, 17, 4, 7, 1, 14], scores: [84, 90], productDomain: "healthcare" },
  { title: "Algebra step checker", thesis: "A homework helper that compares adjacent algebra steps, explains which rule may have been applied incorrectly, and links the mistake to a short practice set.", ids: [28, 33, 31], scores: [88, 80], productDomain: "mathematics" },
  { title: "Math practice challenge app", thesis: "A practice app that gives students varied math questions, checks exact answers, and saves examples they want to review later.", ids: [29, 28, 31, 7], scores: [85, 86], productDomain: "mathematics" },
  { title: "Statistics homework helper", thesis: "A student tool that organizes a dataset, explains common statistical test requirements in plain language, and saves a reproducible homework analysis.", ids: [25, 29, 7, 31, 15], scores: [84, 82], productDomain: "mathematics" },
  { title: "Science formula calculator", thesis: "A calculator for science classes that parses formulas, checks units through each operation, and points out where a formula needs correction.", ids: [35, 32, 29, 31, 28, 17], scores: [87, 84], productDomain: "mathematics" },
  { title: "Collaborative math study space", thesis: "A group study app where students share problem attempts, check solution steps, and keep an editable history of how the group reached an answer.", ids: [33, 0, 7, 29, 31, 30, 14], scores: [89, 88], productDomain: "mathematics" },
  { title: "Algebra homework checker", thesis: "A student website that checks each algebra line, flags the first step that does not follow, and saves missed rules for later practice.", ids: [28, 33, 31, 30, 7], scores: [90, 86], productDomain: "mathematics" },
  { title: "Math exam prep planner", thesis: "A study planner that builds short practice sessions from missed questions, tracks completed topics, and helps students see what to review before an exam.", ids: [28, 30, 31, 25, 7], scores: [89, 88], productDomain: "mathematics" },
  { title: "Formula and unit checker", thesis: "A simple web tool for entering a science formula, checking unit consistency, and seeing a clear explanation when the units do not match.", ids: [32, 35, 29, 31, 13], scores: [88, 84], productDomain: "mathematics" },
  { title: "Health follow-up planner", thesis: "A personal organizer for recording the next steps a clinician gave after a visit, setting reminders, and checking off tasks without offering medical recommendations.", ids: [34, 7, 13, 17, 1], scores: [86, 82], productDomain: "healthcare" },
];

function starterFiles(seed: Seed) {
  const title = JSON.stringify(seed.title);
  const description = JSON.stringify(seed.thesis);
  const domain = seed.productDomain ?? "software";
  const appPage = `"use client";

import { useState } from "react";

const title = ${title};
const summary = ${description};

export default function Home() {
  const [value, setValue] = useState("");
  const [result, setResult] = useState("Enter a sample item to begin.");
  function checkSample() {
    const sample = value.trim();
    setResult(sample ? \`Ready for review: \${sample}\` : "Enter a sample item first.");
  }

  return <main style={{ maxWidth: 880, margin: "48px auto", padding: 24, fontFamily: "sans-serif" }}>
    <header><p>${domain.toUpperCase()} · LOCAL MVP</p><h1>{title}</h1><p>{summary}</p></header>
    <section aria-label="First workflow" style={{ borderTop: "1px solid #56717e", marginTop: 32, paddingTop: 24 }}>
      <h2>Start with one workflow</h2><p>Use sample data to exercise the Core Engine before connecting real accounts or records.</p>
      <label htmlFor="workspace-input">Describe an item to review</label>
      <textarea id="workspace-input" rows={4} value={value} onChange={(event) => setValue(event.target.value)} style={{ display: "block", width: "100%", margin: "12px 0" }} placeholder="Enter synthetic sample data" />
      <button type="button" onClick={checkSample}>Check sample</button><p role="status" aria-live="polite">{result}</p>
    </section>
  </main>;
}
`;
  const engine = domain === "mathematics"
    ? `export function greatestCommonDivisor(a: bigint, b: bigint): bigint {
  let left = a < 0n ? -a : a;
  let right = b < 0n ? -b : b;
  while (right !== 0n) [left, right] = [right, left % right];
  return left;
}

export function simplifyFraction(numerator: bigint, denominator: bigint) {
  if (denominator === 0n) throw new Error("Denominator cannot be zero");
  const divisor = greatestCommonDivisor(numerator, denominator);
  const sign = denominator < 0n ? -1n : 1n;
  return { numerator: (numerator / divisor) * sign, denominator: (denominator / divisor) * sign };
}
`
    : domain === "healthcare"
      ? `export type ChecklistItem = { id: string; label: string; completed: boolean; reviewedBy?: string };

export function completeChecklistItem(items: ChecklistItem[], id: string, reviewer: string) {
  if (!reviewer.trim()) throw new Error("A staff review label is required");
  let found = false;
  const next = items.map((item) => {
    if (item.id !== id) return item;
    found = true;
    return { ...item, completed: true, reviewedBy: reviewer.trim() };
  });
  if (!found) throw new Error("Checklist item was not found");
  return next;
}
`
      : domain === "developer-tools"
        ? `export type ApiCase = { id: string; input: string; expected: string };

export function compareCaseResult(testCase: ApiCase, actual: string) {
  const expected = testCase.expected.trim();
  const received = actual.trim();
  return { caseId: testCase.id, passed: expected === received, expected, received };
}
`
        : `export type WorkItem = { id: string; label: string; status: "open" | "done" };

export function updateWorkItem(items: WorkItem[], id: string, status: WorkItem["status"]) {
  if (!items.some((item) => item.id === id)) throw new Error("Work item was not found");
  return items.map((item) => item.id === id ? { ...item, status } : item);
}
`;
  return [
    { path: "package.json", language: "json", content: JSON.stringify({ name: seed.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), private: true, scripts: { dev: "next dev --webpack", build: "next build --webpack", start: "next start" }, dependencies: { next: "16.5.3", react: "19.3.1", "react-dom": "19.3.1" }, devDependencies: { "@types/node": "^22.0.0", "@types/react": "^19.0.0", "@types/react-dom": "^19.0.0", typescript: "^6.0.0" } }, null, 2) },
    { path: "tsconfig.json", language: "json", content: JSON.stringify({ compilerOptions: { target: "ES2017", lib: ["dom", "dom.iterable", "esnext"], allowJs: true, skipLibCheck: true, strict: true, noEmit: true, esModuleInterop: true, module: "esnext", moduleResolution: "bundler", resolveJsonModule: true, isolatedModules: true, jsx: "react-jsx", incremental: true, plugins: [{ name: "next" }], paths: { "@/*": ["./src/*"] } }, include: ["next-env.d.ts", ".next/types/**/*.ts", ".next/dev/types/**/*.ts", "**/*.ts", "**/*.tsx"], exclude: ["node_modules"] }, null, 2) },
    { path: "next.config.ts", language: "typescript", content: "import type { NextConfig } from \"next\";\n\nconst nextConfig: NextConfig = {};\nexport default nextConfig;\n" },
    { path: "src/app/layout.tsx", language: "tsx", content: `import type { Metadata } from "next";\nimport "./globals.css";\n\nexport const metadata: Metadata = { title: ${title}, description: ${description} };\n\nexport default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {\n  return <html lang="en"><body>{children}</body></html>;\n}\n` },
    { path: "src/app/globals.css", language: "css", content: ":root { color-scheme: dark; background: #101316; color: #e8f0ef; font-family: Arial, sans-serif; }\n* { box-sizing: border-box; }\nbody { margin: 0; min-height: 100vh; }\nbutton, textarea { font: inherit; }\nbutton { border: 1px solid #56717e; background: #a8c5cf; color: #101316; padding: 10px 14px; cursor: pointer; }\ntextarea { background: #26343d; border: 1px solid #56717e; color: #e8f0ef; padding: 12px; }\n" },
    { path: "README.md", language: "markdown", content: `# ${seed.title}\n\n${seed.thesis}\n\n## Core Engine\n${seed.ids.slice(0, 3).map((i) => `- ${primitiveCatalog[i].name}: ${primitiveCatalog[i].description}`).join("\n")}\n\n## Safety and scope\nUse synthetic data for the first demo. Keep optional modules out of the main workflow until user feedback supports them.\n\n## Local run\n\n\`\`\`sh\nnpm install\nnpm run dev\n\`\`\`\n` },
    { path: "src/app/page.tsx", language: "tsx", content: appPage },
    { path: "src/core/engine.ts", language: "typescript", content: engine },
    { path: "ARCHITECTURE.md", language: "markdown", content: `# Architecture\n\n\`\`\`mermaid\nflowchart LR\n  A[User input] --> B[${seed.ids.slice(0, 2).map((i) => primitiveCatalog[i].role).join(" + ")}]\n  B --> C[${seed.title.replace(/[\[\]"<>]/g, "")}]\n  C --> D[Reviewable result]\n\`\`\`\n\nThe first release keeps the Core Engine in one testable flow. Modular Extensions remain optional.\n` },
  ];
}

export const mockBlueprints: Blueprint[] = seeds.map((seed, index) => {
  const picked = seed.ids.map((id) => primitiveCatalog[id]);
  const coreCount = Math.min(3, Math.max(2, picked.length - 1));
  const corePrimitives = picked.slice(0, coreCount).map((primitive, order) => ({
    ...primitive,
    role: ["Primary mechanism", "Trust boundary", "Data path"][order] ?? primitive.role,
  }));
  const modularExtensions = picked.slice(coreCount).map((primitive) => ({ ...primitive, role: "Optional extension" }));
  const id = `c1-${String(index + 1).padStart(4, "0")}`;
  return {
    id,
    title: seed.title,
    thesis: seed.thesis,
    corePrimitives,
    modularExtensions,
    primitiveCount: picked.length,
    viabilityScore: seed.scores[0],
    blindSpotScore: seed.scores[1],
    domainTags: [...new Set(picked.map((primitive) => primitive.domain))],
    productDomain: seed.productDomain,
    scope: seed.scope ?? (index % 7 === 6 ? "MULTI-WEEK BUILD" : "48-HOUR MVP"),
    sampleFiles: starterFiles(seed),
  };
});

export function getBlueprint(id: string) {
  return mockBlueprints.find((item) => item.id === id) ?? mockBlueprints[0];
}
