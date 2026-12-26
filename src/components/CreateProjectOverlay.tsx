"use client";

import { useEffect, useRef, useState } from "react";
import type { Terminal as XTerm } from "@xterm/xterm";
import type { FitAddon as FitAddonType } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { MdClose, MdPlayArrow } from "react-icons/md";
import type { ProjectFile } from "@/lib/types";
import { sandboxByokPayload } from "@/lib/byokVault";

type Props = {
  files: ProjectFile[];
  sketchName: string;
  promptText: string;
  generatingCode: boolean;
  onClose: () => void;
  onGenerateCode: () => void;
};

type UsageInfo = {
  tokensUsedToday?: number;
  tokenLimit?: number;
  sandboxSecondsToday?: number;
  sandboxLimitSeconds?: number;
};

function formatUsage(usage?: UsageInfo) {
  if (!usage || typeof usage.tokensUsedToday !== "number") return null;
  const hours = Math.floor((usage.sandboxSecondsToday ?? 0) / 3600);
  const minutes = Math.floor(((usage.sandboxSecondsToday ?? 0) % 3600) / 60);
  return `[usage] Tokens today ${usage.tokensUsedToday.toLocaleString()} / ${(usage.tokenLimit ?? 200000).toLocaleString()} · Sandbox time today ${hours}h ${minutes}m / 5h`;
}

function TerminalPane({ sessionId }: { sessionId: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState("Connecting…");

  useEffect(() => {
    if (!hostRef.current || !sessionId) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let terminal: XTerm | null = null;
    let fitAddon: FitAddonType | null = null;
    let resizeObserver: ResizeObserver | null = null;
    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      if (disposed || !hostRef.current) return;
      terminal = new Terminal({ cursorBlink: true, fontSize: 12, fontFamily: "var(--font-mono), monospace", theme: { background: "#0b0b0d", foreground: "#e8e8e8", cursor: "#ffffff" } });
      fitAddon = new FitAddon();
      terminal.loadAddon(fitAddon);
      terminal.open(hostRef.current);
      fitAddon.fit();
      setStatus("Requesting agent…");
      const byok = sandboxByokPayload();
      const tokenResponse = await fetch("/api/sandbox/terminal-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...(byok ?? {}) }),
      });
      const tokenData = await tokenResponse.json().catch(() => ({})) as { url?: string; message?: string };
      if (disposed) return;
      if (!tokenResponse.ok || !tokenData.url) {
        setStatus(tokenData.message ?? "Agent unavailable.");
        terminal.writeln("\r\nAgent unavailable. Run OpenCode build instead.");
        return;
      }
      socket = new WebSocket(tokenData.url);
      socket.binaryType = "arraybuffer";
      socket.onopen = () => {
        setStatus("Connected — live OpenCode agent in your sandbox.");
        fitAddon?.fit();
        if (socket && terminal) socket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }));
      };
      socket.onmessage = (event) => {
        if (typeof event.data === "string") terminal?.write(event.data);
        else if (event.data instanceof ArrayBuffer) terminal?.write(new Uint8Array(event.data));
      };
      socket.onerror = () => setStatus("Agent connection error.");
      socket.onclose = (event) => {
        if (event.code === 4403) {
          setStatus("Session terminated by the Mirus guard. This account is suspended.");
          try { localStorage.setItem("mirus.suspended.v1", "1"); } catch { /* storage optional */ }
          void fetch("/api/sandbox/report-abuse", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId }),
            keepalive: true,
          }).catch(() => undefined);
        } else {
          setStatus("Agent disconnected.");
        }
      };
      terminal.onData((data) => { if (socket?.readyState === WebSocket.OPEN) socket.send(data); });
      resizeObserver = new ResizeObserver(() => {
        fitAddon?.fit();
        if (socket?.readyState === WebSocket.OPEN && terminal) socket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }));
      });
      if (hostRef.current) resizeObserver.observe(hostRef.current);
    })();
    return () => { disposed = true; resizeObserver?.disconnect(); socket?.close(); terminal?.dispose(); };
  }, [sessionId]);

  return (
    <div className="create-terminal">
      <div ref={hostRef} className="create-terminal-host" aria-label="OpenCode agent" />
      <p className="rail-help" style={{ margin: "6px 0 0" }}>{status}</p>
    </div>
  );
}

