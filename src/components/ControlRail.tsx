"use client";

import { MdInfoOutline } from "react-icons/md";
import type { ComputeMode, HealthStatus, WeeklyQuota } from "@/lib/types";
import CodeModeSelector from "@/components/CodeModeSelector";

type Props = {
  mode: ComputeMode;
  health: HealthStatus;
  quota: WeeklyQuota | null;
  primitiveCount: number;
  beta: number;
  customSpark: string;
  onPrimitiveCount: (value: number) => void;
  onBeta: (value: number) => void;
  onSpark: (value: string) => void;
  onPairSpark: () => void;
  onOpenCompute: () => void;
  onMode: (mode: ComputeMode) => void;
};

export default function ControlRail(props: Props) {
  return <aside className="rail" aria-label="Idea controls">
    <section className="rail-section">
      <div className="section-label"><span>Blueprint size</span><MdInfoOutline size={14} title="Choose how many Technical Primitives are in each blueprint." /></div>
      <div className="complexity-head"><label htmlFor="complexity" className="rail-label">Technical Primitives</label><output className="complexity-value">{props.primitiveCount}</output></div>
      <div className="range-row"><span className="range-bound">3</span><input id="complexity" type="range" min="3" max="7" step="1" value={props.primitiveCount} onChange={(event) => props.onPrimitiveCount(Number(event.target.value))} aria-label="Technical Primitive count" /><span className="range-bound">7</span></div>
      <div className="range-caption"><span>FOCUSED</span><span>MORE EXTENSIONS</span></div>
    </section>

    <section className="rail-section">
      <div className="section-label"><span>Ranking balance</span><span>{Math.round(props.beta * 100)}%</span></div>
      <label htmlFor="blind-spot" className="rail-label">Blind-Spot Score</label>
      <p className="rail-help">Move right to favor less common combinations; Viability Score remains part of the ranking.</p>
      <div className="range-row"><span className="range-bound">PROVEN</span><input id="blind-spot" type="range" min="0" max="1" step="0.01" value={props.beta} onChange={(event) => props.onBeta(Number(event.target.value))} aria-label="Blind-Spot Score weighting" /><span className="range-bound">CONTRARIAN</span></div>
    </section>

    <section className="rail-section">
      <div className="section-label"><span>Custom Spark</span><span>APP INPUT</span></div>
      <label className="rail-label" htmlFor="custom-spark">What should the app help someone do?</label>
      <textarea id="custom-spark" className="spark-input" value={props.customSpark} onChange={(event) => props.onSpark(event.target.value)} maxLength={280} placeholder="e.g. help students find mistakes in algebra steps" />
      <p className="rail-help">Describe who the app helps and what they need to do. Mirus keeps the idea in that subject and uses the selected Technical Primitives to shape one useful feature.</p>
      <div className="spark-row"><span className="spark-hint">{props.customSpark.length}/280</span><button className="text-button" onClick={props.onPairSpark} disabled={!props.customSpark.trim()}>Pair Spark ↗</button></div>
    </section>

    <section className="rail-section mode-section">
      <div className="section-label"><span>Code generation</span><button className="text-button" onClick={props.onOpenCompute} aria-label="Open compute and API settings">COMPUTE & API ↗</button></div>
        <CodeModeSelector mode={props.mode} health={props.health} quota={props.quota} onMode={props.onMode} />
        <p className="rail-help">Host Pool keys stay on the server and consume one successful generation every rolling seven days. BYOK keys remain in this browser and are sent only with your request.</p>
    </section>
  </aside>;
}
