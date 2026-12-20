"use client";

import { ContactShadows, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

function Helix({
  radius,
  phase,
  color,
}: {
  radius: number;
  phase: number;
  color: string;
}) {
  const geometry = useMemo(() => {
    const points = Array.from({ length: 120 }, (_, index) => {
      const t = index / 119;
      const angle = t * Math.PI * 10 + phase;
      return new THREE.Vector3(
        -2.5 + t * 5,
        Math.cos(angle) * radius,
        Math.sin(angle) * radius,
      );
    });
    return new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(points),
      120,
      0.025,
      5,
      false,
    );
  }, [phase, radius]);

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial color={color} roughness={0.72} metalness={0.08} />
    </mesh>
  );
}

function HarnessModel() {
  const group = useRef<THREE.Group>(null);

  useFrame((state, delta) => {
    if (!group.current) return;
    group.current.rotation.y += delta * 0.08;
    group.current.rotation.z = Math.sin(state.clock.elapsedTime * 0.3) * 0.04;
  });

  const wires = [
    { y: 0.12, z: 0.11, color: "#e14c27" },
    { y: -0.12, z: 0.1, color: "#f1b52b" },
    { y: 0.11, z: -0.12, color: "#3a74a6" },
    { y: -0.1, z: -0.12, color: "#32322f" },
    { y: 0, z: 0, color: "#d9d4c8" },
  ];

  return (
    <group ref={group} rotation={[-0.15, -0.2, -0.12]}>
      {wires.map((wire) => (
        <mesh
          key={wire.color}
          position={[0, wire.y, wire.z]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[0.085, 0.085, 5.5, 18]} />
          <meshStandardMaterial color={wire.color} roughness={0.48} />
        </mesh>
      ))}
      {Array.from({ length: 13 }, (_, index) => (
        <Helix
          key={`a-${index}`}
          radius={0.42}
          phase={(index / 13) * Math.PI * 2}
          color={index % 3 === 0 ? "#5d5e59" : "#242522"}
        />
      ))}
      {Array.from({ length: 13 }, (_, index) => (
        <group key={`b-${index}`} scale={[1, 1, -1]}>
          <Helix
            radius={0.44}
            phase={(index / 13) * Math.PI * 2}
            color={index % 4 === 0 ? "#777871" : "#30312d"}
          />
        </group>
      ))}
    </group>
  );
}

export function HarnessScene() {
  return (
    <div className="scene-canvas" aria-hidden="true">
      <Canvas
        camera={{ position: [0.8, 1.2, 6.8], fov: 38 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      >
        <color attach="background" args={["#d8d5ca"]} />
        <ambientLight intensity={1.8} />
        <directionalLight position={[4, 5, 4]} intensity={4} color="#fff8e8" />
        <pointLight position={[-4, 1, 3]} intensity={25} color="#ff6428" />
        <HarnessModel />
        <ContactShadows
          position={[0, -1.2, 0]}
          opacity={0.28}
          scale={8}
          blur={2.5}
          far={4}
        />
        <OrbitControls
          enablePan={false}
          enableZoom={false}
          minPolarAngle={Math.PI / 3}
          maxPolarAngle={(Math.PI * 2) / 3}
        />
      </Canvas>
    </div>
  );
}
