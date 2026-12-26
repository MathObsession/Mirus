export type Primitive = {
  name: string;
  domain: string;
  role: string;
  description: string;
};

export type ProductDomain = "healthcare" | "mathematics" | "developer-tools" | "cybersecurity" | "finance" | "logistics";

export type ProjectFile = {
  path: string;
  content: string;
  language?: string;
};

export type ResearchReport = {
  id: string;
  topic: string;
  generatedAt: string;
  source: "released-model-bank" | "released-model-live" | "azure-coherence" | "alien-space" | "curated-fixtures" | "local-model";
  overview: string;
  overviewSource: string;
  sections: Array<{ title: string; body: string; bullets?: string[] }>;
};

export type Blueprint = {
  id: string;
  title: string;
  thesis: string;
  corePrimitives: Primitive[];
  modularExtensions: Primitive[];
  primitiveCount: number;
  viabilityScore: number;
  blindSpotScore: number;
  domainTags: string[];
  productDomain?: ProductDomain;
  scope: "48-HOUR MVP" | "MULTI-WEEK BUILD";
  sampleFiles: ProjectFile[];
  stackAffinity?: number;
  stackLanguages?: string[];
};

export type ComputeMode = "local-mac" | "host-pool-7" | "byok" | "dell-9b";
export type WeeklyQuota = { remaining: 0 | 1; resetsAt: string | null };

export type ChatMessage = {
  id: string;
  role: "assistant" | "user";
  content: string;
  source?: "ollama" | "gateway" | "byok" | "host-pool" | "demo";
  model?: string;
  edit?: { path: string; content: string; summary: string };
};

export type HealthStatus = {
  scorerSource: "released-models" | "curated-fixtures";
  scorerBlueprintCount: number;
  liveScorerConfigured: boolean;
  ollamaAvailable: boolean;
  ollamaChatModel: string;
  ollamaCodeModel: string;
  ollamaCodeAvailable: boolean;
  hostProviderCount: number;
  azureSandboxConfigured: boolean;
  draftModelAvailable: boolean;
  remoteAvailable: boolean;
  remoteLowUsage: boolean;
};

export type ApiError = { error: string; message?: string };
