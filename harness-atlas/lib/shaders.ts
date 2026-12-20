/**
 * Shader Library for Harness Atlas
 *
 * Purpose: Reusable GLSL shaders for threat visualization
 * - Thermal: Heat-map gradient shader
 * - EMI: Electromagnetic interference waves
 * - Impact: Stress visualization
 * - Chemical: Material degradation
 *
 * Architecture:
 * - Each shader is a separate function returning {vertexShader, fragmentShader}
 * - Uniforms are standardized across shaders
 * - Time-based animations use u_time uniform
 * - Threat intensity controlled via u_intensity (0.0 to 1.0)
 */

export interface ShaderUniforms {
  [key: string]: { value: unknown } | undefined;
  u_time: { value: number };
  u_intensity: { value: number };
  u_colorA: { value: [number, number, number] };
  u_colorB: { value: [number, number, number] };
  u_colorC?: { value: [number, number, number] };
}

export interface ShaderMaterial {
  vertexShader: string;
  fragmentShader: string;
  uniforms: ShaderUniforms;
}

/**
 * Base Vertex Shader
 * Passes position and UV to fragment shader
 */
const baseVertexShader = `
varying vec2 vUv;
varying vec3 vPosition;

void main() {
  vUv = uv;
  vPosition = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * Thermal Shader
 * Visualizes heat distribution along the harness
 * Blue (cold) → Yellow (warm) → Red (hot)
 */
export function createThermalShader(): ShaderMaterial {
  return {
    vertexShader: baseVertexShader,
    fragmentShader: `
      uniform float u_time;
      uniform float u_intensity;
      uniform vec3 u_colorA; // Cold (blue)
      uniform vec3 u_colorB; // Warm (yellow)
      uniform vec3 u_colorC; // Hot (red)

      varying vec2 vUv;
      varying vec3 vPosition;

      void main() {
        // Create flowing heat pattern
        float heat = sin(vPosition.y * 3.0 + u_time * 0.5) * 0.5 + 0.5;
        heat = mix(heat, vUv.y, 0.5);
        heat *= u_intensity;

        // Three-color gradient
        vec3 color;
        if (heat < 0.5) {
          color = mix(u_colorA, u_colorB, heat * 2.0);
        } else {
          color = mix(u_colorB, u_colorC, (heat - 0.5) * 2.0);
        }

        gl_FragColor = vec4(color, 0.8);
      }
    `,
    uniforms: {
      u_time: { value: 0 },
      u_intensity: { value: 0.7 },
      u_colorA: { value: [0.0, 0.4, 0.8] },    // Blue
      u_colorB: { value: [1.0, 0.8, 0.0] },    // Yellow
      u_colorC: { value: [1.0, 0.2, 0.0] },    // Red
    },
  };
}

/**
 * EMI Shader
 * Visualizes electromagnetic interference waves
 * Shows wave propagation and signal attenuation
 */
export function createEMIShader(): ShaderMaterial {
  return {
    vertexShader: baseVertexShader,
    fragmentShader: `
      uniform float u_time;
      uniform float u_intensity;
      uniform vec3 u_colorA; // Base color
      uniform vec3 u_colorB; // Wave color

      varying vec2 vUv;
      varying vec3 vPosition;

      void main() {
        // Create concentric wave pattern
        float dist = length(vPosition.xy);
        float wave = sin(dist * 8.0 - u_time * 2.0) * 0.5 + 0.5;

        // Add shimmer effect
        float shimmer = sin(vPosition.y * 12.0 + u_time * 3.0) * 0.3 + 0.7;
        wave *= shimmer;

        // Apply intensity
        wave *= u_intensity;

        // Mix colors
        vec3 color = mix(u_colorA, u_colorB, wave);
        float alpha = wave * 0.7 + 0.3;

        gl_FragColor = vec4(color, alpha);
      }
    `,
    uniforms: {
      u_time: { value: 0 },
      u_intensity: { value: 0.8 },
      u_colorA: { value: [0.1, 0.1, 0.3] },    // Dark blue
      u_colorB: { value: [0.3, 0.6, 1.0] },    // Bright blue
    },
  };
}

/**
 * Shimmer Shader
 * Subtle animated glow for hover/active states
 */
export function createShimmerShader(): ShaderMaterial {
  return {
    vertexShader: baseVertexShader,
    fragmentShader: `
      uniform float u_time;
      uniform float u_intensity;
      uniform vec3 u_colorA;
      uniform vec3 u_colorB;

      varying vec2 vUv;
      varying vec3 vPosition;

      void main() {
        // Diagonal shimmer sweep
        float shimmer = sin((vUv.x + vUv.y) * 4.0 + u_time * 1.5) * 0.5 + 0.5;
        shimmer = pow(shimmer, 2.0) * u_intensity;

        vec3 color = mix(u_colorA, u_colorB, shimmer);
        float alpha = shimmer * 0.4 + 0.6;

        gl_FragColor = vec4(color, alpha);
      }
    `,
    uniforms: {
      u_time: { value: 0 },
      u_intensity: { value: 0.5 },
      u_colorA: { value: [0.8, 0.8, 0.8] },
      u_colorB: { value: [1.0, 1.0, 1.0] },
    },
  };
}

/**
 * Pulse Shader
 * Breathing/pulsing effect for emphasis
 */
export function createPulseShader(): ShaderMaterial {
  return {
    vertexShader: baseVertexShader,
    fragmentShader: `
      uniform float u_time;
      uniform float u_intensity;
      uniform vec3 u_colorA;
      uniform vec3 u_colorB;

      varying vec2 vUv;

      void main() {
        // Radial pulse from center
        float dist = distance(vUv, vec2(0.5));
        float pulse = sin(u_time * 2.0) * 0.5 + 0.5;
        pulse = smoothstep(0.3, 0.7, pulse);

        // Fade with distance
        float fade = 1.0 - smoothstep(0.0, 0.5, dist);
        float intensity = pulse * fade * u_intensity;

        vec3 color = mix(u_colorA, u_colorB, pulse);
        float alpha = intensity * 0.6;

        gl_FragColor = vec4(color, alpha);
      }
    `,
    uniforms: {
      u_time: { value: 0 },
      u_intensity: { value: 0.7 },
      u_colorA: { value: [1.0, 0.4, 0.1] },    // Orange
      u_colorB: { value: [1.0, 0.6, 0.2] },    // Light orange
    },
  };
}