export default function CreateProjectOverlay({ files, sketchName, promptText, generatingCode, onClose, onGenerateCode }: Props) {
  const [draftFiles, setDraftFiles] = useState<ProjectFile[]>(files);
  const [prevFiles, setPrevFiles] = useState(files);
  const [sessionId, setSessionId] = useState("");
  const [logs, setLogs] = useState<string[]>(["Agent ready. Your project prompt is sent to OpenCode automatically."]);
  const [busy, setBusy] = useState<"build" | "test" | "preview" | "commit" | "zip" | "chat" | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [repo, setRepo] = useState("");
  const [result, setResult] = useState("");
  const [chatDraft, setChatDraft] = useState("");
  const [activeTab, setActiveTab] = useState<"agent" | "preview">("agent");
  const autoRanRef = useRef(false);

  if (prevFiles !== files) {
    setPrevFiles(files);
    setDraftFiles(files);
  }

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

  useEffect(() => {
    if (!sessionId) return;
    let disposed = false;
    const ping = (phase: "open" | "close") => {
      void fetch("/api/sandbox/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, phase }),
        keepalive: phase === "close",
      }).catch(() => undefined);
    };
    ping("open");
    const timer = window.setInterval(() => { if (!disposed && !document.hidden) ping("open"); }, 30_000);
    return () => { disposed = true; window.clearInterval(timer); ping("close"); };
  }, [sessionId]);

  function appendLogs(lines: string[]) {
    setLogs((current) => [...current, ...lines].slice(-80));
  }

  function validateDraft(): string | null {
    if (draftFiles.length > 100) return "Too many files (max 100).";
    let total = 0;
    for (const file of draftFiles) {
      if (file.content.length > 100_000) return `File too large: ${file.path}`;
      total += file.content.length;
    }
    if (total > 900_000) return "Project is too large to send to the sandbox (max 900KB of text).";
    return null;
  }

  async function runAgent(action: "build" | "test", promptOverride?: string) {
    const problem = validateDraft();
    if (problem) { appendLogs([problem]); return; }
    if (!sessionId) return;
    setBusy(action);
    appendLogs([`> OpenCode ${action} on the Azure sandbox…`]);
    try {
      const byok = sandboxByokPayload();
      const response = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, files: draftFiles, sessionId, ...(promptOverride ? { prompt: promptOverride } : {}), ...(byok ?? {}) }),
      });
      const data = await response.json() as { ok?: boolean; logs?: string[]; files?: ProjectFile[]; message?: string; usage?: UsageInfo };
      if (!response.ok) throw new Error(data.message ?? `OpenCode run failed (${response.status}).`);
      if (data.files?.length) setDraftFiles(data.files);
      appendLogs(data.logs?.length ? data.logs : [`OpenCode ${action} ${data.ok === false ? "reported problems" : "completed"}.`]);
      const usageLine = formatUsage(data.usage);
      if (usageLine) appendLogs([usageLine]);
    } catch (error) {
      appendLogs([error instanceof Error ? error.message : "OpenCode run failed."]);
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (!sessionId || !promptText || autoRanRef.current) return;
    const storageKey = `mirus.autorun.${sessionId}.${promptText.length}.${promptText.slice(0, 48)}`;
    try {
      if (localStorage.getItem(storageKey)) { autoRanRef.current = true; return; }
      localStorage.setItem(storageKey, "1");
    } catch { /* storage optional; ref still guards this mount */ }
    autoRanRef.current = true;
    const frame = window.requestAnimationFrame(() => {
      appendLogs(["> Sending your project prompt to the OpenCode agent…"]);
      void (async () => {
        await runAgent("build", promptText);
        await runPreview();
      })();
    });
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, promptText]);

  async function sendChat() {
    const message = chatDraft.trim();
    if (!message || busy !== null) return;
    if (/\b(delete|erase|wipe|rm\s+-rf|remove\s+(all|everything|the\s+files?))\b/i.test(message)) {
      appendLogs(["[guard] Deletion requests are disabled in the sandbox. Ask for edits that keep existing files."]);
      return;
    }
    const problem = validateDraft();
    if (problem) { appendLogs([problem]); return; }
    if (!sessionId) return;
    setBusy("chat");
    setChatDraft("");
    appendLogs([`> ${message}`]);
    try {
      const byok = sandboxByokPayload();
      const response = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "test", prompt: message, files: draftFiles, sessionId, ...(byok ?? {}) }),
      });
      const data = await response.json() as { ok?: boolean; logs?: string[]; files?: ProjectFile[]; message?: string; usage?: UsageInfo };
      if (!response.ok) throw new Error(data.message ?? `OpenCode chat failed (${response.status}).`);
      if (data.files?.length) setDraftFiles(data.files);
      appendLogs(data.logs?.length ? data.logs : ["OpenCode completed your request."]);
      const usageLine = formatUsage(data.usage);
      if (usageLine) appendLogs([usageLine]);
    } catch (error) {
      appendLogs([error instanceof Error ? error.message : "OpenCode chat failed."]);
    } finally {
      setBusy(null);
    }
  }

  async function runPreview() {
    const problem = validateDraft();
    if (problem) { appendLogs([problem]); return; }
    setBusy("preview");
    appendLogs(["> Running preview on the Azure sandbox…"]);
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: draftFiles, sessionId: sessionId || undefined }),
      });
      const data = await response.json() as { ok?: boolean; logs?: string[]; previewHtml?: string | null; message?: string };
      if (!response.ok) throw new Error(data.message ?? `Preview failed (${response.status}).`);
      setPreviewHtml(data.previewHtml ?? null);
      if (data.previewHtml) setActiveTab("preview");
      appendLogs((data.logs?.length ? data.logs : ["Preview check completed."]).map((line) => `[preview] ${line}`));
    } catch (error) {
      appendLogs([error instanceof Error ? error.message : "Preview failed."]);
    } finally {
      setBusy(null);
    }
  }

  async function downloadZip() {
    if (!draftFiles.length) { setResult("No files to download yet."); return; }
    setBusy("zip");
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      for (const file of draftFiles) zip.file(file.path, file.content);
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${(sketchName || "mirus-project").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "mirus-project"}.zip`;
      link.click();
      URL.revokeObjectURL(url);
      setResult("ZIP downloaded.");
    } catch {
      setResult("ZIP export failed. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(promptText);
      setResult("Build prompt copied to clipboard.");
    } catch {
      setResult("Clipboard blocked by the browser. Open Prompt Inspector in the Studio to copy it manually.");
    }
  }

  async function commitGithub() {
    const target = repo.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(target)) { setResult("Enter the repository as owner/repo."); return; }
    const problem = validateDraft();
    if (problem) { setResult(problem); return; }
    setBusy("commit");
    setResult("");
    try {
      const response = await fetch("/api/github/commit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repo: target, files: draftFiles, message: `Mirus sketch: ${sketchName || "Untitled"}` }),
      });
      const data = await response.json() as { ok?: boolean; partial?: boolean; message?: string; url?: string };
      if (!response.ok && !data.message) throw new Error(`GitHub commit failed (${response.status}).`);
      setResult([data.message ?? "Commit finished.", data.url ? `Commit: ${data.url}` : ""].filter(Boolean).join(" "));
    } catch (error) {
      setResult(error instanceof Error ? error.message : "GitHub commit failed.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="create-overlay" role="dialog" aria-modal="true" aria-label="Create project">
      <div className="create-overlay-head">
        <div>
          <div className="eyebrow">CREATE PROJECT · {sketchName || "UNTITLED SKETCH"}</div>
          <h2 style={{ margin: "4px 0 0", fontSize: 20 }}>OpenCode sandbox</h2>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close create project"><MdClose size={20} /></button>
      </div>
      <div className="create-tabs" role="tablist" aria-label="Workspace views">
        <button type="button" role="tab" aria-selected={activeTab === "agent"} className={`create-tab${activeTab === "agent" ? " active" : ""}`} onClick={() => setActiveTab("agent")}>Agent</button>
        <button type="button" role="tab" aria-selected={activeTab === "preview"} className={`create-tab${activeTab === "preview" ? " active" : ""}`} onClick={() => setActiveTab("preview")}>Preview</button>
      </div>
      <div className="create-overlay-body">
        {activeTab === "agent" ? (
          <div className="create-agent-view">
            <div className="create-actions">
              <button type="button" className="primary-button" onClick={onGenerateCode} disabled={generatingCode || busy !== null}><MdPlayArrow size={14} /> {generatingCode ? "Generating files…" : "Generate starter files"}</button>
              <button type="button" className="outline-button" onClick={() => void runAgent("build", promptText)} disabled={busy !== null}>Run OpenCode build</button>
              <button type="button" className="outline-button" onClick={() => void runAgent("test")} disabled={busy !== null}>Run checks</button>
              <button type="button" className="outline-button" onClick={() => void runPreview()} disabled={busy !== null}>Preview</button>
              <button type="button" className="outline-button" onClick={() => void downloadZip()} disabled={busy !== null || !draftFiles.length}>Download .ZIP</button>
              <button type="button" className="outline-button" onClick={() => void copyPrompt()}>Copy prompt</button>
            </div>
            <form className="create-actions" onSubmit={(event) => { event.preventDefault(); void sendChat(); }}>
              <input className="spark-input" style={{ flex: 1, minWidth: 160 }} value={chatDraft} onChange={(event) => setChatDraft(event.target.value)} placeholder="Message the OpenCode agent about this project…" aria-label="Message the OpenCode agent" disabled={busy !== null} />
              <button type="submit" className="primary-button" disabled={busy !== null || !chatDraft.trim()}>{busy === "chat" ? "Working…" : "Send"}</button>
            </form>
            <div className="prompt-block" role="log" aria-live="polite" style={{ maxHeight: 150, overflowY: "auto", flex: "none" }}>
              {logs.map((line, index) => <div key={`${index}-${line.slice(0, 24)}`}>{line}</div>)}
            </div>
            <TerminalPane sessionId={sessionId} />
          </div>
        ) : (
          <div className="create-preview-view">
            <section className="create-preview" aria-label="Project preview">
              <div className="drawer-section-title">Preview</div>
              {previewHtml ? (
                <iframe title="Project preview" sandbox="allow-scripts" srcDoc={previewHtml} style={{ flex: 1, minHeight: 300, width: "100%", border: "1px solid var(--border-strong)", borderRadius: 12, background: "#ffffff" }} />
              ) : (
                <p className="rail-help" style={{ margin: 0 }}>No preview yet. The agent runs the preview tool (`./mirus-preview`) when it finishes; web apps render here, Python GUI apps show a live screenshot, and local/CLI apps show their terminal output.</p>
              )}
            </section>
            {result && <p className="rail-help" style={{ margin: 0 }} role="status">{result}</p>}
            <section className="create-commit" aria-label="Ship it">
              <div className="drawer-section-title">Commit to GitHub</div>
              <input
                className="spark-input"
                value={repo}
                onChange={(event) => setRepo(event.target.value)}
                placeholder="owner/repo"
                aria-label="GitHub repository (owner/repo)"
                autoComplete="off"
              />
              <div className="create-actions">
                <button type="button" className="primary-button" onClick={() => void commitGithub()} disabled={busy !== null || !draftFiles.length}>{busy === "commit" ? "Committing…" : "Commit to GitHub"}</button>
                <button type="button" className="outline-button" onClick={() => void downloadZip()} disabled={busy !== null || !draftFiles.length}>Download .ZIP</button>
                <button type="button" className="outline-button" onClick={() => void copyPrompt()}>Copy prompt</button>
              </div>
              <p className="rail-help" style={{ margin: 0 }}>Commits use your GitHub sign-in (repo access). Sign out and back in once if GitHub asks again.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
