"use client";

import { useMemo, useRef, useState } from "react";
import { MdClose, MdPushPin } from "react-icons/md";
import { mechanismMap, type MechanismMapPoint } from "@/data/mechanismMap";

export type MechanismPin = { id: number; label: string };

const DOMAIN_COLORS: Record<string, string> = {
  "developer-tools": "#5b84b8",
  healthcare: "#c17c5b",
  mathematics: "#8a7bb8",
  cybersecurity: "#5b9a8a",
  finance: "#b89a4a",
  logistics: "#6a9a5b",
  general: "#8b98a9",
};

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

export default function MechanismMap({ onCombinePins, disabled }: { onCombinePins: (pins: MechanismPin[]) => void; disabled?: boolean }) {
  const [pinned, setPinned] = useState<number[]>([]);
  const [hovered, setHovered] = useState<MechanismMapPoint | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const centroids = useMemo(() => {
    const domains = [...new Set(mechanismMap.map((point) => point.domain))].sort();
    return domains.map((domain) => {
      const points = mechanismMap.filter((point) => point.domain === domain);
      return {
        domain,
        count: points.length,
        x: points.reduce((sum, point) => sum + px(point), 0) / points.length,
        y: points.reduce((sum, point) => sum + py(point), 0) / points.length,
      };
    });
  }, []);

  function toggle(id: number) {
    setPinned((current) => (current.includes(id) ? current.filter((item) => item !== id) : current.length < MAX_PINS ? [...current, id] : current));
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

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ color: "var(--deep-slate, #44546a)", fontSize: 12 }}>{pinned.length}/{MAX_PINS} pinned</span>
        <span style={{ display: "flex", gap: 8 }}>
          <button type="button" className="text-button" disabled={!pinned.length} onClick={() => setPinned([])}>Clear</button>
          <button type="button" className="primary-button" disabled={!pins.length || disabled} onClick={() => onCombinePins(pins)}><MdPushPin size={14} /> Combine pinned</button>
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Mechanism map. Click points to pin concepts to combine."
        onClick={onSvgClick}
        style={{ display: "block", width: "100%", height: "auto", borderRadius: 14, background: "linear-gradient(180deg,#fbf8f1,#f3eee1)", cursor: "crosshair" }}
      >
        <defs>
          {centroids.map((centroid) => (
            <radialGradient key={centroid.domain} id={`mm-${centroid.domain}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={DOMAIN_COLORS[centroid.domain] ?? DOMAIN_COLORS.general} stopOpacity={0.32} />
              <stop offset="100%" stopColor={DOMAIN_COLORS[centroid.domain] ?? DOMAIN_COLORS.general} stopOpacity={0} />
            </radialGradient>
          ))}
        </defs>
        {centroids.map((centroid) => (
          <ellipse key={centroid.domain} cx={centroid.x} cy={centroid.y} rx={72} ry={46} fill={`url(#mm-${centroid.domain})`} />
        ))}
        {mechanismMap.map((point) => {
          const isPinned = pinned.includes(point.id);
          const pinIndex = pinned.indexOf(point.id);
          return (
            <g key={point.id}>
              <circle
                cx={px(point)}
                cy={py(point)}
                r={isPinned ? 4.2 : 2.3}
                fill={isPinned ? "#ffffff" : DOMAIN_COLORS[point.domain] ?? DOMAIN_COLORS.general}
                fillOpacity={isPinned ? 1 : 0.85}
                stroke={isPinned ? "#14181d" : "none"}
                strokeWidth={isPinned ? 2 : 0}
                style={{ cursor: "pointer" }}
                onClick={(event) => { event.stopPropagation(); toggle(point.id); }}
                onMouseEnter={() => setHovered(point)}
                onMouseLeave={() => setHovered(null)}
              >
                <title>{`${point.label} · ${point.domain}`}</title>
              </circle>
              {isPinned && <text x={px(point) + 6} y={py(point) - 5} fontSize={9} fill="#14181d" style={{ fontFamily: "var(--font-mono)" }}>{pinIndex + 1}</text>}
            </g>
          );
        })}
      </svg>
      <div aria-live="polite" style={{ minHeight: 34, marginTop: 6, color: "var(--deep-slate, #44546a)", fontSize: 12, lineHeight: 1.5 }}>
        {hovered ? `${hovered.label} · ${hovered.domain}` : pinned.length ? `Pinned: ${pins.map((pin) => pin.label).join(" + ")}` : "Click points — or anywhere near them — to pin up to 7 concepts, then Combine pinned."}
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
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 8, color: "var(--deep-slate, #44546a)", fontSize: 11 }}>
        {centroids.map((centroid) => (
          <span key={centroid.domain} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
            <span style={{ width: 9, height: 9, borderRadius: 99, background: DOMAIN_COLORS[centroid.domain] ?? DOMAIN_COLORS.general, display: "inline-block" }} />
            {centroid.domain} ({centroid.count})
          </span>
        ))}
      </div>
    </div>
  );
}
