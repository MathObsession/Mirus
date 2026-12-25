"use client";

import { useState } from "react";
import { MdArrowDownward, MdFolderOpen, MdTerminal } from "react-icons/md";
import MechanismMap, { type MechanismPin } from "@/components/MechanismMap";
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
  onCombinePins: (pins: MechanismPin[]) => void;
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
    <div className="plot-panel sketch-map-panel">
      <div className="panel-title">Mechanism field · select fields to build on</div>
      <MechanismMap onCombinePins={props.onCombinePins} disabled={props.isGeneratingReport} />
    </div>

    <div className="canvas-heading">
      <div>
        <h1 className="blueprint-title">{props.blueprint.title}</h1>
        <p className="blueprint-subtitle">{props.blueprint.thesis}</p>
      </div>
      <div className="title-actions">
        <button className="primary-button" onClick={props.onGenerate} disabled={props.isGenerating}><MdFolderOpen size={14} />{props.isGenerating ? "Working…" : "Create project"}</button>
      </div>
    </div>

    {props.report && <section className="report-overview has-report" aria-label="App idea" aria-live="polite">
      <div className="report-overview-head"><h2>App idea</h2><span className="report-source">{props.report.overviewSource}</span></div>
      <p>{props.report.overview}</p>
    </section>}

    <section className="project-panel" aria-label="Generated project workspace">
      <nav className="tabbar" role="tablist" aria-label="Project views">{(["overview", "files", "diff"] as const).map((view) => <button key={view} role="tab" aria-selected={tab === view} className="tab" onClick={() => setTab(view)}>{view === "overview" ? "Project" : view === "files" ? `Files${props.files.length ? ` · ${props.files.length}` : ""}` : "Diff preview"}</button>)}</nav>
      <div style={{ paddingTop: 8 }}>
        {tab === "overview" && <div className="file-list"><div className="file-row"><span>{props.generated ? "Project files created on this Mac" : "Project workspace ready"}</span><span className="file-kind">{props.files.length ? `${props.files.length} files` : "STARTER PREVIEW"}</span></div><div className="file-row"><span>Code generation</span><span className="file-kind">LOCAL MAC · PRIVATE</span></div><div className="file-row"><span>Workspace state</span><span className="file-kind">{props.generated ? "EDITABLE PROJECT" : "BLUEPRINT PREVIEW"}</span></div></div>}
        {tab === "files" && <div className="file-list">{props.files.length ? props.files.map((file) => <details className="file-row" key={file.path}><summary>{file.path}<span className="file-kind">{file.language ?? "text"}</span></summary><pre className="prompt-block" style={{ padding: "10px 0", margin: 0 }}>{file.content}</pre></details>) : <div className="file-row"><span>No project files yet</span><button className="text-button" onClick={props.onGenerate}><MdFolderOpen size={14} /> Generate starter project</button></div>}</div>}
        {tab === "diff" && (props.pendingEdit ? <div className="suggested-edit"><div className="edit-head">{props.pendingEdit.path} · PROPOSED CHANGE</div><div className="edit-content">{props.pendingEdit.summary}{"\n\n"}{props.pendingEdit.content}</div><button className="primary-button" onClick={props.onApplyEdit} style={{ margin: 8 }}>Apply Suggested Diff</button></div> : <div className="file-row"><span>No pending edits</span><span className="file-kind">ASK THE CO-PILOT FOR A FILE CHANGE</span></div>)}
      </div>
      <div className="title-actions" style={{ paddingTop: 12, flexWrap: "wrap" }}><button className="outline-button" onClick={props.onExport}><MdArrowDownward size={14} /> Export .ZIP</button><button className="outline-button" onClick={props.onSync}><MdFolderOpen size={14} /> Sync to Local Folder</button><button className="outline-button" onClick={props.onOpenSandbox}><MdTerminal size={14} /> Open Sandbox</button></div>
    </section>
  </section>;
}
