"use client";

import { useEffect, useState } from "react";
import { MdArrowDownward, MdFolderOpen, MdTerminal } from "react-icons/md";
import MechanismMap, { type MechanismPin } from "@/components/MechanismMap";
import { mechanismMap } from "@/data/mechanismMap";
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
  sessionKey: number;
  resumeKey: number;
  sketchType: "auto" | "manual";
};

const GREETINGS = [
  "Hey — let me get your map ready.",
  "Hi there. Give me a moment to lay out the fields.",
  "Welcome in. I’ll bring your map up in a second.",
  "Hello — setting up your exploration space now.",
  "Hey, good to see you. Let me prepare the map.",
  "Hi. One moment while I arrange the fields.",
  "Hello there — getting your map ready.",
  "Hey — putting your fields on the map now.",
  "Hi, let’s take a look at the landscape first.",
  "Hello. Preparing a space you can explore.",
  "Hey there. I’ll lay out the major fields for you.",
  "Hi — one second while your map comes together.",
];

const PREPARING = [
  "Preparing your map…",
  "Laying out the fields…",
  "Arranging concepts into neighborhoods…",
  "Placing each field where it belongs…",
  "Pulling the ideas into shape…",
  "Setting up the clusters…",
  "Giving every field its place…",
  "Tidying the map into islands of ideas…",
  "Positioning the concepts…",
  "Making room for every field…",
  "Sorting ideas into their neighborhoods…",
  "Almost there — finishing the layout…",
];

const ASK_GENERATE = [
  "Shall I generate an idea from the fields you’ve picked?",
  "Want me to turn your picked fields into an idea?",
  "Ready for me to build an idea from those fields?",
  "Shall we generate something from this corner of the map?",
  "Want me to take a shot at an idea using these fields?",
  "How about I generate an idea from your selection?",
  "Shall I come up with an idea from the fields you chose?",
  "Ready — should I create an idea from what you’ve picked?",
  "Want an idea built from these fields?",
  "Shall I spin those fields into an idea for you?",
  "Pick a field (or a few), then I’ll generate — sound good?",
  "Whenever you’re ready, I can generate an idea from your picks.",
];

const NO_GENERATE = [
  "No problem — take your time exploring.",
  "Of course. Keep wandering the map.",
  "All good. The fields will be here when you’re ready.",
  "Sure thing — have another look around first.",
  "No rush — explore a bit more.",
  "Perfectly fine. Pin a few more fields if you like.",
  "Got it — keep browsing the neighborhoods.",
  "Okay, no generation yet. The map’s yours.",
  "Sounds good — take another pass over the fields.",
  "No worries. I’ll wait right here.",
  "Absolutely — poke around a little longer.",
  "Fair enough. Explore first, decide later.",
];

const CONTACTING = [
  "Contacting our custom model for your idea…",
  "Reaching our proprietary model — one moment.",
  "Asking our in-house model to cook something up…",
  "Calling our custom model with your picks…",
  "One moment — checking with our model.",
  "Our custom model is taking a look…",
  "Sending your fields to our model…",
  "Hang tight while our model thinks it over…",
  "Consulting our proprietary model for you…",
  "Our model is working on your idea…",
  "Just connecting you to our custom model…",
  "Let me check what our model comes up with…",
];

const IDEA_INTRO = [
  "Here’s something from that corner of the map:",
  "The model came back with this:",
  "Take a look at this one:",
  "Here’s the idea it shaped for you:",
  "This is what your fields turned into:",
  "And we’re back — here’s your idea:",
  "Meet your generated idea:",
  "This is the one it picked for you:",
  "From those fields, here’s an idea:",
  "Voilà — well, close enough. Here’s the idea:",
  "It returned with this concept:",
  "Here’s what came out of it:",
];

const ASK_SANDBOX = [
  "Want me to build this in a cloud sandbox so you can see it running?",
  "Shall I spin this up in a cloud workspace?",
  "Want it live in a sandbox you can play with?",
  "Should I create this in the cloud sandbox next?",
  "Ready for me to build it out in a sandbox?",
  "Want to watch it come to life in a cloud workspace?",
  "Shall I open this in your cloud sandbox?",
  "Want me to create it properly in the sandbox?",
  "Good next step: build it in the cloud sandbox. Shall I?",
  "How about I materialize this in a sandbox for you?",
  "Want the full build in a cloud sandbox?",
  "Say the word and I’ll create it in a sandbox.",
];

const DECLINE_SANDBOX = [
  "No problem — let’s try a different angle instead.",
  "Fair enough. Let me spin up another idea.",
  "Okay, skipping the sandbox. Another idea coming up.",
  "Got it — back to the drawing board for a fresh one.",
  "Sure, let’s explore a different take first.",
  "No sandbox for now. I’ll fetch another idea.",
  "All right, another roll of the dice:",
  "Understood — trying a different combination.",
  "Of course. Here’s another direction:",
  "No build this time. Let me rethink it:",
  "Sounds good — a fresh idea, then.",
  "Okay then, one more from the model:",
];

