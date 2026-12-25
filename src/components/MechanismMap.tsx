"use client";

import { useMemo } from "react";
import { MdClose } from "react-icons/md";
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

function scenePosition(point: MechanismMapPoint): [number, number, number] {
  return [(point.x - 50) * 2, (50 - point.y) * 2, (point.z - 50) * 2];
}

export default function MechanismMap({ selectedGroups, onToggleGroup, onClearGroups, disabled, layoutSeed }: { selectedGroups: string[]; onToggleGroup: (group: string) => void; onClearGroups: () => void; disabled?: boolean; layoutSeed: number }) {

  const groups = useMemo(() => {
    const present = [...new Set(mechanismMap.map((point) => point.group))];
    const ordered = [...GROUP_ORDER.filter((group) => present.includes(group)), ...present.filter((group) => !GROUP_ORDER.includes(group)).sort()];
    let seedState = (layoutSeed >>> 0) || 1;
    const rand = () => {
      seedState = (seedState * 1664525 + 1013904223) >>> 0;
      return seedState / 4294967296;
    };
    const angle = rand() * Math.PI * 2;
    const flipX = rand() < 0.5 ? -1 : 1;
    const paletteOffset = Math.floor(rand() * GROUP_PALETTE.length);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const base = ordered.map((group, index) => {
      const points = mechanismMap.filter((point) => point.group === group);
      const positions = points.map((point) => scenePosition(point));
      const centroid = positions.reduce(
        (acc, pos) => [acc[0] + pos[0], acc[1] + pos[1], acc[2] + pos[2]] as [number, number, number],
        [0, 0, 0] as [number, number, number],
      );
      const x = centroid[0] / positions.length;
      const y = centroid[1] / positions.length;
      const z = centroid[2] / positions.length;
      const xs = positions.map((pos) => pos[0]);
      const ys = positions.map((pos) => pos[1]);
      return {
        group,
        count: points.length,
        color: GROUP_PALETTE[(index + paletteOffset) % GROUP_PALETTE.length],
        shortLabel: GROUP_SHORT_LABELS[group] ?? group,
        x,
        y,
        z,
        ox: x,
        oy: y,
        oz: z,
        rx: (Math.max(...xs) - Math.min(...xs)) / 2 + 10,
        ry: (Math.max(...ys) - Math.min(...ys)) / 2 + 10,
      };
    });
    // Spread anchors far apart: expand from the center, then relax overlaps
    // to a minimum separation while springing back toward the original layout.
    const anchors = base.map((entry) => {
      const rx = entry.x * 2.4 * flipX;
      const ry = entry.y * 2.2;
      const x = rx * cos - ry * sin;
      const y = rx * sin + ry * cos;
      return { x, y, ox: x, oy: y };
    });
    for (let iter = 0; iter < 240; iter += 1) {
      for (let i = 0; i < anchors.length; i += 1) {
        for (let j = i + 1; j < anchors.length; j += 1) {
          const dx = anchors[j].x - anchors[i].x;
          const dy = anchors[j].y - anchors[i].y;
          const distance = Math.hypot(dx, dy);
          if (distance >= 115) continue;
          if (distance < 0.01) {
            anchors[j].x += 12;
            anchors[j].y += 9;
            continue;
          }
          const push = ((115 - distance) / 2) * 0.5;
          const ux = dx / distance;
          const uy = dy / distance;
          anchors[i].x -= ux * push;
          anchors[i].y -= uy * push;
          anchors[j].x += ux * push;
          anchors[j].y += uy * push;
        }
      }
      for (const anchor of anchors) {
        anchor.x += (anchor.ox - anchor.x) * 0.02;
        anchor.y += (anchor.oy - anchor.y) * 0.02;
        anchor.x = Math.max(-240, Math.min(240, anchor.x));
        anchor.y = Math.max(-155, Math.min(155, anchor.y));
      }
    }
    return base.map((entry, index) => ({ ...entry, x: anchors[index].x, y: anchors[index].y, z: entry.z * 1.5 }));
  }, [layoutSeed]);

  // Every idea in a field, positioned around that field's anchor: within-field
  // X/Y compressed so clusters stay tight under their label, Z kept wide so
  // orbiting reveals real depth between dots.
  const scatterPoints = useMemo(() => {
    const byGroup = new Map(groups.map((entry) => [entry.group, entry]));
    return mechanismMap.flatMap((point) => {
      const anchor = byGroup.get(point.group);
      if (!anchor) return [];
      const [ox, oy, oz] = scenePosition(point);
      return [{
        id: point.id,
        label: point.label,
        group: point.group,
        x: anchor.x + (ox - anchor.ox) * 0.5,
        y: anchor.y - 18 + (oy - anchor.oy) * 0.5,
        z: anchor.z + (oz - anchor.oz) * 0.9,
      }];
    });
  }, [groups]);

  function toggleGroup(group: string) {
    if (disabled) return;
    onToggleGroup(group);
  }

  return (
    <div>
      {!!selectedGroups.length && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
          <button type="button" className="text-button" disabled={disabled} onClick={onClearGroups}>Clear</button>
        </div>
      )}
      <div style={{ position: "relative", width: "100%", aspectRatio: "300 / 170", borderRadius: 14, background: "#0b0b0d", border: "1px solid #26262e", overflow: "hidden" }}>
        <MechanismScene3D points={scatterPoints} groups={groups} selectedGroups={selectedGroups} onToggleGroup={toggleGroup} />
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
    </div>
  );
}
