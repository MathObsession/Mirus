"use client";

import type { Blueprint } from "@/lib/types";
import { scoreForDisplay } from "@/lib/scorePresentation";

type Props = { blueprints: Blueprint[]; selectedId: string; beta: number; onSelect: (id: string) => void };

export default function ScatterPlot2D({ blueprints, selectedId, beta, onSelect }: Props) {
  const ranked = [...blueprints].sort((a, b) => {
    const scoreA = (1 - beta) * a.viabilityScore + beta * a.blindSpotScore;
    const scoreB = (1 - beta) * b.viabilityScore + beta * b.blindSpotScore;
    return scoreB - scoreA;
  });
  const points = ranked.slice(0, 36);
  return (
    <div className="plot-wrap">
      <svg className="plot-svg" viewBox="0 0 300 150" role="img" aria-label="Blueprints positioned by Viability Score and Blind-Spot Score">
        {[35, 65, 95, 125].map((y) => <line className="plot-grid" key={`h-${y}`} x1="27" y1={y} x2="290" y2={y} />)}
        {[78, 130, 182, 234].map((x) => <line className="plot-grid" key={`v-${x}`} x1={x} y1="18" x2={x} y2="130" />)}
        <line className="plot-axis" x1="27" y1="130" x2="290" y2="130" />
        <line className="plot-axis" x1="27" y1="18" x2="27" y2="130" />
        {points.map((blueprint, index) => {
          const viability = scoreForDisplay(blueprint.viabilityScore);
          const blindSpot = scoreForDisplay(blueprint.blindSpotScore);
          const x = 34 + viability * 2.47;
          const y = 126 - blindSpot * 1.02;
          return <circle
            key={blueprint.id}
            className={`plot-point${blueprint.id === selectedId ? " active" : ""}`}
            cx={Math.min(284, x + ((index % 4) - 1.5) * 1.6)}
            cy={Math.max(23, y + ((index % 3) - 1) * 1.6)}
            r={blueprint.id === selectedId ? 4.2 : 2.8}
            tabIndex={0}
            role="button"
            aria-label={`${blueprint.title}, Viability ${viability}, Blind-Spot ${blindSpot}`}
            onClick={() => onSelect(blueprint.id)}
            onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(blueprint.id); } }}
          />;
        })}
      </svg>
      <div className="plot-labels"><span>LOW VIABILITY</span><span>VIABILITY SCORE →</span><span>HIGH</span></div>
    </div>
  );
}
