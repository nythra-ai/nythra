"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { phases, scrollProgress } from "./stage";

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * The burst: a wide, smudged glow with a hot core and a thin horizontal streak.
 * Values go well above 1 so the bloom pass spreads them across the frame.
 */
const fragmentShader = /* glsl */ `
  uniform float uIntensity;
  uniform float uPink;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; }
    return v;
  }

  void main() {
    vec2 q = (vUv - 0.5) * 2.0;
    float r = length(q * vec2(1.0, 1.6));
    float wisps = fbm(q * 3.0 + vec2(uTime * 0.15, -uTime * 0.1));
    float halo = exp(-r * r * 2.8) * (0.3 + 1.3 * wisps);
    float core = exp(-r * r * 30.0);
    float streak = exp(-abs(q.y) * 70.0) * exp(-abs(q.x) * 1.4);

    vec3 gold = vec3(1.0, 0.66, 0.22);
    vec3 white = vec3(1.0, 0.96, 0.9);
    vec3 pink = vec3(1.0, 0.7, 0.9);
    vec3 outer = mix(gold, pink, uPink * 0.85);
    vec3 col = outer * halo * 1.35 + white * core * 2.2 + mix(gold, white, 0.6) * streak * 1.2;

    float flicker = 0.93 + 0.07 * sin(uTime * 31.0);
    gl_FragColor = vec4(col * uIntensity * flicker, 1.0);
  }
`;

export function Flare({ y }: { y: number }) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(
    () => ({ uIntensity: { value: 0 }, uPink: { value: 0 }, uTime: { value: 0 } }),
    [],
  );

  useFrame((state) => {
    const ph = phases(scrollProgress());
    if (mesh.current) {
      mesh.current.visible = ph.flash > 0.002;
      // The glow swells outward as it brightens.
      const grow = 0.7 + ph.flash * 0.5 + ph.spread * 0.2;
      mesh.current.scale.set(4.8 * grow, 2.4 * grow, 1);
    }
    if (material.current) {
      material.current.uniforms.uIntensity.value = ph.flash * 0.6;
      material.current.uniforms.uPink.value = ph.pink;
      material.current.uniforms.uTime.value = state.clock.elapsedTime;
    }
  });

  return (
    <mesh ref={mesh} position={[0, y, 0.35]} visible={false}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={material}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}
