"use client";

import { useMemo, useRef, useState } from "react";
import { MdClose, MdPushPin } from "react-icons/md";
import { mechanismMap, type MechanismMapPoint } from "@/data/mechanismMap";

export type MechanismPin = { id: number; label: string };

const GROUP_ORDER = [
  "Cybersecurity & Privacy",
  "Large Language Models",
  "Transformers & Architectures",
  "Generation & Classification",
  "Neural Representation & Theory",
  "Evaluation & Metrics",
  "AI Safety & Failure Modes",
  "Inference, Hashing & Pipelines",
  "Probing & Network Analysis",
  "Learning Methods & Adaptation",
];

const GROUP_SHORT_LABELS: Record<string, string> = {
  "Cybersecurity & Privacy": "Cybersecurity",
  "Large Language Models": "Language Models",
  "Transformers & Architectures": "Transformers",
  "Generation & Classification": "Generation",
  "Neural Representation & Theory": "Representation",
  "Evaluation & Metrics": "Evaluation",
  "AI Safety & Failure Modes": "AI Safety",
  "Inference, Hashing & Pipelines": "Inference & Pipelines",
  "Probing & Network Analysis": "Probing",
  "Learning Methods & Adaptation": "Learning Methods",
};

const GROUP_PALETTE = [
  "#3f7d6b", "#5b84b8", "#8a7bb8", "#c17c5b", "#6a9a5b",
  "#b89a4a", "#b85b7a", "#4a9a9e", "#7a8a4a", "#9a6a8a",
];

const MAX_PINS = 7;
const W = 300;
const H = 170;
const PAD = 8;

function px(point: MechanismMapPoint) {
  return PAD + (point.x / 100) * (W - 2 * PAD);
}

function py(point: MechanismMapPoint) {
  return PAD + (point.y / 100) * (H - 2 * PAD);
}

