"use client";

import { useEffect, useState } from "react";
import { MdClose, MdFolderOpen, MdPlayArrow, MdRefresh } from "react-icons/md";
import type { ProjectFile } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

type Props = { files: ProjectFile[]; onClose: () => void; onExport: () => void; onSync: () => void };
type SandboxState = "STANDBY" | "WAKING" | "RUNNING" | "COOLDOWN";

export default function SandboxDrawer({ files, onClose, onExport, onSync }: Props) {
  const [state, setState] = useState<SandboxState>("STANDBY");
  const [sessionId, setSessionId] = useState("");
  const [log, setLog] = useState<string[]>(["AZURE SANDBOX", "Checks run on the Azure VM with OpenCode when configured; otherwise a local preview uses the file list."]);
  const [busy, setBusy] = useState(false);
  const { notify } = useToast();

  useEffect(() => {
    const key = "mirus.sandbox.session.v1";
    let id = "";
    try { id = localStorage.getItem(key) ?? ""; } catch { /* browser privacy mode can disable storage */ }
    if (!/^[a-zA-Z0-9_-]{4,32}$/.test(id)) {
      const suffix = typeof crypto.randomUUID === "function" ? crypto.randomUUID().replaceAll("-", "").slice(0, 20) : Math.random().toString(36).slice(2, 22);
      id = `judge_${suffix}`;
      try { localStorage.setItem(key, id); } catch { /* in-memory session remains isolated for this tab */ }
    }
    const frame = window.requestAnimationFrame(() => setSessionId(id));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  async function run(action: "start" | "build" | "test") {
    if (busy) return;
    setBusy(true);
    setState(action === "start" ? "WAKING" : "RUNNING");
    notify(action === "start" ? "SANDBOX STATUS · WAKING" : `SANDBOX STATUS · ${action.toUpperCase()}`);
    try {
      const response = await fetch("/api/sandbox", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, files, sessionId }) });
      const data = await response.json() as { state?: SandboxState; message?: string; logs?: string[]; demo?: boolean; files?: ProjectFile[]; ok?: boolean };
      if (!response.ok) throw new Error(data.message ?? `Sandbox returned ${response.status}`);
      setState(data.state ?? "RUNNING");
      setLog((current) => [...current.slice(-7), ...(data.logs ?? [data.message ?? "Sandbox action completed."]) ]);
      if (data.demo) notify("DEMO SANDBOX · SIMULATED PREVIEW READY");
      else if (data.ok === false) notify(`${action.toUpperCase()} CHECK FAILED · SEE SANDBOX LOG`);
      else notify(`SANDBOX STATUS · ${data.state ?? "RUNNING"}`);
    } catch (error) {
      setState("COOLDOWN");
      setLog((current) => [...current.slice(-7), error instanceof Error ? error.message : "Sandbox unavailable. Export or sync locally."]);
      notify("SANDBOX UNAVAILABLE · LOCAL EXPORTS READY");
    } finally { setBusy(false); }
  }

  return <div className="drawer-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <aside className="drawer" role="dialog" aria-modal="true" aria-labelledby="sandbox-title">
      <div className="drawer-heading"><div><h2 className="drawer-title" id="sandbox-title">Azure Sandbox</h2><p className="drawer-subtitle">Project checks run in isolated sessions on the Azure VM.</p></div><button className="icon-button" onClick={onClose} aria-label="Close sandbox"><MdClose size={18} /></button></div>
      <section className="drawer-section"><div className="drawer-section-title">Session state</div><div className="sandbox-state"><span className="status-dot" />{state}{state === "STANDBY" && " · READY"}</div><p className="drawer-note">AZURE SANDBOX. {files.length} project files are available. When configured, actions execute in an isolated session on the Azure VM; otherwise this is a local preview.</p></section>
      <section className="drawer-section"><div className="drawer-section-title">Preview checks</div><div className="title-actions" style={{ flexWrap: "wrap" }}><button className="primary-button" onClick={() => void run("start")} disabled={busy || !sessionId}><MdPlayArrow size={15} />{busy ? "Loading…" : "Preview project"}</button><button className="outline-button" onClick={() => void run("build")} disabled={busy || !sessionId}><MdRefresh size={14} /> Check file tree</button><button className="outline-button" onClick={() => void run("test")} disabled={busy || !sessionId}>Review starter files</button></div><p className="drawer-note">Checks run the selected action in the session workspace on the Azure VM (OpenCode, up to 10 concurrent sessions). Use Export .ZIP or Sync to Local Folder to run the app on your Mac.</p></section>
      <section className="drawer-section"><div className="drawer-section-title">Sandbox log</div><div className="prompt-block" role="log" aria-live="polite">{log.map((line, index) => <div key={`${index}-${line}`}>{line}</div>)}</div></section>
      <div className="drawer-footer"><button className="outline-button" onClick={onSync}><MdFolderOpen size={14} /> Sync to Local Folder</button><button className="primary-button" onClick={onExport}>Export .ZIP</button></div>
    </aside>
  </div>;
}
