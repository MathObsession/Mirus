"use client";

import type { ComputeMode, HealthStatus, WeeklyQuota } from "@/lib/types";

export default function CodeModeSelector({ mode, health, quota, onMode }: { mode: ComputeMode; health: HealthStatus; quota: WeeklyQuota | null; onMode: (mode: ComputeMode) => void }) {
  const quotaLabel = quota?.remaining === 0 ? "0/1 · WEEKLY QUOTA USED" : quota ? "1/1 LEFT THIS WEEK" : "CHECKING WEEKLY QUOTA";
  const options: Array<{ id: ComputeMode; name: string; meta: string }> = [
    ...(health.remoteLowUsage ? [{ id: "dell-9b" as const, name: "LOCAL PRIVATE · DELL 9B", meta: "SLOW · PRIVATE · LOWER CAPABILITY · LOWER RELIABILITY" }] : health.ollamaCodeAvailable ? [{ id: "local-mac" as const, name: "LOCAL MAC · PRIVATE", meta: "OLLAMA · LOCAL MODEL" }] : []),
    { id: "host-pool-7", name: "MIRUS HOST POOL", meta: health.hostProviderCount ? `FAST · LIMITED · ${quotaLabel}` : "NO PROVIDERS · EDITABLE STARTER FALLBACK" },
    { id: "byok", name: "BRING YOUR OWN KEY", meta: "UNLIMITED · YOUR KEY · LOCAL VAULT" },
  ];
  return <div className="mode-list" role="group" aria-label="Code generation mode">{options.map((option) => <button type="button" className={`mode-option${mode === option.id ? " selected" : ""}`} key={option.id} onClick={() => onMode(option.id)} aria-pressed={mode === option.id}><span className="mode-radio" aria-hidden="true" /><span><span className="mode-name">{option.name}</span><span className="mode-meta">{option.meta}</span></span></button>)}</div>;
}