function slug(group: string) {
  return group.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export default function MechanismMap({ onCombinePins, disabled }: { onCombinePins: (pins: MechanismPin[]) => void; disabled?: boolean }) {
  const [pinned, setPinned] = useState<number[]>([]);
  const [hovered, setHovered] = useState<MechanismMapPoint | null>(null);
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const groups = useMemo(() => {
    const present = [...new Set(mechanismMap.map((point) => point.group))];
    const ordered = [...GROUP_ORDER.filter((group) => present.includes(group)), ...present.filter((group) => !GROUP_ORDER.includes(group)).sort()];
    return ordered.map((group, index) => {
      const points = mechanismMap.filter((point) => point.group === group);
      return {
        group,
        count: points.length,
        color: GROUP_PALETTE[index % GROUP_PALETTE.length],
        x: points.reduce((sum, point) => sum + px(point), 0) / points.length,
        y: points.reduce((sum, point) => sum + py(point), 0) / points.length,
      };
    });
  }, []);

  const colorFor = useMemo(() => new Map(groups.map((entry) => [entry.group, entry.color])), [groups]);

  function toggle(id: number) {
    setPinned((current) => (current.includes(id) ? current.filter((item) => item !== id) : current.length < MAX_PINS ? [...current, id] : current));
  }

  function selectGroup(group: string) {
    if (activeGroup === group) {
      setActiveGroup(null);
      setPinned((current) => current.filter((id) => mechanismMap.find((point) => point.id === id)?.group !== group));
      return;
    }
    const centroid = groups.find((entry) => entry.group === group);
    setActiveGroup(group);
    if (!centroid) return;
    const nearest = mechanismMap
      .filter((point) => point.group === group)
      .map((point) => ({ point, distance: Math.hypot(px(point) - centroid.x, py(point) - centroid.y) }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, MAX_PINS)
      .map((entry) => entry.point.id);
    setPinned(nearest);
  }

  function onSvgClick(event: React.MouseEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const vx = ((event.clientX - rect.left) / rect.width) * W;
    const vy = ((event.clientY - rect.top) / rect.height) * H;
    let best: MechanismMapPoint | null = null;
    let bestDistance = Infinity;
    for (const point of mechanismMap) {
      const distance = Math.hypot(px(point) - vx, py(point) - vy);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = point;
      }
    }
    if (best && bestDistance <= 14) toggle(best.id);
  }

  const pins: MechanismPin[] = pinned
    .map((id) => mechanismMap.find((point) => point.id === id))
    .filter((point): point is MechanismMapPoint => Boolean(point))
    .map((point) => ({ id: point.id, label: point.label }));

  const activeEntry = activeGroup ? groups.find((entry) => entry.group === activeGroup) : undefined;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ color: "var(--deep-slate, #44546a)", fontSize: 12 }}>{pinned.length}/{MAX_PINS} pinned{activeGroup ? ` · ${activeGroup}` : ""}</span>
        <span style={{ display: "flex", gap: 8 }}>
          <button type="button" className="text-button" disabled={!pinned.length && !activeGroup} onClick={() => { setPinned([]); setActiveGroup(null); }}>Clear</button>
          <button type="button" className="primary-button" disabled={!pins.length || disabled} onClick={() => onCombinePins(pins)}><MdPushPin size={14} /> Combine pinned</button>
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Mechanism map grouped by field. Click a labeled group or legend entry to select it, or click points to pin concepts."
        onClick={onSvgClick}
        style={{ display: "block", width: "100%", height: "auto", borderRadius: 14, background: "linear-gradient(180deg,#fbf8f1,#f3eee1)", cursor: "crosshair" }}
      >
        <defs>
          {groups.map((entry) => (
            <radialGradient key={entry.group} id={`mm-${slug(entry.group)}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={entry.color} stopOpacity={activeGroup && activeGroup !== entry.group ? 0.08 : 0.32} />
              <stop offset="100%" stopColor={entry.color} stopOpacity={0} />
            </radialGradient>
          ))}
        </defs>
        {groups.map((entry) => (
          <ellipse key={entry.group} cx={entry.x} cy={entry.y} rx={72} ry={46} fill={`url(#mm-${slug(entry.group)})`} />
        ))}
        {mechanismMap.map((point) => {
          const isPinned = pinned.includes(point.id);
          const pinIndex = pinned.indexOf(point.id);
          const dimmed = Boolean(activeGroup && activeGroup !== point.group && !isPinned);
          return (
            <g key={point.id}>
              <circle
                cx={px(point)}
                cy={py(point)}
                r={isPinned ? 4.2 : 2.3}
                fill={isPinned ? "#ffffff" : colorFor.get(point.group) ?? "#8b98a9"}
                fillOpacity={isPinned ? 1 : dimmed ? 0.18 : 0.85}
                stroke={isPinned ? "#14181d" : "none"}
                strokeWidth={isPinned ? 2 : 0}
                style={{ cursor: "pointer" }}
                onClick={(event) => { event.stopPropagation(); toggle(point.id); }}
                onMouseEnter={() => setHovered(point)}
                onMouseLeave={() => setHovered(null)}
              >
                <title>{`${point.label} · ${point.group}`}</title>
              </circle>
              {isPinned && <text x={px(point) + 6} y={py(point) - 5} fontSize={9} fill="#14181d" style={{ fontFamily: "var(--font-mono)" }}>{pinIndex + 1}</text>}
            </g>
          );
        })}
        {groups.map((entry) => (
          <text
            key={entry.group}
            x={Math.max(36, Math.min(W - 36, entry.x))}
            y={Math.max(14, Math.min(H - 10, entry.y - 10))}
            textAnchor="middle"
            fontSize={9}
            fontWeight={700}
            letterSpacing="0.04em"
            fill="#2b3644"
            stroke="#fbf8f1"
            strokeWidth={3}
            style={{ paintOrder: "stroke", cursor: "pointer", opacity: activeGroup && activeGroup !== entry.group ? 0.45 : 1 }}
            onClick={(event) => { event.stopPropagation(); selectGroup(entry.group); }}
          >
            <title>{entry.group}</title>
            {GROUP_SHORT_LABELS[entry.group] ?? entry.group}
          </text>
        ))}
      </svg>
      <div aria-live="polite" style={{ minHeight: 34, marginTop: 6, color: "var(--deep-slate, #44546a)", fontSize: 12, lineHeight: 1.5 }}>
        {hovered
          ? `${hovered.label} · ${hovered.group}`
          : activeEntry
            ? `${activeEntry.group} selected — ${activeEntry.count} concepts, nearest ${pins.length} pinned. Click the group again to clear it.`
            : pinned.length
              ? `Pinned: ${pins.map((pin) => pin.label).join(" + ")}`
              : "Select a labeled group to pin its central concepts, or click individual points to pin up to 7."}
      </div>
      {!!pins.length && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
          {pins.map((pin, index) => (
            <button key={pin.id} type="button" className="outline-button" style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }} onClick={() => toggle(pin.id)} aria-label={`Remove pin ${pin.label}`}>
              {index + 1}. {pin.label} <MdClose size={12} />
            </button>
          ))}
        </div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
        {groups.map((entry) => (
          <button
            key={entry.group}
            type="button"
            className="outline-button"
            style={{
              minHeight: 28, padding: "2px 9px", fontSize: 11, display: "inline-flex", alignItems: "center", gap: 5,
              background: activeGroup === entry.group ? "#ffffff" : undefined,
              borderColor: activeGroup === entry.group ? "#14181d" : undefined,
            }}
            aria-pressed={activeGroup === entry.group}
            onClick={() => selectGroup(entry.group)}
          >
            <span style={{ width: 9, height: 9, borderRadius: 99, background: entry.color, display: "inline-block" }} />
            {entry.group} ({entry.count})
          </button>
        ))}
      </div>
    </div>
  );
}
