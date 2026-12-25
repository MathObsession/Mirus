"use client";

import { useMemo, useState } from "react";
import { MdClose, MdShuffle } from "react-icons/md";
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

const W = 300;
const H = 170;
const PAD = 8;
const CELL_SIZE = 18;

function px(point: MechanismMapPoint) {
  return PAD + (point.x / 100) * (W - 2 * PAD);
}

function py(point: MechanismMapPoint) {
  return PAD + (point.y / 100) * (H - 2 * PAD);
}

export default function MechanismMap({ onCombinePins, disabled }: { onCombinePins: (pins: MechanismPin[]) => void; disabled?: boolean }) {
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [hovered, setHovered] = useState<MechanismMapPoint | null>(null);

  const groups = useMemo(() => {
    const present = [...new Set(mechanismMap.map((point) => point.group))];
    const ordered = [...GROUP_ORDER.filter((group) => present.includes(group)), ...present.filter((group) => !GROUP_ORDER.includes(group)).sort()];
    return ordered.map((group, index) => {
      const points = mechanismMap.filter((point) => point.group === group);
      const xs = points.map((point) => px(point));
      const ys = points.map((point) => py(point));
      return {
        group,
        count: points.length,
        color: GROUP_PALETTE[index % GROUP_PALETTE.length],
        x: points.reduce((sum, point) => sum + px(point), 0) / points.length,
        y: points.reduce((sum, point) => sum + py(point), 0) / points.length,
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
      };
    });
  }, []);

  const colorFor = useMemo(() => new Map(groups.map((entry) => [entry.group, entry.color])), [groups]);

  // Keep one representative dot per grid cell (closest to the cell center) so
  // the map shows fewer, larger, evenly spaced markers instead of dense clutter.
  const displayedPoints = useMemo(() => {
    const cells = new Map<string, MechanismMapPoint>();
    for (const point of mechanismMap) {
      const col = Math.floor(px(point) / CELL_SIZE);
      const row = Math.floor(py(point) / CELL_SIZE);
      const key = `${col}:${row}`;
      const existing = cells.get(key);
      if (!existing) {
        cells.set(key, point);
        continue;
      }
      const centerX = (col + 0.5) * CELL_SIZE;
      const centerY = (row + 0.5) * CELL_SIZE;
      const dNew = Math.hypot(px(point) - centerX, py(point) - centerY);
      const dOld = Math.hypot(px(existing) - centerX, py(existing) - centerY);
      if (dNew < dOld) cells.set(key, point);
    }
    return [...cells.values()];
  }, []);

  function toggleGroup(group: string) {
    setSelectedGroups((current) => (current.includes(group) ? current.filter((item) => item !== group) : [...current, group]));
  }

  function generate() {
    const sampled = selectedGroups.flatMap((group) => {
      const points = mechanismMap.filter((point) => point.group === group);
      if (!points.length) return [];
      const picked = points[Math.floor(Math.random() * points.length)];
      return [{ id: picked.id, label: picked.label }];
    });
    if (sampled.length) onCombinePins(sampled);
  }

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ color: "var(--deep-slate, #44546a)", fontSize: 12 }}>{selectedGroups.length} field{selectedGroups.length === 1 ? "" : "s"} selected</span>
        <span style={{ display: "flex", gap: 8 }}>
          <button type="button" className="text-button" disabled={!selectedGroups.length} onClick={() => setSelectedGroups([])}>Clear</button>
          <button type="button" className="primary-button" disabled={!selectedGroups.length || disabled} onClick={generate}><MdShuffle size={14} /> Generate from selected</button>
        </span>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Mechanism map grouped by field. Click a labeled field to select ideas from it."
        style={{ display: "block", width: "100%", height: "auto", borderRadius: 14, background: "#fbf8f1", border: "1px solid #e7dfcf" }}
      >
        {groups.filter((entry) => selectedGroups.includes(entry.group)).map((entry) => (
          <ellipse
            key={entry.group}
            cx={(entry.minX + entry.maxX) / 2}
            cy={(entry.minY + entry.maxY) / 2}
            rx={(entry.maxX - entry.minX) / 2 + 12}
            ry={(entry.maxY - entry.minY) / 2 + 12}
            fill="none"
            stroke={entry.color}
            strokeWidth={1.2}
            strokeDasharray="4 3"
            opacity={0.85}
          />
        ))}
        {displayedPoints.map((point) => {
          const dimmed = selectedGroups.length > 0 && !selectedGroups.includes(point.group);
          return (
            <circle
              key={point.id}
              cx={px(point)}
              cy={py(point)}
              r={3.4}
              fill={colorFor.get(point.group) ?? "#8b98a9"}
              fillOpacity={dimmed ? 0.22 : 0.85}
              onMouseEnter={() => setHovered(point)}
              onMouseLeave={() => setHovered(null)}
            >
              <title>{`${point.label} · ${point.group}`}</title>
            </circle>
          );
        })}
        {groups.map((entry) => (
          <text
            key={entry.group}
            x={Math.max(36, Math.min(W - 36, entry.x))}
            y={Math.max(14, Math.min(H - 10, entry.y - 10))}
            textAnchor="middle"
            fontSize={9.5}
            fontWeight={selectedGroups.includes(entry.group) ? 700 : 600}
            letterSpacing="0.03em"
            fill={selectedGroups.includes(entry.group) ? "#14181d" : "#4a5869"}
            style={{ cursor: "pointer" }}
            onClick={() => toggleGroup(entry.group)}
          >
            <title>{entry.group}</title>
            {GROUP_SHORT_LABELS[entry.group] ?? entry.group}
          </text>
        ))}
      </svg>
      <div aria-live="polite" style={{ minHeight: 34, marginTop: 6, color: "var(--deep-slate, #44546a)", fontSize: 12, lineHeight: 1.5 }}>
        {hovered
          ? `${hovered.label} · ${hovered.group}`
          : selectedGroups.length
            ? `Selected: ${selectedGroups.join(" · ")}. Generate randomly picks 1 idea from each.`
            : "Click a labeled field to select it. Generate randomly picks one idea from each selected field."}
      </div>
      {!!selectedGroups.length && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
          {selectedGroups.map((group) => (
            <button key={group} type="button" className="outline-button" style={{ minHeight: 28, padding: "2px 8px", fontSize: 11 }} onClick={() => toggleGroup(group)} aria-label={`Remove field ${group}`}>
              {group} <MdClose size={12} />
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
              background: selectedGroups.includes(entry.group) ? "#ffffff" : undefined,
              borderColor: selectedGroups.includes(entry.group) ? "#14181d" : undefined,
            }}
            aria-pressed={selectedGroups.includes(entry.group)}
            onClick={() => toggleGroup(entry.group)}
          >
            <span style={{ width: 9, height: 9, borderRadius: 99, background: entry.color, display: "inline-block" }} />
            {entry.group} ({entry.count})
          </button>
        ))}
      </div>
    </div>
  );
}
