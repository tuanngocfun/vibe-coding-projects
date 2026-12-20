"use client";

import { useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { useAnimatedShader } from "@/lib/useAnimatedShader";
import { createThermalShader, createEMIShader } from "@/lib/shaders";

interface ThreatVisualizerProps {
  type: "thermal" | "emi" | "none";
  intensity?: number;
}

function ThreatMesh({ type, intensity = 0.7 }: ThreatVisualizerProps) {
  const meshRef = useRef<THREE.Mesh>(null);

  // Always create shader, even if type is "none"
  const shader = type === "thermal"
    ? createThermalShader()
    : type === "emi"
    ? createEMIShader()
    : createThermalShader(); // Fallback shader

  // Always call the hook (React rules)
  const material = useAnimatedShader(shader, intensity);

  // Gentle rotation
  useFrame((state, delta) => {
    if (meshRef.current) {
      meshRef.current.rotation.y += delta * 0.15;
    }
  });

  // Use fallback rendering if type is "none"
  if (type === "none") {
    return (
      <mesh ref={meshRef}>
        <cylinderGeometry args={[0.3, 0.3, 3, 32]} />
        <meshStandardMaterial color="#e45d22" />
      </mesh>
    );
  }

  return (
    <mesh ref={meshRef} material={material}>
      <cylinderGeometry args={[0.3, 0.3, 3, 32]} />
    </mesh>
  );
}

export function ThreatScene({ type = "none", intensity = 0.7 }: ThreatVisualizerProps) {
  return (
    <div className="scene-canvas">
      <Canvas
        camera={{ position: [0, 0, 5], fov: 50 }}
        gl={{ antialias: true, alpha: true }}
      >
        <color attach="background" args={["#111311"]} />
        <ambientLight intensity={0.4} />
        <directionalLight position={[5, 5, 5]} intensity={0.8} />
        <directionalLight position={[-5, -5, -5]} intensity={0.3} />

        <ThreatMesh type={type} intensity={intensity} />

        <OrbitControls
          enableZoom={false}
          enablePan={false}
          minPolarAngle={Math.PI / 3}
          maxPolarAngle={Math.PI / 1.5}
        />
      </Canvas>
    </div>
  );
}
