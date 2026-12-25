"use client";

import { useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import type { MechanismMapPoint } from "@/data/mechanismMap";

export type SceneGroup = {
  group: string;
  count: number;
  color: string;
  shortLabel: string;
  x: number;
  y: number;
  z: number;
  radius: number;
};

type Props = {
  points: MechanismMapPoint[];
  groups: SceneGroup[];
  selectedGroups: string[];
  onToggleGroup: (group: string) => void;
  onHover: (point: MechanismMapPoint | null) => void;
};

function scenePosition(point: MechanismMapPoint): [number, number, number] {
  return [(point.x - 50) * 2, (50 - point.y) * 2, (point.z - 50) * 2];
}

export default function MechanismScene3D({ points, groups, selectedGroups, onToggleGroup, onHover }: Props) {
  const colorFor = useMemo(() => new Map(groups.map((entry) => [entry.group, entry.color])), [groups]);
  const selected = groups.filter((entry) => selectedGroups.includes(entry.group));

  return (
    <Canvas
      camera={{ position: [0, 40, 290], fov: 42, near: 1, far: 900 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      style={{ position: "absolute", inset: 0 }}
    >
      <ambientLight intensity={1.15} />
      <directionalLight position={[40, 60, 80]} intensity={1.1} />
      {selected.map((entry) => (
        <mesh key={entry.group} position={[entry.x, entry.y, entry.z]}>
          <sphereGeometry args={[entry.radius, 24, 16]} />
          <meshBasicMaterial color={entry.color} transparent opacity={0.07} depthWrite={false} />
        </mesh>
      ))}
      {points.map((point) => {
        const dimmed = selectedGroups.length > 0 && !selectedGroups.includes(point.group);
        return (
          <mesh
            key={point.id}
            position={scenePosition(point)}
            onPointerOver={(event) => { event.stopPropagation(); onHover(point); }}
            onPointerOut={() => onHover(null)}
          >
            <sphereGeometry args={[2.2, 20, 20]} />
            <meshStandardMaterial color={dimmed ? "#ddd6c6" : colorFor.get(point.group) ?? "#8b98a9"} roughness={0.35} metalness={0} />
          </mesh>
        );
      })}
      {groups.map((entry) => (
        <Html
          key={entry.group}
          position={[entry.x, entry.y + entry.radius * 0.55 + 6, entry.z]}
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