const OPENING_SANDBOX = [
  "Opening your cloud workspace…",
  "Bringing your sandbox to life…",
  "Setting up your cloud workspace now…",
  "Here we go — opening the sandbox…",
  "Preparing your workspace…",
  "Building it live in the sandbox…",
  "One moment while the workspace spins up…",
  "Into the sandbox we go…",
  "Your cloud workspace is on its way…",
  "Opening the build environment…",
  "Let’s get it running in the cloud…",
  "Sandbox incoming…",
];

function pick(values: string[]) {
  return values[Math.floor(Math.random() * values.length)];
}

function wait(ms: number) {
  return new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });
}

function useStreamedText(text: string, speed = 55) {
  const [shown, setShown] = useState(() => text.split(" ")[0] ?? "");
  useEffect(() => {
    const words = text.split(" ");
    if (words.length <= 1) return;
    let index = 1;
    const timer = window.setInterval(() => {
      index += 1;
      setShown(words.slice(0, index).join(" "));
      if (index >= words.length) window.clearInterval(timer);
    }, speed);
    return () => window.clearInterval(timer);
  }, [text, speed]);
  return shown;
}

function AgentLine({ text, subtle = false, speed = 55 }: { text: string; subtle?: boolean; speed?: number }) {
  const shown = useStreamedText(text, speed);
  return (
    <p className={subtle ? "agent-line agent-subtle" : "agent-line"} aria-live="polite">
      {shown}{shown.length < text.length ? <span className="agent-caret">▍</span> : null}
    </p>
  );
}

type Phase = "ready" | "intro" | "ask" | "editing" | "contacting" | "idea" | "openingSandbox";

