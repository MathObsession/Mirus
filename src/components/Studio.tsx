"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { localProfileKey, readProfile } from "@/lib/localProfile";
import HeaderBar from "@/components/HeaderBar";
import ControlRail from "@/components/ControlRail";
import BlueprintCanvas from "@/components/BlueprintCanvas";
import BlueprintChat from "@/components/BlueprintChat";
import ComputeDrawer from "@/components/ComputeDrawer";
import SandboxDrawer from "@/components/SandboxDrawer";
import { mockBlueprints } from "@/data/mockBlueprints";
import { exportBlueprintZip } from "@/lib/exportZip";
import { syncProjectFiles } from "@/lib/localSync";
import type { Blueprint, ChatMessage, ComputeMode, HealthStatus, ProjectFile, ResearchReport, WeeklyQuota } from "@/lib/types";
import { byokHeaders, loadVault } from "@/lib/byokVault";
import { useToast } from "@/components/ToastProvider";
import { buildEngineeringPrompt } from "@/lib/promptTemplate";
import { MdChat, MdDescription, MdTune } from "react-icons/md";

const offlineHealth: HealthStatus = {
  scorerSource: "curated-fixtures",
  scorerBlueprintCount: mockBlueprints.length,
  liveScorerConfigured: false,
  ollamaAvailable: false,
  ollamaChatModel: "qwen2.5-coder:3b",
  ollamaCodeModel: "qwen2.5-coder:3b",
  ollamaCodeAvailable: false,
  hostProviderCount: 0,
  azureSandboxConfigured: false,
  remoteAvailable: false,
  remoteLowUsage: false,
};

