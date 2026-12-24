"use client";

import { useState } from "react";
import { MdClose, MdContentCopy } from "react-icons/md";
import type { ComputeMode, HealthStatus, WeeklyQuota } from "@/lib/types";
import { emptyVault, loadVault, providerPresets, saveVault, type VaultSettings } from "@/lib/byokVault";
import { useToast } from "@/components/ToastProvider";
import CodeModeSelector from "@/components/CodeModeSelector";

type Props = { health: HealthStatus; mode: ComputeMode; quota: WeeklyQuota | null; onMode: (mode: ComputeMode) => void; onClose: () => void };

export default function ComputeDrawer({ health, mode, quota, onMode, onClose }: Props) {
  const { notify } = useToast();
  const [vault, setVault] = useState<VaultSettings>(() => loadVault());

  function updateVault(field: keyof VaultSettings, value: string) {
    setVault((current) => ({ ...current, [field]: value }));
  }

  function selectProvider(provider: string) {
    const preset = providerPresets.find((item) => item.id === provider);
    setVault((current) => ({ ...current, provider, baseUrl: preset?.baseUrl ?? current.baseUrl }));
  }

  function saveLocalVault() {
    saveVault(vault);
    notify("BYOK SETTINGS SAVED · KEY STAYS IN THIS BROWSER");
  }

  function clearLocalVault() {
    setVault(emptyVault);
    localStorage.removeItem("mirus.byok.v1");
    notify("BYOK LOCAL VAULT CLEARED");
  }

  async function copySetupCommand() {
    try {
      await navigator.clipboard.writeText("ollama pull qwen2.5-coder:3b");
      notify("OLLAMA SETUP COMMAND COPIED");
    } catch {
      notify("CLIPBOARD UNAVAILABLE · RUN THE COMMAND SHOWN IN THIS DRAWER");
    }
  }

  return <div className="drawer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="compute-title">
      <div className="drawer-heading"><div><h2 className="drawer-title" id="compute-title">Compute & API</h2><p className="drawer-subtitle">Choose where project code is generated. Every mode returns editable project files.</p></div><button className="icon-button" onClick={onClose} aria-label="Close compute and API settings"><MdClose size={18} /></button></div>

      <section className="drawer-section">
        <div className="drawer-section-title">Active code mode</div>
        <CodeModeSelector mode={mode} health={health} quota={quota} onMode={onMode} />
        <p className="drawer-note">{mode === "host-pool-7" ? `One project per rolling week · ${quota?.remaining === 0 ? "used" : "available"}.` : mode === "byok" ? "Your key is sent only with your request and is never stored by Mirus." : mode === "dell-9b" ? "Generates on your own Windows hardware." : "Runs locally through Ollama."}</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Idea scoring</div>
        <div className="sandbox-state"><span className="status-dot" />{health.liveScorerConfigured ? "C1 BLOOM SCORER · ON DEMAND" : health.scorerSource === "released-models" ? `RELEASED C1 BLOOM BANK · ${health.scorerBlueprintCount.toLocaleString()} BLUEPRINTS` : `CURATED LOCAL BLUEPRINTS · ${health.scorerBlueprintCount}`}</div>
        <p className="drawer-note">The released scorer runs on demand for idea and Custom Spark requests. The pre-scored bank keeps discovery working when it is not configured.</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Server generation</div>
        <div className="sandbox-state"><span className="status-dot" />{`HOST POOL · ${health.hostProviderCount} OF 7 PROVIDERS`}</div>
        <p className="drawer-note">Host Pool keys stay on the server. One successful project per rolling seven days; failed attempts do not count.</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">BYOK local vault</div>
        <label className="rail-label" htmlFor="byok-provider">Provider</label>
        <select id="byok-provider" className="spark-input" value={vault.provider} onChange={(event) => selectProvider(event.target.value)}>
          {providerPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
        </select>
        <label className="rail-label" htmlFor="byok-base-url" style={{ marginTop: 9 }}>Base URL</label>
        <input id="byok-base-url" className="spark-input" value={vault.baseUrl} onChange={(event) => updateVault("baseUrl", event.target.value)} placeholder="https://api.example.com/v1" autoComplete="off" />
        <label className="rail-label" htmlFor="byok-model" style={{ marginTop: 9 }}>Model name</label>
        <input id="byok-model" className="spark-input" value={vault.model} onChange={(event) => updateVault("model", event.target.value)} placeholder="model-name" autoComplete="off" />
        <label className="rail-label" htmlFor="byok-key" style={{ marginTop: 9 }}>API key</label>
        <input id="byok-key" className="spark-input" type="password" value={vault.apiKey} onChange={(event) => updateVault("apiKey", event.target.value)} placeholder="Stored in browser localStorage" autoComplete="off" />
        <div className="spark-row" style={{ marginTop: 9 }}><button className="outline-button" onClick={saveLocalVault}>Save API settings</button><button className="text-button" onClick={clearLocalVault}>Clear vault</button></div>
        <button className="outline-button" style={{ marginTop: 9 }} onClick={() => onMode("byok")}>Use BYOK for this generation</button>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Azure sandbox</div>
        <div className="sandbox-state"><span className="status-dot" />{health.azureSandboxConfigured ? "AZURE SANDBOX · READY" : "SANDBOX · LOCAL PREVIEW"}</div>
        <p className="drawer-note">{health.azureSandboxConfigured ? "Isolated sessions run on the Azure VM with OpenCode (max 10 concurrent)." : "The sandbox runs as a local preview. Azure sessions are optional."}</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Local code model</div>
        <div className="sandbox-state"><span className="status-dot" />{health.ollamaCodeAvailable ? `LOCAL MODEL READY · ${health.ollamaCodeModel}` : `LOCAL MODEL · ${health.ollamaCodeModel}`}</div>
        <p className="drawer-note">Mirus uses your local model to create project files when it is available, and keeps editable starter files otherwise.</p>
        <div className="prompt-block" style={{ marginTop: 10 }}>ollama pull qwen2.5-coder:3b</div>
        <button className="outline-button" style={{ marginTop: 9 }} onClick={() => void copySetupCommand()}><MdContentCopy size={14} /> Copy setup command</button>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Optional local chat</div>
        <div className="sandbox-state"><span className="status-dot" />{health.ollamaAvailable ? `LOCAL CHAT READY · ${health.ollamaChatModel}` : `LOCAL CHAT · ${health.ollamaChatModel}`}</div>
        <p className="drawer-note">Configure <code>OLLAMA_BASE_URL</code>, <code>OLLAMA_CHAT_MODEL</code>, or <code>OLLAMA_CODE_MODEL</code> in <code>.env.local</code> to point at another local model.</p>
      </section>

      <p className="drawer-note">Server keys and settings never reach the browser.</p>
    </aside>
  </div>;
}
