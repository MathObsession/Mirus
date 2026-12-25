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

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function cloudPuffs(groupIndex: number, width: number) {
  const rand = seededRandom(groupIndex * 101 + 7);
  const puffs: { offset: [number, number, number]; r: number }[] = [];
  const baseCount = 5;
  for (let i = 0; i < baseCount; i += 1) {
    const t = i / (baseCount - 1) - 0.5;
    puffs.push({ offset: [t * width, 2 + (1 - Math.abs(t) * 2) * 4 + rand() * 2, (rand() - 0.5) * 10], r: 9 + rand() * 3 });
  }
  for (let i = 0; i < 3; i += 1) {
    const t = i === 1 ? 0 : (i === 0 ? -0.22 : 0.22);
    puffs.push({ offset: [t * width, 11 + rand() * 3, (rand() - 0.5) * 8], r: 7 + rand() * 2.5 });
  }
  puffs.push({ offset: [-width * 0.46, 5, (rand() - 0.5) * 8], r: 6.5 });
  puffs.push({ offset: [width * 0.46, 6, (rand() - 0.5) * 8], r: 7 });
  return puffs;
}

function cloudColor(base: string, selected: boolean, dimmed: boolean) {
  const color = new THREE.Color(base);
  if (dimmed) color.lerp(new THREE.Color("#232c47"), 0.75);
  else color.lerp(new THREE.Color("#ffffff"), selected ? 0.35 : 0.55);
  return `#${color.getHexString()}`;
}

export default function MechanismScene3D({ groups, selectedGroups, onToggleGroup }: Props) {
  return (
    <Canvas
      camera={{ position: [0, 40, 340], fov: 42, near: 1, far: 1100 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true }}
      style={{ position: "absolute", inset: 0 }}
    >
      <ambientLight intensity={0.95} />
      <directionalLight position={[30, 50, 70]} intensity={1.15} />
      {/* One proper opaque cloud under each label; nothing else in the scene. */}
      {groups.map((entry, index) => {
        const isSelected = selectedGroups.includes(entry.group);
        const dimmed = selectedGroups.length > 0 && !isSelected;
        const width = Math.max(18, Math.min(44, entry.rx * 0.85));
        return (
          <group key={entry.group} position={[entry.x * 1.5, entry.y * 1.5 - 6, entry.z * 1.3]}>
            {cloudPuffs(index, width).map((puff, puffIndex) => (
              <mesh key={puffIndex} position={puff.offset}>
                <sphereGeometry args={[puff.r, 20, 20]} />
                <meshStandardMaterial color={cloudColor(entry.color, isSelected, dimmed)} roughness={0.95} metalness={0} />
              </mesh>
            ))}
          </group>
        );
      })}
      {groups.map((entry) => (
        <Html
          key={entry.group}
          position={[entry.x * 1.5 - entry.rx * 0.3, entry.y * 1.5 + entry.ry * 0.55 + 12, entry.z * 1.3]}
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
      <OrbitControls makeDefault enablePan={false} enableDamping dampingFactor={0.08} rotateSpeed={0.6} minDistance={140} maxDistance={520} />
    </Canvas>
  );
}
