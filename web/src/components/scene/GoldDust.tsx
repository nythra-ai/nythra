"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { PENDANT_DROP_Y, phases, scrollProgress } from "./stage";

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMotion;
  uniform vec3 uCenter;
  uniform float uGather;
  uniform float uSpread;
  uniform float uFlash;
  uniform float uFade;
  attribute float aSize;
  attribute float aSeed;
  varying float vAlpha;
  varying float vWarm;
  varying float vFlash;

  void main() {
    vec3 p = position;
    // Burst: drawn in toward the drop, then thrown outward, wider than tall.
    vec3 away = p - uCenter;
    float dist = max(length(away), 0.001);
    p = mix(p, uCenter, uGather * 0.3);
    p += (away / dist) * vec3(1.7, 1.0, 1.0) * uSpread * (0.6 + aSeed * 3.4);
    p.y += uSpread * aSeed * 0.5;
    float t = uTime * uMotion;
    // Slow upward drift with a gentle sideways sway; wraps inside a 6-unit column.
    p.y += sin(t * (0.08 + aSeed * 0.1) + aSeed * 20.0) * 0.18 + t * 0.015 * (aSeed - 0.5);
    p.x += sin(t * 0.4 + aSeed * 40.0) * 0.06;
    p.z += cos(t * 0.3 + aSeed * 30.0) * 0.05;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;

    // Points far from the focus plane grow and fade, a cheap depth-of-field look.
    float focus = abs(-mv.z - 6.0);
    float blur = clamp(focus * 0.45, 0.0, 2.2);
    gl_PointSize = aSize * (1.0 + blur * 2.2) * (1.0 + uFlash * 0.8) * uPixelRatio * (8.0 / -mv.z);

    float twinkle = 0.55 + 0.45 * sin(uTime * (1.2 + aSeed * 2.5) + aSeed * 60.0);
    vAlpha = twinkle / (1.0 + blur * 1.8) * (1.0 + uFlash * 2.5) * (1.0 - uFade * 0.8);
    vWarm = aSeed;
    vFlash = uFlash;
  }
`;

const fragmentShader = /* glsl */ `
  varying float vAlpha;
  varying float vWarm;
  varying float vFlash;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    float alpha = core * core * vAlpha;
    if (alpha < 0.01) discard;
    vec3 gold = mix(vec3(1.0, 0.78, 0.38), vec3(1.0, 0.92, 0.7), vWarm);
    gold = mix(gold, vec3(1.0, 0.86, 0.95), vFlash * vWarm * 0.6);
    gl_FragColor = vec4(gold * 1.6, alpha);
  }
`;

/** Seeded generator (mulberry32), so the dust layout is the same on every render. */
export function createRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildDust(count: number): THREE.BufferGeometry {
  const random = createRandom(1796);
  const gaussian = () => {
    // Box–Muller
    const u = random() || 1e-6;
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * random());
  };
  const positions = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    // Most of the dust gathers low and around the loop; a thin field fills the rest.
    const clustered = random() < 0.9;
    positions[i * 3] = clustered ? gaussian() * 0.85 : (random() - 0.5) * 9;
    positions[i * 3 + 1] = clustered ? -1.0 + gaussian() * 0.75 : (random() - 0.5) * 6;
    positions[i * 3 + 2] = clustered ? gaussian() * 0.8 : -4 + random() * 6.5;
    // A few large, soft discs read as out-of-focus bokeh in front of the lens.
    const bokeh = random() < 0.01;
    if (bokeh) positions[i * 3 + 2] = 2.2 + random() * 1.6;
    sizes[i] = bokeh ? 1.6 + random() * 2 : clustered ? 0.5 + random() * 1.4 : 0.3 + random() * 0.6;
    seeds[i] = random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  return g;
}

export function GoldDust({
  count,
  reducedMotion,
}: {
  count: number;
  reducedMotion: boolean;
}) {
  const material = useRef<THREE.ShaderMaterial>(null);

  const geometry = useMemo(() => buildDust(count), [count]);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uMotion: { value: reducedMotion ? 0 : 1 },
      uCenter: { value: new THREE.Vector3(0, PENDANT_DROP_Y, 0) },
      uGather: { value: 0 },
      uSpread: { value: 0 },
      uFlash: { value: 0 },
      uFade: { value: 0 },
    }),
    [reducedMotion],
  );

  useFrame((state) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = state.clock.elapsedTime;
    material.current.uniforms.uPixelRatio.value = state.viewport.dpr;
    const ph = phases(scrollProgress());
    // At the end the burst plays backwards: the dust gathers round the pendant again.
    const back = 1 - ph.home;
    material.current.uniforms.uGather.value = ph.gather;
    material.current.uniforms.uSpread.value = ph.spread * back;
    material.current.uniforms.uFlash.value = ph.flash;
    material.current.uniforms.uFade.value = ph.hero * back;
  });

  return (
    <points geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        ref={material}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
