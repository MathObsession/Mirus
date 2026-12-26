"use client";

import { useEffect, useState } from "react";
import { MdClose } from "react-icons/md";
import type { ComputeMode, HealthStatus, WeeklyQuota } from "@/lib/types";
import { emptyVault, loadVault, providerPresets, saveVault, type VaultSettings } from "@/lib/byokVault";
import { useToast } from "@/components/ToastProvider";
import CodeModeSelector from "@/components/CodeModeSelector";

type Props = {
  health: HealthStatus;
  mode: ComputeMode;
  quota: WeeklyQuota | null;
  primitiveCount: number;
  beta: number;
  onPrimitiveCount: (value: number) => void;
  onBeta: (value: number) => void;
  onMode: (mode: ComputeMode) => void;
  onClose: () => void;
};

type UsageStatus = {
  tokensUsedToday: number;
  tokenLimit: number;
  bonusActive: boolean;
  sandboxSecondsToday: number;
  sandboxLimitSeconds: number;
  suspended: boolean;
};

export default function ComputeDrawer({ health, mode, quota, primitiveCount, beta, onPrimitiveCount, onBeta, onMode, onClose }: Props) {
  const { notify } = useToast();
  const [vault, setVault] = useState<VaultSettings>(() => loadVault());
  const [usage, setUsage] = useState<UsageStatus | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/sandbox/usage", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<UsageStatus> : null)
      .then((data) => { if (active && data) setUsage(data); })
      .catch(() => { /* Usage is advisory in Settings. */ });
    return () => { active = false; };
  }, []);

  function updateVault(field: keyof VaultSettings, value: string) {
    setVault((current) => ({ ...current, [field]: value }));
  }

  function selectProvider(provider: string) {
    const preset = providerPresets.find((item) => item.id === provider);
    setVault((current) => ({ ...current, provider, baseUrl: preset?.baseUrl ?? current.baseUrl, model: preset?.model ?? current.model }));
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

  const sandboxHours = usage ? Math.floor(usage.sandboxSecondsToday / 3600) : 0;
  const sandboxMinutes = usage ? Math.floor((usage.sandboxSecondsToday % 3600) / 60) : 0;

  return <div className="drawer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="drawer-heading"><div><h2 className="drawer-title" id="settings-title">Settings</h2><p className="drawer-subtitle">Cloud Host Pool or your own API key. Everything runs in the Azure sandbox.</p></div><button className="icon-button" onClick={onClose} aria-label="Close settings"><MdClose size={18} /></button></div>

      <section className="drawer-section">
        <div className="drawer-section-title">Search space</div>
        <label htmlFor="settings-complexity" className="rail-label">Technical Primitives · {primitiveCount}</label>
        <div className="range-row"><span className="range-bound">3</span><input id="settings-complexity" type="range" min="3" max="7" step="1" value={primitiveCount} onChange={(event) => onPrimitiveCount(Number(event.target.value))} aria-label="Technical Primitive count" /><span className="range-bound">7</span></div>

        <label htmlFor="settings-blind-spot" className="rail-label rail-label-spaced">Blind-Spot weight · {Math.round(beta * 100)}%</label>
        <div className="range-row"><span className="range-bound">PROVEN</span><input id="settings-blind-spot" type="range" min="0" max="1" step="0.01" value={beta} onChange={(event) => onBeta(Number(event.target.value))} aria-label="Blind-Spot Score weighting" /><span className="range-bound">CONTRARIAN</span></div>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Active code mode</div>
        <CodeModeSelector mode={mode} health={health} quota={quota} onMode={onMode} />
        <p className="drawer-note">{mode === "byok" ? "Your key is sent only with your request and is never stored by Mirus." : `Host Pool · one project per rolling week · ${quota?.remaining === 0 ? "used" : "available"}.`}</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Idea scoring</div>
        <div className="sandbox-state"><span className="status-dot" />{health.liveScorerConfigured ? "C1 BLOOM SCORER · ON DEMAND" : health.scorerSource === "released-models" ? `RELEASED C1 BLOOM BANK · ${health.scorerBlueprintCount.toLocaleString()} BLUEPRINTS` : `CURATED LOCAL BLUEPRINTS · ${health.scorerBlueprintCount}`}</div>
        <p className="drawer-note">The released scorer runs on demand for idea requests. The pre-scored bank keeps discovery working when it is not configured.</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Server generation</div>
        <div className="sandbox-state"><span className="status-dot" />{`HOST POOL · ${health.hostProviderCount} OF 7 PROVIDERS`}</div>
        <p className="drawer-note">Host Pool keys stay on the server. One successful project per rolling seven days; failed attempts do not count.</p>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Your API key (BYOK)</div>
        <p className="drawer-note">When saved, the sandbox Agent uses this key with the provider default model below (editable). OpenCode Zen free models need no key. Leave the key empty to use Mirus Auto.</p>
        <label className="rail-label" htmlFor="byok-provider">Provider</label>
        <select id="byok-provider" className="spark-input" value={vault.provider} onChange={(event) => selectProvider(event.target.value)}>
          {providerPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
        </select>
        <label className="rail-label" htmlFor="byok-base-url" style={{ marginTop: 9 }}>Base URL</label>
        <input id="byok-base-url" className="spark-input" value={vault.baseUrl} onChange={(event) => updateVault("baseUrl", event.target.value)} placeholder="https://api.example.com/v1" autoComplete="off" />
        <label className="rail-label" htmlFor="byok-model" style={{ marginTop: 9 }}>Model name (provider default)</label>
        <input id="byok-model" className="spark-input" value={vault.model} onChange={(event) => updateVault("model", event.target.value)} placeholder="model-name" autoComplete="off" />
        <label className="rail-label" htmlFor="byok-key" style={{ marginTop: 9 }}>API key</label>
        <input id="byok-key" className="spark-input" type="password" value={vault.apiKey} onChange={(event) => updateVault("apiKey", event.target.value)} placeholder="Stored in browser localStorage" autoComplete="off" />
        <div className="spark-row" style={{ marginTop: 9 }}><button className="outline-button" onClick={saveLocalVault}>Save API settings</button><button className="text-button" onClick={clearLocalVault}>Clear vault</button></div>
        <button className="outline-button" style={{ marginTop: 9 }} onClick={() => onMode("byok")}>Use BYOK for this generation</button>
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Sandbox usage today (UTC)</div>
        {usage ? <>
          <div className="sandbox-state"><span className="status-dot" />{`TOKENS · ${usage.tokensUsedToday.toLocaleString()} / ${usage.tokenLimit.toLocaleString()}`}{usage.bonusActive ? " · MIDNIGHT BONUS ACTIVE" : ""}</div>
          <div className="sandbox-state" style={{ marginTop: 6 }}><span className="status-dot" />{`SANDBOX TIME · ${sandboxHours}h ${sandboxMinutes}m / 5h 0m`}</div>
          {usage.suspended && <p className="drawer-note">This account is suspended after a prohibited terminal action.</p>}
        </> : <p className="drawer-note">Usage loads when Settings opens. Limits: 200K tokens/day (doubled in the last hour before UTC midnight) and 5h of sandbox time/day.</p>}
      </section>

      <section className="drawer-section">
        <div className="drawer-section-title">Azure sandbox</div>
        <div className="sandbox-state"><span className="status-dot" />{health.azureSandboxConfigured ? "AZURE SANDBOX · READY" : "SANDBOX · LOCAL PREVIEW"}</div>
        <p className="drawer-note">{health.azureSandboxConfigured ? "Isolated bubblewrap sessions on the Azure VM run OpenCode (Agent tab) with a Preview tab for web and Python GUI apps." : "The sandbox runs as a local preview. Azure sessions are optional."}</p>
      </section>

      <p className="drawer-note">Cloud or BYOK only — the Local Mac mode was removed. Server keys never reach the browser.</p>
    </aside>
  </div>;
}