export default function Studio() {
  const [primitiveCount, setPrimitiveCount] = useState(5);
  const [beta, setBeta] = useState(0.62);
  const [customSpark, setCustomSpark] = useState("");
  const [sparkOverlay, setSparkOverlay] = useState<Blueprint | null>(null);
  const [pairedSparkText, setPairedSparkText] = useState("");
  const [report, setReport] = useState<ResearchReport | null>(null);
  const [draftedPrompt, setDraftedPrompt] = useState<string | null>(null);
  const [draftingPrompt, setDraftingPrompt] = useState(false);
  const [recentIdeaIds, setRecentIdeaIds] = useState<string[]>([]);
  const [generatingIdea, setGeneratingIdea] = useState(false);
  const [mobilePane, setMobilePane] = useState<"controls" | "report" | "chat">("report");
  const [health, setHealth] = useState<HealthStatus>(offlineHealth);
  const [bankResult, setBankResult] = useState<{ key: string; blueprints: Blueprint[] } | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [pendingEdit, setPendingEdit] = useState<ChatMessage["edit"]>();
  const [generated, setGenerated] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [computeOpen, setComputeOpen] = useState(false);
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [computeMode, setComputeMode] = useState<ComputeMode>("host-pool-7");
  const [quota, setQuota] = useState<WeeklyQuota | null>(null);
  const { notify } = useToast();
  const router = useRouter();

  const bankKey = `${primitiveCount}:${beta}`;
  const candidates = useMemo(() => bankResult?.key === bankKey ? bankResult.blueprints : mockBlueprints.filter((blueprint) => blueprint.primitiveCount === primitiveCount), [bankResult, bankKey, primitiveCount]);
  const rankedCandidates = useMemo(() => [...candidates].sort((a, b) => {
    const scoreA = (1 - beta) * a.viabilityScore + beta * a.blindSpotScore;
    const scoreB = (1 - beta) * b.viabilityScore + beta * b.blindSpotScore;
    return scoreB - scoreA;
  }), [candidates, beta]);
  const baseBlueprint = rankedCandidates.find((blueprint) => blueprint.id === selectedId) ?? rankedCandidates[0] ?? mockBlueprints[0];
  const blueprint = sparkOverlay ?? baseBlueprint;
  const sparkPaired = Boolean(sparkOverlay) && pairedSparkText === customSpark.trim();
  const promptText = draftedPrompt ?? buildEngineeringPrompt(blueprint, sparkPaired ? customSpark : "");
  const contextFiles = files.length ? files : blueprint.sampleFiles;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/bank?k=${primitiveCount}&beta=${beta}&limit=60`, { signal: controller.signal, cache: "no-store" })
        .then((response) => response.ok ? response.json() as Promise<{ blueprints?: Blueprint[] }> : null)
        .then((data) => { if (!controller.signal.aborted && data?.blueprints?.length) setBankResult({ key: bankKey, blueprints: data.blueprints }); })
        .catch(() => { /* Use domain-specific local blueprints when the pre-scored bank is unavailable. */ });
    }, 100);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [primitiveCount, beta, bankKey]);

  const refreshStatus = useCallback(async () => {
    try {
      const [response, quotaResponse] = await Promise.all([fetch("/api/health", { cache: "no-store" }), fetch("/api/quota", { cache: "no-store" })]);
      if (!response.ok) throw new Error("Local status unavailable");
      const nextHealth = await response.json() as HealthStatus;
      setHealth(nextHealth);
      if (quotaResponse.ok) setQuota(await quotaResponse.json() as WeeklyQuota);
    } catch {
      setHealth(offlineHealth);
    }
  }, []);

  useEffect(() => {
    if ((computeMode === "dell-9b" && !health.remoteLowUsage) || (computeMode === "local-mac" && !health.ollamaCodeAvailable)) {
      const frame = window.requestAnimationFrame(() => { setComputeMode("host-pool-7"); notify("SWITCHED TO HOST POOL"); });
      return () => window.cancelAnimationFrame(frame);
    }
  }, [computeMode, health.remoteLowUsage, health.ollamaCodeAvailable, notify]);

  function chooseMode(mode: ComputeMode) {
    setComputeMode(mode);
    if (mode === "byok" && !loadVault().apiKey) setComputeOpen(true);
    notify(`CODE MODE SELECTED · ${mode.toUpperCase()}`);
  }

  useEffect(() => {
    let savedTheme: string | null = null;
    try { savedTheme = localStorage.getItem("mirus.theme"); } catch { /* Theme preference is optional. */ }
    const nextTheme = savedTheme === "light" || savedTheme === "dark" ? savedTheme : "dark";
    const frame = window.requestAnimationFrame(() => setTheme(nextTheme));
    document.documentElement.dataset.theme = nextTheme;
    const initialStatus = window.setTimeout(() => { void refreshStatus(); }, 0);
    const interval = window.setInterval(() => { if (!document.hidden) void refreshStatus(); }, 30_000);
    const onVisible = () => { if (!document.hidden) void refreshStatus(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(initialStatus);
      window.clearInterval(interval);
      window.cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refreshStatus]);

  useEffect(() => {
    let active = true;
    void localProfileKey().then((key) => {
      if (active && !readProfile(key)?.done) router.replace("/onboarding");
    });
    return () => { active = false; };
  }, [router]);

  function resetProject() {
    setFiles([]);
    setGenerated(false);
    setPendingEdit(undefined);
    setDraftedPrompt(null);
    setPairedSparkText("");
  }

  function chooseBlueprint(id: string) {
    setSelectedId(id);
    setSparkOverlay(null);
    setReport(null);
    resetProject();
    notify("APP BLUEPRINT LOADED · PROJECT CONTEXT UPDATED");
  }

  async function pairSpark() {
    const spark = customSpark.trim();
    if (!spark) return;
    try {
      const response = await fetch("/api/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ blueprint, customSpark: spark, primitiveCount, beta }),
      });
      const data = await response.json() as { blueprint?: Blueprint; prompt?: string; error?: string; message?: string };
      if (!response.ok || !data.blueprint) throw new Error(data.message ?? data.error ?? "Spark matching did not return an app blueprint.");
      resetProject();
      setSparkOverlay(data.blueprint);
      setDraftedPrompt(data.prompt ?? null);
      setPairedSparkText(spark);
      setReport(null);
      notify(`CUSTOM SPARK MATCHED · ${data.blueprint.title.toUpperCase()}`);
    } catch (error) {
      notify(error instanceof Error ? error.message.toUpperCase() : "CUSTOM SPARK MATCH FAILED");
    }
  }

  async function generateAppIdea(override?: { topic: string; seedTokenIds: number[] }) {
    const topic = (override?.topic ?? customSpark).trim();
    if (!topic || generatingIdea) return;
    setGeneratingIdea(true);
    try {
      const response = await fetch("/api/ideate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ topic, primitiveCount, beta, avoidIds: recentIdeaIds, ...(override?.seedTokenIds?.length ? { seedTokenIds: override.seedTokenIds } : {}) }),
        cache: "no-store",
      });
      const data = await response.json() as { blueprint?: Blueprint; report?: ResearchReport; error?: string; message?: string; seedId?: string };
      if (!response.ok || !data.blueprint || !data.report) throw new Error(data.message ?? data.error ?? `App idea generation returned ${response.status}`);
      resetProject();
      setSparkOverlay(data.blueprint);
      setSelectedId(data.blueprint.id);
      setReport(data.report);
      setPairedSparkText(topic);
      const recentIds = [data.blueprint!.id, ...(data.seedId ? [data.seedId] : [])];
      setRecentIdeaIds((current) => [...current.filter((id) => !recentIds.includes(id)), ...recentIds].slice(-200));
      setMobilePane("report");
      notify(`APP IDEA READY · ${data.blueprint.title.toUpperCase()}`);
      void refreshStatus();
    } catch (error) {
      notify(error instanceof Error ? error.message.toUpperCase() : "APP IDEA GENERATION FAILED");
    } finally {
      setGeneratingIdea(false);
    }
  }

  async function combinePinnedConcepts(pins: { id: number; label: string }[]) {
    if (!pins.length || generatingIdea) return;
    const topic = pins.map((pin) => pin.label).join(" + ").slice(0, 280);
    setCustomSpark(topic);
    await generateAppIdea({ topic, seedTokenIds: pins.map((pin) => pin.id) });
  }

  async function generateProject() {
    if (generating) return;
    setGenerating(true);
    try {
      const response = await fetch("/api/generate-code", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-compute-mode": computeMode, ...(computeMode === "byok" ? byokHeaders() : {}) },
        body: JSON.stringify({ mode: computeMode, blueprint, files: contextFiles, customSpark: sparkPaired ? customSpark : "" }),
      });
      const data = await response.json() as { files?: ProjectFile[]; demo?: boolean; error?: string; message?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? `Project generation returned ${response.status}`);
      setFiles(data.files?.length ? data.files : contextFiles);
      setGenerated(true);
      setPendingEdit(undefined);
      notify(data.demo ? "STARTER PROJECT READY" : "PROJECT GENERATED · FILE TREE READY");
      void refreshStatus();
    } catch (error) {
      notify(error instanceof Error ? error.message.toUpperCase() : "PROJECT GENERATION FAILED");
    } finally {
      setGenerating(false);
    }
  }

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(promptText); notify("BUILD BRIEF COPIED TO CLIPBOARD"); }
    catch { notify("CLIPBOARD BLOCKED · SELECT THE PROMPT IN INSPECTOR"); }
  }

  async function draftPrompt() {
    if (draftingPrompt) return;
    setDraftingPrompt(true);
    try {
      const response = await fetch("/api/draft-prompt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ blueprint, customSpark: sparkPaired ? customSpark : "" }) });
      const value = await response.json() as { prompt?: string; source?: string };
      if (!response.ok || !value.prompt) throw new Error("Could not prepare the build brief");
      setDraftedPrompt(value.prompt);
      notify(value.source === "gateway" ? "C1 BLOOM BUILD BRIEF READY" : "LOCAL BUILD BRIEF READY");
    } catch { setDraftedPrompt(buildEngineeringPrompt(blueprint, sparkPaired ? customSpark : "")); notify("LOCAL BUILD BRIEF READY"); }
    finally { setDraftingPrompt(false); }
  }

  async function exportZip() {
    try {
      const blob = await exportBlueprintZip(blueprint, contextFiles);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${blueprint.id}-${blueprint.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}.zip`;
      link.click();
      URL.revokeObjectURL(url);
      notify("STARTER PROJECT EXPORTED · .ZIP");
    } catch { notify("ZIP EXPORT FAILED · TRY AGAIN"); }
  }

  async function syncLocal() {
    try {
      const result = await syncProjectFiles(contextFiles);
      if (result === "synced") notify("PROJECT SYNCED TO LOCAL FOLDER");
      else { notify("FOLDER SYNC UNSUPPORTED · DOWNLOADING .ZIP"); await exportZip(); }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") notify("LOCAL FOLDER SYNC CANCELLED");
      else notify("LOCAL FOLDER SYNC FAILED · EXPORT .ZIP INSTEAD");
    }
  }

  function applyEdit(edit: NonNullable<ChatMessage["edit"]>) {
    setFiles((current) => {
      const source = current.length ? current : contextFiles;
      const found = source.some((file) => file.path === edit.path);
      return found ? source.map((file) => file.path === edit.path ? { ...file, content: edit.content } : file) : [...source, { path: edit.path, content: edit.content, language: edit.path.endsWith(".sql") ? "sql" : "typescript" }];
    });
    setGenerated(true);
    setPendingEdit(undefined);
    notify(`EDIT APPLIED · ${edit.path}`);
  }

  function toggleTheme() {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    try { localStorage.setItem("mirus.theme", nextTheme); notify(`${nextTheme.toUpperCase()} MODE ENABLED`); }
    catch { notify(`${nextTheme.toUpperCase()} MODE ENABLED · PREFERENCE NOT SAVED`); }
  }

  return <div className="studio">
    <HeaderBar health={health} theme={theme} onThemeToggle={toggleTheme} onOpenCompute={() => setComputeOpen(true)} />
    <main className="main-grid" data-mobile-pane={mobilePane}>
      <ControlRail mode={computeMode} health={health} quota={quota} primitiveCount={primitiveCount} beta={beta} customSpark={customSpark} onMode={chooseMode} onPrimitiveCount={(value) => { setPrimitiveCount(value); setSparkOverlay(null); setReport(null); resetProject(); }} onBeta={(value) => { setBeta(value); setReport(null); }} onSpark={(value) => { setCustomSpark(value); setReport(null); setDraftedPrompt(null); }} onPairSpark={() => void pairSpark()} onOpenCompute={() => setComputeOpen(true)} />
      <BlueprintCanvas blueprint={blueprint} blueprints={rankedCandidates} beta={beta} files={contextFiles} pendingEdit={pendingEdit} isGenerating={generating} generated={generated} report={report} projectFocus={customSpark} promptText={promptText} isDraftingPrompt={draftingPrompt} isGeneratingReport={generatingIdea} onGenerateReport={() => void generateAppIdea()} onSelectBlueprint={chooseBlueprint} onCombinePins={combinePinnedConcepts} onGenerate={() => void generateProject()} onCopyPrompt={() => void copyPrompt()} onDraftPrompt={() => void draftPrompt()} onExport={() => void exportZip()} onSync={() => void syncLocal()} onOpenSandbox={() => setSandboxOpen(true)} onApplyEdit={() => { if (pendingEdit) applyEdit(pendingEdit); }} />
      <BlueprintChat blueprint={blueprint} files={contextFiles} computeMode={computeMode} ollamaAvailable={health.ollamaAvailable} ollamaChatModel={health.ollamaChatModel} onEdit={setPendingEdit} />
    </main>
    <nav className="mobile-bar" aria-label="Studio panels">
      <button aria-current={mobilePane === "controls" ? "page" : undefined} onClick={() => setMobilePane("controls")}><MdTune size={16} /> Controls</button>
      <button aria-current={mobilePane === "report" ? "page" : undefined} onClick={() => setMobilePane("report")}><MdDescription size={16} /> App idea</button>
      <button aria-current={mobilePane === "chat" ? "page" : undefined} onClick={() => setMobilePane("chat")}><MdChat size={16} /> Chat</button>
    </nav>
    {computeOpen && <ComputeDrawer health={health} mode={computeMode} quota={quota} onMode={chooseMode} onClose={() => setComputeOpen(false)} />}
    {sandboxOpen && <SandboxDrawer files={contextFiles} onClose={() => setSandboxOpen(false)} onExport={() => void exportZip()} onSync={() => void syncLocal()} />}
  </div>;
}
