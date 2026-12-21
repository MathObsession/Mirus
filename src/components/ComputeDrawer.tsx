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
      <div className="drawer-heading"><div><h2 className="drawer-title" id="compute-title">Compute & API</h2><p className="drawer-subtitle">Choose where project code is generated. Missing services keep the local starter workflow available.</p></div><button className="icon-button" onClick={onClose} aria-label="Close compute and API settings"><MdClose size={18} /></button></div>

      <section className="drawer-section">
        <div className="drawer-section-title">Active code mode</div>
        <CodeModeSelector mode={mode} health={health} quota={quota} onMode={onMode} />
        <p className="drawer-note">{mode === "host-pool-7" ? `${health.hostProviderCount}/7 server providers configured · ${quota?.remaining === 0 ? "weekly generation used" : "weekly generation available"}.` : mode === "byok" ? "Your key is sent only with a BYOK request and is never stored by Mirus." : mode === "dell-9b" ? "Mode 1 appears only while the Windows gateway reports safe low usage." : "The Mac model runs locally through Ollama."}</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Idea scoring</div>
        <div className="sandbox-state"><span className="status-dot" />{health.liveScorerConfigured ? "RELEASED C1 BLOOM MODEL · ON-DEMAND · SCALE TO ZERO" : health.scorerSource === "released-models" ? `RELEASED C1 BLOOM BANK · ${health.scorerBlueprintCount.toLocaleString()} BLUEPRINTS` : `CURATED LOCAL BLUEPRINTS · ${health.scorerBlueprintCount}`}</div>
        <p className="drawer-note">The released scorer only runs after an idea or Custom Spark request. Azure is configured to scale to zero while idle, with one replica maximum; no LLM runs there. The pre-scored bank remains the local fallback.</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Server generation</div>
        <div className="sandbox-state"><span className="status-dot" />{health.hostProviderCount ? `HOST POOL READY · ${health.hostProviderCount}/7 PROVIDERS` : "HOST POOL OFFLINE · NO PROVIDERS"}</div>
        <p className="drawer-note">Host Pool keys remain server-side. A successful Host Pool project generation uses one rolling seven-day quota; failed provider attempts do not consume it. AgentRouter is routed through its Render proxy.</p>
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
        <div className="drawer-section-title">InstaBox sandbox</div>
        <div className="sandbox-state"><span className="status-dot" />{health.instaboxConfigured ? "INSTABOX API KEY READY" : "DEMO SANDBOX · SIMULATED"}</div>
        <p className="drawer-note">{health.instaboxConfigured ? "One InstaBox machine hosts isolated per-judge workspaces under the server sandbox service." : "Set the server sandbox credential to enable the isolated cloud sandbox. Local preview remains available without it."}</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Local code model</div>
        <div className="sandbox-state"><span className="status-dot" />{health.ollamaCodeAvailable ? `OLLAMA READY · ${health.ollamaCodeModel}` : `OLLAMA NOT READY · ${health.ollamaCodeModel}`}</div>
        <p className="drawer-note">When Ollama is running, Mirus asks its local model to create project files. Without it, idea generation, chat fallbacks, exports, and editable starter files remain available.</p>
        <div className="prompt-block" style={{ marginTop: 10 }}>ollama pull qwen2.5-coder:3b</div>
        <button className="outline-button" style={{ marginTop: 9 }} onClick={() => void copySetupCommand()}><MdContentCopy size={14} /> Copy setup command</button>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Optional local chat</div>
        <div className="sandbox-state"><span className="status-dot" />{health.ollamaAvailable ? `OLLAMA READY · ${health.ollamaChatModel}` : `OLLAMA OFFLINE · ${health.ollamaChatModel}`}</div>
        <p className="drawer-note">Set <code>OLLAMA_BASE_URL</code>, <code>OLLAMA_CHAT_MODEL</code>, or <code>OLLAMA_CODE_MODEL</code> in <code>.env.local</code> to use a different local Ollama instance or model. These settings are read only by the local server process.</p>
      </section>

      <p className="drawer-note">Remote inference is enabled when <code>C1_BLOOM_SERVER_URL</code> is configured on the server. Private Mode 1 remains hidden until its health gate passes.</p>
    </aside>
  </div>;
}
