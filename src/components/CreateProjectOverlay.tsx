"use client";

import { useEffect, useRef, useState } from "react";
import type { Terminal as XTerm } from "@xterm/xterm";
import type { FitAddon as FitAddonType } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { MdClose } from "react-icons/md";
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

function TerminalPane({ sessionId, autoPrompt }: { sessionId: string; autoPrompt?: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!hostRef.current || !sessionId) return;
    let disposed = false;
    let socket: WebSocket | null = null;
    let terminal: XTerm | null = null;
    let fitAddon: FitAddonType | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let pasteTimer: number | null = null;
    (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      if (disposed || !hostRef.current) return;
      terminal = new Terminal({ cursorBlink: true, fontSize: 12, fontFamily: "var(--font-mono), monospace", theme: { background: "#0b0b0d", foreground: "#e8e8e8", cursor: "#ffffff" } });
      fitAddon = new FitAddon();
      terminal.loadAddon(fitAddon);
      terminal.open(hostRef.current);
      fitAddon.fit();
      const byok = sandboxByokPayload();
      const tokenResponse = await fetch("/api/sandbox/terminal-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...(byok ?? {}) }),
      });
      const tokenData = await tokenResponse.json().catch(() => ({})) as { url?: string; message?: string };
      if (disposed) return;
      if (!tokenResponse.ok || !tokenData.url) {
        terminal.writeln(`\r\nAgent unavailable. ${tokenData.message ?? ""}`);
        return;
      }
      socket = new WebSocket(tokenData.url);
      socket.binaryType = "arraybuffer";
      socket.onopen = () => {
        fitAddon?.fit();
        if (socket && terminal) socket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }));
        const prompt = autoPrompt?.trim();
        if (prompt) {
          const guardKey = `mirus.termprompt.${sessionId}.${prompt.length}.${prompt.slice(0, 48)}`;
          let alreadySent = false;
          try { alreadySent = Boolean(localStorage.getItem(guardKey)); } catch { /* storage optional */ }
          if (!alreadySent) {
            try { localStorage.setItem(guardKey, "1"); } catch { /* storage optional */ }
            pasteTimer = window.setTimeout(() => {
              if (disposed || !socket || socket.readyState !== WebSocket.OPEN) return;
              socket.send(prompt);
              window.setTimeout(() => { if (!disposed && socket?.readyState === WebSocket.OPEN) socket.send("\r"); }, 600);
            }, 5000);
          }
        }
      };
      socket.onmessage = (event) => {
        if (typeof event.data === "string") terminal?.write(event.data);
        else if (event.data instanceof ArrayBuffer) terminal?.write(new Uint8Array(event.data));
      };
      socket.onclose = (event) => {
        if (event.code === 4403) {
          terminal?.writeln("\r\n[Mirus] Session terminated by the sandbox guard. Account suspended.");
          try { localStorage.setItem("mirus.suspended.v1", "1"); } catch { /* storage optional */ }
          void fetch("/api/sandbox/report-abuse", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sessionId }),
            keepalive: true,
          }).catch(() => undefined);
        }
      };
      terminal.onData((data) => { if (socket?.readyState === WebSocket.OPEN) socket.send(data); });
      resizeObserver = new ResizeObserver(() => {
        fitAddon?.fit();
        if (socket?.readyState === WebSocket.OPEN && terminal) socket.send(JSON.stringify({ type: "resize", cols: terminal.cols, rows: terminal.rows }));
      });
      if (hostRef.current) resizeObserver.observe(hostRef.current);
    })();
    return () => {
      disposed = true;
      if (pasteTimer !== null) window.clearTimeout(pasteTimer);
      resizeObserver?.disconnect();
      socket?.close();
      terminal?.dispose();
    };
  }, [sessionId, autoPrompt]);

  return (
    <div className="create-terminal">
      <div ref={hostRef} className="create-terminal-host" aria-label="OpenCode agent" />
    </div>
  );
}

export default function CreateProjectOverlay({ files, sketchName, promptText, onClose }: Props) {
  const [draftFiles, setDraftFiles] = useState<ProjectFile[]>(files);
  const [prevFiles, setPrevFiles] = useState(files);
  const [sessionId, setSessionId] = useState("");
  const [busy, setBusy] = useState<"preview" | "commit" | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [repo, setRepo] = useState("");
  const [result, setResult] = useState("");
  const [activeTab, setActiveTab] = useState<"agent" | "preview">("agent");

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

  async function runPreview() {
    if (busy !== null) return;
    setBusy("preview");
    setResult("");
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: draftFiles, sessionId: sessionId || undefined }),
      });
      const data = await response.json() as { ok?: boolean; logs?: string[]; previewHtml?: string | null; files?: ProjectFile[]; message?: string };
      if (!response.ok) throw new Error(data.message ?? `Preview failed (${response.status}).`);
      if (data.files?.length) setDraftFiles(data.files);
      setPreviewHtml(data.previewHtml ?? null);
      if (!data.previewHtml) setResult((data.logs?.length ? data.logs.slice(-2).join(" ") : "No preview available yet. Let the agent finish, then refresh."));
    } catch (error) {
      setResult(error instanceof Error ? error.message : "Preview failed.");
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    if (activeTab !== "preview") return;
    const frame = window.requestAnimationFrame(() => { void runPreview(); });
    return () => window.cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  async function commitGithub() {
    const target = repo.trim();
    if (!/^[\w.-]+\/[\w.-]+$/.test(target)) { setResult("Enter the repository as owner/repo."); return; }
    if (!draftFiles.length) { setResult("No files to commit yet. Let the agent finish building first."); return; }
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
            <TerminalPane sessionId={sessionId} autoPrompt={promptText} />
          </div>
        ) : (
          <div className="create-preview-view">
            <section className="create-preview" aria-label="Project preview">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div className="drawer-section-title" style={{ margin: 0 }}>Preview</div>
                <button type="button" className="outline-button" onClick={() => void runPreview()} disabled={busy !== null}>{busy === "preview" ? "Refreshing…" : "Refresh preview"}</button>
              </div>
              {previewHtml ? (
                <iframe title="Project preview" sandbox="allow-scripts" srcDoc={previewHtml} style={{ flex: 1, minHeight: 300, width: "100%", border: "1px solid var(--border-strong)", borderRadius: 12, background: "#ffffff" }} />
              ) : (
                <p className="rail-help" style={{ margin: 0 }}>Nothing to preview yet. Let the agent finish building in the Agent tab, then refresh — web apps render here, Python GUI apps show a live screenshot, and local/CLI apps show their terminal output.</p>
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
              </div>
              <p className="rail-help" style={{ margin: 0 }}>Commits use your GitHub sign-in (repo access). Sign out and back in once if GitHub asks again.</p>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
