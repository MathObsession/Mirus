"use client";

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

type Props = {
  groups: SceneGroup[];
  selectedGroups: string[];
  onToggleGroup: (group: string) => void;
};

// One small dot below each label; no clouds or other geometry.

function cloudColor(base: string, selected: boolean, dimmed: boolean) {
  const color = new THREE.Color(base);
  if (dimmed) color.lerp(new THREE.Color("#8a97ad"), 0.7);
  else color.lerp(new THREE.Color("#ffffff"), selected ? 0.35 : 0.55);
  return `#${color.getHexString()}`;
}

export default function MechanismScene3D({ groups, selectedGroups, onToggleGroup }: Props) {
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
      {groups.map((entry) => {
        const isSelected = selectedGroups.includes(entry.group);
        const dimmed = selectedGroups.length > 0 && !isSelected;
        return (
          <mesh key={entry.group} position={[entry.x, entry.y - 14, entry.z]}>
            <sphereGeometry args={[3.2, 24, 24]} />
            <meshStandardMaterial color={cloudColor(entry.color, isSelected, dimmed)} roughness={0.45} metalness={0} />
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
