"use client";

import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";

export type SceneGroup = {
  group: string;
  count: number;
  color: string;
  shortLabel: string;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
};

type Props = {
  groups: SceneGroup[];
  selectedGroups: string[];
  onToggleGroup: (group: string) => void;
};

export default function MechanismScene3D({ groups, selectedGroups, onToggleGroup }: Props) {
  return (
    <Canvas
      camera={{ position: [0, 40, 290], fov: 42, near: 1, far: 900 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      style={{ position: "absolute", inset: 0 }}
    >
      {/* Labels only — no dots, clouds, outlines, or fills. */}
      {groups.map((entry) => (
        <Html
          key={entry.group}
          position={[entry.x, entry.y + 10, entry.z]}
          center
          distanceFactor={220}
          zIndexRange={[20, 0]}
        >
          <button
            type="button"
            onClick={() => onToggleGroup(entry.group)}
            aria-pressed={selectedGroups.includes(entry.group)}
            style={{
              background: "transparent",
              border: "none",
              padding: "2px 4px",
              cursor: "pointer",
              fontFamily: "inherit",
              fontSize: selectedGroups.includes(entry.group) ? 15 : 14,
              fontWeight: selectedGroups.includes(entry.group) ? 700 : 600,
              letterSpacing: "0.03em",
              color: selectedGroups.includes(entry.group) ? "#14181d" : "#4a5869",
              textShadow: "0 1px 6px #fbf8f1, 0 0 2px #fbf8f1",
              whiteSpace: "nowrap",
            }}
          >
            {entry.shortLabel}
          </button>
        </Html>
      ))}
      <OrbitControls makeDefault enablePan={false} enableDamping dampingFactor={0.08} rotateSpeed={0.6} minDistance={140} maxDistance={420} />
    </Canvas>
  );
}
