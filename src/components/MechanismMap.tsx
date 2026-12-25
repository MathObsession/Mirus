"use client";

import { useMemo, useState } from "react";
import { MdClose, MdShuffle } from "react-icons/md";
import dynamic from "next/dynamic";
import { mechanismMap, type MechanismMapPoint } from "@/data/mechanismMap";

export type MechanismPin = { id: number; label: string };

const MechanismScene3D = dynamic(() => import("./MechanismScene3D"), {
  ssr: false,
  loading: () => (
    <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--deep-slate, #44546a)", fontSize: 12 }}>
      Loading 3D map…
    </div>
  ),
});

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

function scenePosition(point: MechanismMapPoint): [number, number, number] {
  return [(point.x - 50) * 2, (50 - point.y) * 2, (point.z - 50) * 2];
}

export default function MechanismMap({ onCombinePins, disabled }: { onCombinePins: (pins: MechanismPin[]) => void; disabled?: boolean }) {
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [hovered, setHovered] = useState<MechanismMapPoint | null>(null);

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

  const groups = useMemo(() => {
    const present = [...new Set(mechanismMap.map((point) => point.group))];
    const ordered = [...GROUP_ORDER.filter((group) => present.includes(group)), ...present.filter((group) => !GROUP_ORDER.includes(group)).sort()];
    return ordered.map((group, index) => {
      const allPoints = mechanismMap.filter((point) => point.group === group);
      const visible = displayedPoints.filter((point) => point.group === group);
      const basis = visible.length ? visible : allPoints;
      const positions = basis.map((point) => scenePosition(point));
      const centroid = positions.reduce(
        (acc, pos) => [acc[0] + pos[0], acc[1] + pos[1], acc[2] + pos[2]] as [number, number, number],
        [0, 0, 0] as [number, number, number],
      );
      const x = centroid[0] / positions.length;
      const y = centroid[1] / positions.length;
      const z = centroid[2] / positions.length;
      const radius = Math.max(...positions.map((pos) => Math.hypot(pos[0] - x, pos[1] - y, pos[2] - z))) + 6;
      return {
        group,
        count: allPoints.length,
        color: GROUP_PALETTE[index % GROUP_PALETTE.length],
        shortLabel: GROUP_SHORT_LABELS[group] ?? group,
        x,
        y,
        z,
        radius,
      };
    });
  }, [displayedPoints]);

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
      <div style={{ position: "relative", width: "100%", aspectRatio: "300 / 170", borderRadius: 14, background: "#fbf8f1", border: "1px solid #e7dfcf", overflow: "hidden" }}>
        <MechanismScene3D points={displayedPoints} groups={groups} selectedGroups={selectedGroups} onToggleGroup={toggleGroup} onHover={setHovered} />
      </div>
      <div style={{ marginTop: 6, color: "var(--deep-slate, #44546a)", fontSize: 12 }}>
        Drag to orbit · scroll to zoom
      </div>
      <div aria-live="polite" style={{ minHeight: 34, marginTop: 2, color: "var(--deep-slate, #44546a)", fontSize: 12, lineHeight: 1.5 }}>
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
