"use client";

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
      <div className="section-label"><span>Search space</span><span>{props.primitiveCount} primitives · {Math.round(props.beta * 100)}%</span></div>

      <label htmlFor="complexity" className="rail-label">Technical Primitives</label>
      <div className="range-row"><span className="range-bound">3</span><input id="complexity" type="range" min="3" max="7" step="1" value={props.primitiveCount} onChange={(event) => props.onPrimitiveCount(Number(event.target.value))} aria-label="Technical Primitive count" /><span className="range-bound">7</span></div>

      <label htmlFor="blind-spot" className="rail-label rail-label-spaced">Blind-Spot weight</label>
      <div className="range-row"><span className="range-bound">PROVEN</span><input id="blind-spot" type="range" min="0" max="1" step="0.01" value={props.beta} onChange={(event) => props.onBeta(Number(event.target.value))} aria-label="Blind-Spot Score weighting" /><span className="range-bound">CONTRARIAN</span></div>
    </section>

    <section className="rail-section">
      <div className="section-label"><span>Custom Spark</span><span>{props.customSpark.length}/280</span></div>
      <textarea id="custom-spark" className="spark-input" value={props.customSpark} onChange={(event) => props.onSpark(event.target.value)} maxLength={280} placeholder="e.g. help students find mistakes in algebra steps" aria-label="Custom Spark" />
      <div className="spark-row"><span className="spark-hint">User, task, or constraint</span><button className="text-button" onClick={props.onPairSpark} disabled={!props.customSpark.trim()}>Pair ↗</button></div>
    </section>

    <section className="rail-section mode-section">
      <div className="section-label"><span>Code generation</span><button className="text-button" onClick={props.onOpenCompute} aria-label="Open compute and API settings">DETAILS ↗</button></div>
      <CodeModeSelector mode={props.mode} health={props.health} quota={props.quota} onMode={props.onMode} />
    </section>
  </aside>;
}
