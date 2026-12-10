"use client";

import { useMemo } from "react";
import * as THREE from "three";

const vertexShader = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vView = normalize(cameraPosition - world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uPower;
  uniform float uStrength;
  uniform float uIrid;
  varying vec3 vNormal;
  varying vec3 vView;
  vec3 spectrum(float x) {
    return clamp(abs(mod(x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  }
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float rim = pow(max(1.0 - facing, 0.0), uPower);
    // Thin-film tint: hue shifts with the viewing angle, like the reference's rainbow edge glints.
    // Offset keeps the tint in the pink, violet and blue part of the spectrum, away from lime green.
    vec3 film = spectrum(0.62 + facing * 0.55 + vNormal.y * 0.2);
    vec3 col = mix(vec3(0.96, 0.94, 1.0), film, uIrid * smoothstep(0.15, 0.7, rim));
    gl_FragColor = vec4(col * rim * uStrength, rim);
  }
`;

/**
 * Additive edge glow laid over the glass. Transmission alone reads as dark glass on a black
 * backdrop; this gives the bright outline and rainbow glints seen in the reference.
 */
export function FresnelRimMaterial({
  power = 2.4,
  strength = 1.6,
  iridescence = 0.7,
}: {
  power?: number;
  strength?: number;
  iridescence?: number;
}) {
  const uniforms = useMemo(
    () => ({
      uPower: { value: power },
      uStrength: { value: strength },
      uIrid: { value: iridescence },
    }),
    [power, strength, iridescence],
  );
  return (
    <shaderMaterial
      vertexShader={vertexShader}
      fragmentShader={fragmentShader}
      uniforms={uniforms}
      transparent
      depthWrite={false}
      blending={THREE.AdditiveBlending}
      side={THREE.DoubleSide}
    />
  );
}
