"use client";

import { useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, OrbitControls } from "@react-three/drei";
import * as THREE from "three";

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

type ScenePoint = { id: number; label: string; group: string; x: number; y: number; z: number };

type Props = {
  points: ScenePoint[];
  groups: SceneGroup[];
  selectedGroups: string[];
  onToggleGroup: (group: string) => void;
  onHover: (point: ScenePoint | null) => void;
};

// One small dot below each label; no clouds or other geometry.

function cloudColor(base: string, selected: boolean, dimmed: boolean) {
  const color = new THREE.Color(base);
  if (dimmed) color.lerp(new THREE.Color("#8a97ad"), 0.7);
  else color.lerp(new THREE.Color("#ffffff"), selected ? 0.35 : 0.55);
  return `#${color.getHexString()}`;
}

// Seeded per point so every marker is a differently shaped organic pebble
// (non-uniform scale + rotation) that stays identical between renders.
function organicShape(id: number): { scale: [number, number, number]; rotation: [number, number, number] } {
  let state = (id * 2654435761 + 97) >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  return {
    scale: [0.75 + rand() * 0.7, 0.62 + rand() * 0.55, 0.75 + rand() * 0.7],
    rotation: [rand() * Math.PI, rand() * Math.PI, rand() * Math.PI],
  };
}

export default function MechanismScene3D({ points, groups, selectedGroups, onToggleGroup, onHover }: Props) {
  const colorFor = useMemo(() => new Map(groups.map((entry) => [entry.group, entry.color])), [groups]);
  return (
    <Canvas
      camera={{ position: [0, 40, 430], fov: 42, near: 1, far: 1400 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      style={{ position: "absolute", inset: 0 }}
    >
      <ambientLight intensity={0.95} />
      <directionalLight position={[30, 50, 70]} intensity={1.15} />
      {/* One proper opaque cloud under each label; nothing else in the scene. */}
      {points.map((point) => {
        const isSelected = selectedGroups.includes(point.group);
        const dimmed = selectedGroups.length > 0 && !isSelected;
        const shape = organicShape(point.id);
        return (
          <mesh
            key={point.id}
            position={[point.x, point.y, point.z]}
            scale={shape.scale}
            rotation={shape.rotation}
            onClick={(event) => { event.stopPropagation(); onToggleGroup(point.group); }}
            onPointerOver={(event) => { event.stopPropagation(); onHover(point); }}
            onPointerOut={() => onHover(null)}
          >
            <sphereGeometry args={[1.9, 20, 20]} />
            <meshStandardMaterial color={cloudColor(colorFor.get(point.group) ?? "#8b98a9", isSelected, dimmed)} roughness={0.45} metalness={0} />
          </mesh>
        );
      })}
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
              color: selectedGroups.includes(entry.group) ? "#ffffff" : "#b9c6de",
              textShadow: "0 1px 6px rgba(8,12,28,0.9), 0 0 2px rgba(8,12,28,0.9)",
              whiteSpace: "nowrap",
            }}
          >
            {entry.shortLabel}
          </button>
        </Html>
      ))}
      <OrbitControls makeDefault enablePan={false} enableDamping dampingFactor={0.08} rotateSpeed={0.6} minDistance={140} maxDistance={700} />
    </Canvas>
  );
}
