"use client";

import { ContactShadows, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { ProductVisual } from "@/data/catalog";

function Sleeve({
  color,
  radius = 0.65,
  wire = false,
}: {
  color: string;
  radius?: number;
  wire?: boolean;
}) {
  const group = useRef<THREE.Group>(null);
  useFrame((state, delta) => {
    if (!group.current) return;
    group.current.rotation.y += delta * 0.12;
    group.current.position.y = Math.sin(state.clock.elapsedTime * 0.7) * 0.04;
  });

  const ribs = useMemo(
    () =>
      Array.from({ length: 32 }, (_, index) => ({
        x: -2.3 + index * 0.15,
        rotation: (index % 2 ? 1 : -1) * 0.5,
      })),
    [],
  );

  return (
    <group ref={group} rotation={[-0.1, 0.35, -0.12]}>
      <mesh rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[radius, radius, 4.7, 36, 1, true]} />
        <meshStandardMaterial
          color={color}
          roughness={wire ? 0.35 : 0.68}
          metalness={wire ? 0.55 : 0.05}
          side={THREE.DoubleSide}
        />
      </mesh>
      {ribs.map((rib, index) => (
        <mesh
          key={rib.x}
          position={[rib.x, 0, 0]}
          rotation={[Math.PI / 2, rib.rotation, Math.PI / 2]}
        >
          <torusGeometry args={[radius + 0.018, 0.025, 5, 22]} />
          <meshStandardMaterial
            color={index % 5 === 0 ? "#e9a12a" : color}
            roughness={0.55}
            metalness={wire ? 0.7 : 0.05}
          />
        </mesh>
      ))}
    </group>
  );
}

function ThermalModel() {
  return (
    <group rotation={[-0.1, 0.35, -0.1]}>
      <mesh>
        <boxGeometry args={[4.8, 0.42, 0.9]} />
        <meshStandardMaterial color="#d58c28" metalness={0.72} roughness={0.3} />
      </mesh>
      <Sleeve color="#e9571e" radius={0.76} />
      <pointLight position={[2.2, 0, 1.5]} color="#ff2b10" intensity={38} />
      <pointLight position={[-2, 0, 1.2]} color="#3f7fea" intensity={24} />
    </group>
  );
}

function ClosureModel() {
  const top = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (top.current) {
      top.current.rotation.x = -0.45 + Math.sin(state.clock.elapsedTime) * 0.2;
    }
  });
  return (
    <group rotation={[0, 0.4, -0.12]}>
      {[-0.14, 0.14].map((z, index) => (
        <mesh key={z} position={[0, index ? -0.12 : 0.12, z]} rotation={[0, 0, Math.PI / 2]}>
          <cylinderGeometry args={[0.12, 0.12, 4.4, 18]} />
          <meshStandardMaterial color={index ? "#e45826" : "#2d6c9b"} />
        </mesh>
      ))}
      <mesh ref={top} position={[0, 0.24, 0]} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry
          args={[0.67, 0.67, 4.6, 32, 1, true, 0.3, Math.PI * 1.55]}
        />
        <meshStandardMaterial color="#252623" roughness={0.74} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

function ImpactModel() {
  const block = useRef<THREE.Mesh>(null);
  useFrame((state) => {
    if (block.current) {
      block.current.position.y = 1.5 + Math.abs(Math.sin(state.clock.elapsedTime * 0.9)) * 0.7;
    }
  });
  return (
    <group>
      <Sleeve color="#46535b" radius={0.7} />
      <mesh ref={block} position={[0, 1.5, 0]} rotation={[0.2, 0.3, 0.15]}>
        <dodecahedronGeometry args={[0.55, 0]} />
        <meshStandardMaterial color="#e45d22" roughness={0.65} />
      </mesh>
    </group>
  );
}

function EmiModel() {
  const waves = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (waves.current) {
      waves.current.position.x = ((state.clock.elapsedTime * 0.5) % 2) - 1;
    }
  });
  return (
    <group>
      <Sleeve color="#d9531f" wire />
      <group ref={waves} position={[-1, 0, 0]}>
        {[1.1, 1.45, 1.8].map((radius) => (
          <mesh key={radius} rotation={[0, Math.PI / 2, 0]} position={[0, 0, 0]}>
            <torusGeometry args={[radius, 0.025, 5, 32, Math.PI]} />
            <meshBasicMaterial color="#7168db" transparent opacity={0.7} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function Model({ visual }: { visual: ProductVisual }) {
  if (visual === "thermal") return <ThermalModel />;
  if (visual === "closure") return <ClosureModel />;
  if (visual === "impact") return <ImpactModel />;
  if (visual === "emi") return <EmiModel />;
  return <Sleeve color="#272825" />;
}

export function ProductScene({ visual }: { visual: ProductVisual }) {
  return (
    <div className="scene-canvas" aria-hidden="true">
      <Canvas camera={{ position: [0.6, 1.2, 6.6], fov: 39 }} dpr={[1, 1.5]}>
        <color attach="background" args={["#d9d6cc"]} />
        <ambientLight intensity={1.7} />
        <directionalLight position={[5, 5, 4]} intensity={4.2} />
        <pointLight position={[-4, 1, 3]} intensity={20} color="#ff8b55" />
        <Model visual={visual} />
        <ContactShadows
          position={[0, -1.25, 0]}
          scale={8}
          opacity={0.28}
          blur={2}
        />
        <OrbitControls enablePan={false} minDistance={4.5} maxDistance={8} />
      </Canvas>
    </div>
  );
}
