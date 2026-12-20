/* eslint-disable react-hooks/immutability */
"use client";

import { useMemo, useEffect } from "react";
import { ShaderMaterial as ThreeShaderMaterial } from "three";
import { useFrame } from "@react-three/fiber";
import type { ShaderMaterial } from "./shaders";

/**
 * useAnimatedShader Hook
 *
 * Manages shader animation and uniform updates
 * Automatically updates u_time uniform each frame
 *
 * Note: We intentionally mutate Three.js material uniforms here.
 * This is the correct pattern for Three.js and React Three Fiber.
 *
 * @param shaderConfig - Shader configuration from lib/shaders
 * @param intensity - Threat intensity (0.0 to 1.0)
 * @returns Three.js ShaderMaterial instance
 */
export function useAnimatedShader(
  shaderConfig: ShaderMaterial,
  intensity: number = 0.7
) {
  // Create shader material once
  const material = useMemo(() => {
    return new ThreeShaderMaterial({
      vertexShader: shaderConfig.vertexShader,
      fragmentShader: shaderConfig.fragmentShader,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      uniforms: shaderConfig.uniforms as any,
      transparent: true,
      depthWrite: false,
    });
  }, [shaderConfig]);

  // Update intensity
  useEffect(() => {
    material.uniforms.u_intensity.value = intensity;
  }, [material, intensity]);

  // Animate time uniform
  useFrame((state) => {
    material.uniforms.u_time.value = state.clock.elapsedTime;
  });

  // Cleanup
  useEffect(() => {
    return () => {
      material.dispose();
    };
  }, [material]);

  return material;
}

/**
 * useShaderIntensity Hook
 *
 * Smoothly animates shader intensity with easing
 * Useful for hover/active states
 *
 * @param material - Three.js ShaderMaterial
 * @param target - Target intensity (0.0 to 1.0)
 * @param speed - Animation speed (default 2.0)
 */
export function useShaderIntensity(
  material: ThreeShaderMaterial | null,
  target: number,
  speed: number = 2.0
) {
  useFrame((state, delta) => {
    if (!material) return;

    const current = material.uniforms.u_intensity.value;
    const diff = target - current;
    material.uniforms.u_intensity.value = current + diff * speed * delta;
  });
}
