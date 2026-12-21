"use client";

import { useState } from "react";
import { MdArrowDownward, MdContentCopy, MdFolderOpen, MdPlayArrow, MdTerminal } from "react-icons/md";
import ScatterPlot2D from "@/components/ScatterPlot2D";
import { scoreForDisplay } from "@/lib/scorePresentation";
import type { Blueprint, ProjectFile, ResearchReport } from "@/lib/types";

type Props = {
  blueprint: Blueprint;
  blueprints: Blueprint[];
  beta: number;
  files: ProjectFile[];
  pendingEdit?: { path: string; content: string; summary: string };
  isGenerating: boolean;
  generated: boolean;
  report: ResearchReport | null;
  projectFocus: string;
  promptText: string;
  isDraftingPrompt: boolean;
  isGeneratingReport: boolean;
  onSelectBlueprint: (id: string) => void;
  onGenerate: () => void;
  onGenerateReport: () => void;
  onCopyPrompt: () => void;
  onDraftPrompt: () => void;
  onExport: () => void;
  onSync: () => void;
  onOpenSandbox: () => void;
  onApplyEdit: () => void;
};

export default function BlueprintCanvas(props: Props) {
  const [tab, setTab] = useState<"overview" | "files" | "diff">("overview");

  return <section className="canvas" aria-label="Selected app blueprint">
    <div className="canvas-heading">
      <div>
        <div className="eyebrow">CONTRARIAN BLUEPRINTS <span aria-hidden="true">/</span> {props.blueprint.id.toUpperCase()}</div>
        <h1 className="blueprint-title">{props.blueprint.title}</h1>
        <p className="blueprint-subtitle">{props.blueprint.thesis}</p>
      </div>
      <div className="title-actions">
        <span className="mode-meta">LOCAL MAC · PRIVATE</span>
        <button className="primary-button" onClick={props.onGenerateReport} disabled={props.isGeneratingReport || !props.projectFocus.trim()}><MdPlayArrow size={16} />{props.isGeneratingReport ? "Matching app idea…" : "Generate app idea"}</button>
        <button className="outline-button" onClick={props.onGenerate} disabled={props.isGenerating}><MdFolderOpen size={14} />{props.isGenerating ? "Working…" : "Generate project"}</button>
      </div>
    </div>

    <section className={`report-overview${props.report ? " has-report" : ""}`} aria-label="App idea" aria-live="polite">
      <div className="report-overview-head"><h2>App idea</h2><span className="report-source">{props.report ? props.report.overviewSource : "LOCAL PRODUCT MATCH"}</span></div>
      <p>{props.report?.overview ?? (props.projectFocus.trim() ? "Generate an app idea to match this user problem to a focused product blueprint." : "Describe an app, website, or user problem in Custom Spark, then generate a matching idea.")}</p>
    </section>

    <section className="score-strip" aria-label="Blueprint scores">
      <div className="score-cell"><div className="score-label">Viability Score</div><div className="score-value">{scoreForDisplay(props.blueprint.viabilityScore)}<span className="score-unit">/ 100</span></div></div>
      <div className="score-cell"><div className="score-label">Blind-Spot Score</div><div className="score-value">{scoreForDisplay(props.blueprint.blindSpotScore)}<span className="score-unit">/ 100</span></div></div>
      <div className="score-cell"><div className="score-label">Technical Primitives</div><div className="score-value">{props.blueprint.primitiveCount}<span className="score-unit">mechanisms</span></div></div>
      <div className="build-fit"><div className="score-label">Build scope</div><div className="fit-tag"><span className="fit-mark" />{props.blueprint.scope}</div></div>
    </section>

    {props.report && <section className="research-report" aria-label="App build brief">
      <div className="research-report-heading"><div><div className="eyebrow">BUILD BRIEF · {props.report.source === "released-model-bank" ? "RELEASED C1 BANK" : props.report.source === "released-model-live" ? "LIVE C1 BLOOM SCORER" : props.report.source === "local-model" ? "LOCAL MODEL DRAFT" : "CURATED LOCAL MATCH"}</div><h2>{props.report.topic}</h2></div><span className="report-date">{new Date(props.report.generatedAt).toLocaleString()}</span></div>
      <div className="research-report-sections">{props.report.sections.map((section, index) => <article className="research-section" key={`${section.title}-${index}`}><h3>{section.title}</h3><p>{section.body}</p>{section.bullets?.length ? <ul>{section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}</ul> : null}</article>)}</div>
    </section>}

    <section className="primitive-layout" aria-label="Blueprint Technical Primitives">
      {[{ title: "Core Engine", list: props.blueprint.corePrimitives, optional: false }, { title: "Modular Extensions", list: props.blueprint.modularExtensions, optional: true }].map((group) => <div className="primitive-column" key={group.title}>
        <div className="primitive-header"><h2>{group.title}</h2><span className="primitive-count">{group.list.length} {group.optional ? "OPTIONAL" : "PRIMARY"}</span></div>
        <div className="primitive-list">{group.list.length ? group.list.map((primitive, index) => <article className="primitive-item" key={primitive.name}>
          <span className="primitive-index">{group.optional ? `+${index + 1}` : `0${index + 1}`}</span><div><div className="primitive-name">{primitive.name}</div><div className="primitive-domain">{primitive.domain} · {primitive.description}</div></div><span className="primitive-role">{group.optional ? "OPTIONAL" : primitive.role}</span>
        </article>) : <p className="rail-help">No optional extensions. Keep the first version focused.</p>}</div>
      </div>)}
    </section>

    <section className="architecture-row">
      <div className="wiring-panel"><div className="panel-title">First-release app flow</div><div className="wiring">
        <div className="wiring-node"><span className="node-mark" />User input<span className="wiring-arrow">01</span></div><span className="wiring-connector" />
        {props.blueprint.corePrimitives.map((primitive, index) => <div className="wiring-node core" key={primitive.name}><span className="node-mark" />{primitive.name}<span className="wiring-arrow">0{index + 2}</span></div>)}
        <span className="wiring-connector" /><div className="wiring-node"><span className="node-mark" />Reviewable result<span className="wiring-arrow">DONE</span></div>
      </div></div>
      <div className="plot-panel"><div className="panel-title">App blueprint field · {props.blueprints.length} local candidates</div><ScatterPlot2D blueprints={props.blueprints} selectedId={props.blueprint.id} beta={props.beta} onSelect={props.onSelectBlueprint} /></div>
    </section>

    <details className="inspector"><summary><span>Prompt Inspector · C1 Bloom build brief</span><span>EXPAND +</span></summary><div className="inspector-content"><pre className="prompt-block">{props.promptText}</pre><div className="title-actions"><button className="outline-button" onClick={props.onDraftPrompt} disabled={props.isDraftingPrompt}><MdPlayArrow size={14} />{props.isDraftingPrompt ? "Preparing…" : "Refresh build brief"}</button><button className="outline-button" onClick={props.onCopyPrompt}><MdContentCopy size={14} /> Copy Prompt</button></div></div></details>

    <section className="project-panel" aria-label="Generated project workspace">
      <nav className="tabbar" role="tablist" aria-label="Project views">{(["overview", "files", "diff"] as const).map((view) => <button key={view} role="tab" aria-selected={tab === view} className="tab" onClick={() => setTab(view)}>{view === "overview" ? "Project" : view === "files" ? `Files${props.files.length ? ` · ${props.files.length}` : ""}` : "Diff preview"}</button>)}</nav>
      <div style={{ paddingTop: 8 }}>
        {tab === "overview" && <div className="file-list"><div className="file-row"><span>{props.generated ? "Project files created on this Mac" : "Project workspace ready"}</span><span className="file-kind">{props.files.length ? `${props.files.length} files` : "STARTER PREVIEW"}</span></div><div className="file-row"><span>Code generation</span><span className="file-kind">LOCAL MAC · PRIVATE</span></div><div className="file-row"><span>Workspace state</span><span className="file-kind">{props.generated ? "EDITABLE PROJECT" : "BLUEPRINT PREVIEW"}</span></div></div>}
        {tab === "files" && <div className="file-list">{props.files.length ? props.files.map((file) => <details className="file-row" key={file.path}><summary>{file.path}<span className="file-kind">{file.language ?? "text"}</span></summary><pre className="prompt-block" style={{ padding: "10px 0", margin: 0 }}>{file.content}</pre></details>) : <div className="file-row"><span>No project files yet</span><button className="text-button" onClick={props.onGenerate}><MdFolderOpen size={14} /> Generate starter project</button></div>}</div>}
        {tab === "diff" && (props.pendingEdit ? <div className="suggested-edit"><div className="edit-head">{props.pendingEdit.path} · PROPOSED CHANGE</div><div className="edit-content">{props.pendingEdit.summary}{"\n\n"}{props.pendingEdit.content}</div><button className="primary-button" onClick={props.onApplyEdit} style={{ margin: 8 }}>Apply Suggested Diff</button></div> : <div className="file-row"><span>No pending edits</span><span className="file-kind">ASK THE CO-PILOT FOR A FILE CHANGE</span></div>)}
      </div>
      <div className="title-actions" style={{ paddingTop: 12, flexWrap: "wrap" }}><button className="outline-button" onClick={props.onExport}><MdArrowDownward size={14} /> Export .ZIP</button><button className="outline-button" onClick={props.onSync}><MdFolderOpen size={14} /> Sync to Local Folder</button><button className="outline-button" onClick={props.onOpenSandbox}><MdTerminal size={14} /> Open Demo Sandbox</button></div>
    </section>
  </section>;
}
