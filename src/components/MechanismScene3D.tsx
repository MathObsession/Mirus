"use client";

import { useEffect, useMemo } from "react";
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

// Each group shares one amoeba-deformed sphere design; points only jitter in size.

function cloudColor(base: string, selected: boolean, dimmed: boolean) {
  const color = new THREE.Color(base);
  if (dimmed) color.lerp(new THREE.Color("#8a97ad"), 0.7);
  else color.lerp(new THREE.Color("#ffffff"), selected ? 0.35 : 0.55);
  return `#${color.getHexString()}`;
}

// One amoeba design per group: a proper sphere gently undulated by low-frequency
// trig noise (seeded per group), so every member of a field shares the same shape.
function amoebaGeometry(seed: number) {
  const geometry = new THREE.SphereGeometry(1.9, 28, 28);
  const positions = geometry.attributes.position as THREE.BufferAttribute;
  const direction = new THREE.Vector3();
  let state = (seed * 2654435761 + 97) >>> 0;
  const rand = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const p1 = rand() * Math.PI * 2;
  const p2 = rand() * Math.PI * 2;
  const p3 = rand() * Math.PI * 2;
  const p4 = rand() * Math.PI * 2;
  const a1 = 0.09 + rand() * 0.05;
  const a2 = 0.04 + rand() * 0.03;
  for (let i = 0; i < positions.count; i += 1) {
    direction.fromBufferAttribute(positions, i).normalize();
    const displacement =
      1 +
      a1 * Math.sin(3 * direction.x + p1) * Math.sin(3 * direction.y + p2) +
      a2 * Math.sin(5 * direction.z + p3) * Math.sin(4 * direction.x + p4) +
      a2 * 0.5 * Math.sin(6 * direction.y + p1) * Math.sin(5 * direction.z + p2);
    const radius = 1.9 * displacement;
    positions.setXYZ(i, direction.x * radius, direction.y * radius, direction.z * radius);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export default function MechanismScene3D({ points, groups, selectedGroups, onToggleGroup, onHover }: Props) {
  const colorFor = useMemo(() => new Map(groups.map((entry) => [entry.group, entry.color])), [groups]);

  const geometryByGroup = useMemo(
    () => new Map(groups.map((entry, index) => [entry.group, amoebaGeometry(index + 1)])),
    [groups],
  );
  const fallbackGeometry = useMemo(() => amoebaGeometry(999), []);

  useEffect(() => () => {
    geometryByGroup.forEach((geometry) => geometry.dispose());
    fallbackGeometry.dispose();
  }, [geometryByGroup, fallbackGeometry]);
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
        const sizeJitter = 0.88 + (Math.abs(Math.sin(point.id * 127.1) * 43758.5453) % 1) * 0.3;
        return (
          <mesh
            key={point.id}
            geometry={geometryByGroup.get(point.group) ?? fallbackGeometry}
            position={[point.x, point.y, point.z]}
            scale={sizeJitter}
            onClick={(event) => { event.stopPropagation(); onToggleGroup(point.group); }}
            onPointerOver={(event) => { event.stopPropagation(); onHover(point); }}
            onPointerOut={() => onHover(null)}
          >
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