export default function BlueprintCanvas(props: Props) {
  const [tab, setTab] = useState<"overview" | "files" | "diff">("overview");
  const [phase, setPhase] = useState<Phase>("ready");
  const [mapReady, setMapReady] = useState(false);
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [layoutSeed, setLayoutSeed] = useState(() => Math.floor(Math.random() * 1000000000));
  const [nonce, setNonce] = useState(0);
  const [greeting, setGreeting] = useState(() => pick(GREETINGS));
  const [preparing, setPreparing] = useState(() => pick(PREPARING));
  const [askText, setAskText] = useState(() => pick(ASK_GENERATE));
  const [noteText, setNoteText] = useState("");
  const [contactText, setContactText] = useState(() => pick(CONTACTING));
  const [ideaIntroText, setIdeaIntroText] = useState(() => pick(IDEA_INTRO));
  const [askSandboxText, setAskSandboxText] = useState(() => pick(ASK_SANDBOX));
  const [openingText, setOpeningText] = useState(() => pick(OPENING_SANDBOX));

  useEffect(() => {
    if (!props.sessionKey) return;
    const frame = window.requestAnimationFrame(() => {
      setPhase("ready");
      setMapReady(false);
      setSelectedGroups([]);
      setLayoutSeed(Math.floor(Math.random() * 1000000000));
      setGreeting(pick(GREETINGS));
      setPreparing(pick(PREPARING));
      setNonce((current) => current + 1);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.sessionKey]);

  useEffect(() => {
    if (!props.resumeKey) return;
    const frame = window.requestAnimationFrame(() => {
      setMapReady(true);
      setSelectedGroups([]);
      setIdeaIntroText(pick(IDEA_INTRO));
      setAskSandboxText(pick(ASK_SANDBOX));
      setNonce((current) => current + 1);
      setPhase("idea");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [props.resumeKey]);

  useEffect(() => {
    if (phase !== "intro") return;
    let cancelled = false;
    const t1 = window.setTimeout(() => {
      if (cancelled) return;
      setMapReady(true);
      if (props.sketchType === "auto") {
        const groups = [...new Set(mechanismMap.map((point) => point.group))];
        const shuffled = [...groups].sort(() => Math.random() - 0.5).slice(0, 2);
        setSelectedGroups(shuffled);
      }
    }, 1700);
    const t2 = window.setTimeout(() => { if (!cancelled) setPhase("ask"); }, 3200);
    return () => { cancelled = true; window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [phase, props.sketchType]);

  function startSketching() {
    setLayoutSeed(Math.floor(Math.random() * 1000000000));
    setGreeting(pick(GREETINGS));
    setPreparing(pick(PREPARING));
    setNonce((current) => current + 1);
    setPhase("intro");
  }

  function toggleGroup(group: string) {
    if (phase === "contacting" || phase === "openingSandbox") return;
    setSelectedGroups((current) => (current.includes(group) ? current.filter((item) => item !== group) : [...current, group]));
  }

  function sampleFromGroups(groups: string[]): MechanismPin[] {
    return groups.flatMap((group) => {
      const points = mechanismMap.filter((point) => point.group === group);
      if (!points.length) return [];
      const picked = points[Math.floor(Math.random() * points.length)];
      return [{ id: picked.id, label: picked.label }];
    });
  }

  async function finishGeneration() {
    setIdeaIntroText(pick(IDEA_INTRO));
    setAskSandboxText(pick(ASK_SANDBOX));
    setNonce((current) => current + 1);
    setPhase("idea");
  }

  async function handleYesGenerate() {
    if (!selectedGroups.length || phase === "contacting") return;
    setContactText(pick(CONTACTING));
    setNonce((current) => current + 1);
    setPhase("contacting");
    await wait(1600);
    await (props.onCombinePins(sampleFromGroups(selectedGroups)) as unknown as Promise<void> | undefined);
    await finishGeneration();
  }

  async function handleNoGenerate() {
    setNoteText(pick(NO_GENERATE));
    setNonce((current) => current + 1);
    setPhase("editing");
    await wait(2600);
    setAskText(pick(ASK_GENERATE));
    setNonce((current) => current + 1);
    setPhase("ask");
  }

  async function handleNoSandbox() {
    setNoteText(pick(DECLINE_SANDBOX));
    setContactText(pick(CONTACTING));
    setNonce((current) => current + 1);
    setPhase("contacting");
    await wait(1600);
    await (props.onCombinePins(sampleFromGroups(selectedGroups)) as unknown as Promise<void> | undefined);
    await finishGeneration();
  }

  async function handleYesSandbox() {
    setOpeningText(pick(OPENING_SANDBOX));
    setNonce((current) => current + 1);
    setPhase("openingSandbox");
    await wait(1400);
    props.onGenerate();
    setPhase("idea");
  }

  const mapDisabled = props.isGeneratingReport || phase === "contacting" || phase === "openingSandbox";

  return <section className="canvas" aria-label="Selected app blueprint">
    {phase === "ready" ? (
      <div className="chat-start">
        <div className="chat-bubble">
          <p>Ready when you are — I’ll lay out the fields for this sketch.</p>
          <button type="button" className="primary-button" onClick={startSketching}>Start Sketching</button>
        </div>
      </div>
    ) : (
      <div className="plot-panel sketch-map-panel">
        <div className="panel-title">Mechanism field · select fields to build on</div>
        {mapReady ? (
        <div className="map-appear" key={layoutSeed}>
          <MechanismMap selectedGroups={selectedGroups} onToggleGroup={toggleGroup} onClearGroups={() => setSelectedGroups([])} disabled={mapDisabled} layoutSeed={layoutSeed} />
        </div>
      ) : (
        <div className="map-intro">
          <AgentLine key={`greet-${nonce}`} text={greeting} />
          <AgentLine key={`prep-${nonce}`} text={preparing} subtle speed={85} />
        </div>
        )}
      </div>
    )}

    {phase === "ask" && selectedGroups.length > 0 && (
      <div className="chat-question">
        <AgentLine key={`ask-${nonce}`} text={askText} />
        <div className="chat-actions">
          <button type="button" className="primary-button" disabled={!selectedGroups.length} onClick={() => void handleYesGenerate()}>Yes</button>
          <button type="button" className="outline-button" onClick={() => void handleNoGenerate()}>No</button>
        </div>
      </div>
    )}

    {phase === "editing" && <AgentLine key={`note-${nonce}`} text={noteText} />}

    {phase === "contacting" && (
      <div className="chat-question">
        <AgentLine key={`contact-${nonce}`} text={contactText} />
        <div className="agent-thinking" aria-label="Thinking"><span /><span /><span /></div>
      </div>
    )}

    {(phase === "idea" || phase === "openingSandbox") && (
      <>
        <AgentLine key={`idea-${nonce}`} text={ideaIntroText} />
        <article className="idea-card" aria-label="Generated idea">
          <h2 className="idea-card-title">{props.blueprint.title}</h2>
          <p className="idea-card-thesis">{props.blueprint.thesis}</p>
        </article>
        <div className="chat-question">
          <AgentLine key={`sandbox-${nonce}`} text={askSandboxText} />
          <div className="chat-actions">
            <button type="button" className="primary-button" disabled={phase === "openingSandbox"} onClick={() => void handleYesSandbox()}>Yes</button>
            <button type="button" className="outline-button" disabled={phase === "openingSandbox"} onClick={() => void handleNoSandbox()}>No</button>
          </div>
        </div>
        {phase === "openingSandbox" && <AgentLine key={`open-${nonce}`} text={openingText} />}
      </>
    )}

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
