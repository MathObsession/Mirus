"use client";

import { FormEvent, useState } from "react";
import { MdClose, MdSend } from "react-icons/md";
import type { Blueprint, ChatMessage, ComputeMode, ProjectFile } from "@/lib/types";
import { byokHeaders } from "@/lib/byokVault";
import { useToast } from "@/components/ToastProvider";

const starters = ["Cut this to a 24-hour MVP", "Generate database schema", "Add error handling to main route", "What are the biggest technical risks?"];

type Props = { blueprint: Blueprint; files: ProjectFile[]; computeMode: ComputeMode; ollamaAvailable: boolean; ollamaChatModel: string; onEdit: (edit: NonNullable<ChatMessage["edit"]>) => void; onClose?: () => void };

export default function BlueprintChat({ blueprint, files, computeMode, ollamaAvailable, ollamaChatModel, onEdit, onClose }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([{ id: "welcome", role: "assistant", content: "I’m anchored to this blueprint and its project files. Ask about scope, architecture, or request a concrete file edit." }]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const { notify } = useToast();

  async function send(value = draft) {
    const text = value.trim();
    if (!text || busy) return;
    setDraft("");
    const userMessage: ChatMessage = { id: crypto.randomUUID(), role: "user", content: text };
    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setBusy(true);
    const assistantId = crypto.randomUUID();
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json", ...(computeMode === "byok" ? byokHeaders() : {}) }, body: JSON.stringify({ blueprint, files, messages: nextMessages, message: text }) });
      if (!response.ok) throw new Error(`Chat returned ${response.status}`);
      const data = await response.json() as { answer: string; edit?: ChatMessage["edit"]; demo?: boolean; source?: ChatMessage["source"]; model?: string };
      const assistantMessage: ChatMessage = { id: assistantId, role: "assistant", content: data.answer, edit: data.edit, source: data.source, model: data.model };
      setMessages((current) => current.some((message) => message.id === assistantId) ? current.map((message) => message.id === assistantId ? assistantMessage : message) : [...current, assistantMessage]);
      if (data.edit) onEdit(data.edit);
      if (data.demo) notify("LOCAL RESPONSE READY");
      else if (data.source === "ollama") notify(`OLLAMA RESPONSE READY · ${data.model ?? "LOCAL MODEL"}`);
      else notify("COPILOT RESPONSE READY");
    } catch {
      setMessages((current) => [...current.filter((message) => message.id !== assistantId), { id: crypto.randomUUID(), role: "assistant", content: "The Co-Pilot could not answer this request. Try again, or switch the code mode in Compute & API.", source: "demo" }]);
      notify("CO-PILOT COULD NOT ANSWER · TRY AGAIN");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send();
  }

  return (
    <aside className="chat-panel" aria-label="Project editing Co-Pilot">
      <div className="chat-header"><div className="chat-title">Project Co-Pilot<span className="chat-subtitle">BLUEPRINT + FILE TREE CONTEXT</span></div>{onClose && <button className="icon-button" onClick={onClose} aria-label="Close project chat"><MdClose size={17} /></button>}</div>
      <div className="chat-stream" role="log" aria-live="polite" aria-label="Conversation">
        {messages.map((message) => <article className={`message ${message.role}`} key={message.id}>
          <div className="message-meta">{message.role === "assistant" ? message.source === "ollama" ? `OLLAMA · ${message.model ?? ollamaChatModel}` : message.source === "gateway" ? "WINDOWS GATEWAY · C1 BLOOM" : message.source === "host-pool" ? "MIRUS HOST POOL" : message.source === "byok" ? "BYOK · YOUR KEY" : "LOCAL CO-PILOT" : "YOU"}</div>
          <div className="message-body">{message.content}{message.edit && <div className="suggested-edit"><div className="edit-head">{message.edit.path} · {message.edit.summary}</div><div className="edit-content">{message.edit.content.slice(0, 420)}{message.edit.content.length > 420 ? "…" : ""}</div><button className="text-button" onClick={() => { onEdit(message.edit!); notify("DIFF PREVIEW READY"); }}>Review suggested diff ↗</button></div>}</div>
        </article>)}
        {busy && <div className="message"><div className="message-meta">{ollamaAvailable ? `OLLAMA · ${ollamaChatModel} · WORKING` : "LOCAL CO-PILOT · WORKING"}</div><div className="message-body">Reading the blueprint and current file tree…</div></div>}
      </div>
      <div className="chat-starters">{starters.map((starter) => <button className="starter-chip" key={starter} onClick={() => void send(starter)} disabled={busy}>{starter}</button>)}</div>
      <div className="chat-compose"><form className="chat-form" onSubmit={handleSubmit}>
        <label className="sr-only" htmlFor="chat-message">Ask about this blueprint or request a file edit</label>
        <textarea id="chat-message" className="chat-input" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Ask about architecture or request a file edit…" maxLength={1500} />
        <div className="chat-compose-row"><span className="chat-mode">{files.length ? `${files.length} PROJECT FILES IN CONTEXT` : "BLUEPRINT CONTEXT"}</span><button className="primary-button" type="submit" disabled={!draft.trim() || busy}><MdSend size={14} /> Send</button></div>
      </form></div>
    </aside>
  );
}
