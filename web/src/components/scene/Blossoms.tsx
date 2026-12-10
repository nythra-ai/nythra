"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { createRandom } from "./GoldDust";
import { updateCarouselMotion } from "./carouselMotion";
import { phases, scrollProgress } from "./stage";

const vertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;
  uniform float uBurst;
  attribute float aSize;
  attribute float aSeed;
  attribute vec3 aColor;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    // Petals breathe a little.
    vec3 outward = normalize(p - vec3(0.0, p.y, 0.0) + 0.0001);
    p += outward * sin(uTime * 0.6 + aSeed * 30.0) * 0.015;
    // When the cards swing round, the flowers bloom open and scatter a little.
    float burst = uBurst * (0.35 + aSeed * 0.9);
    p += outward * burst * 0.55;
    p.y += burst * (aSeed - 0.5) * 0.4;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float focus = abs(-mv.z - 6.0);
    float blur = clamp(focus * 0.4, 0.0, 2.0);
    gl_PointSize = aSize * (1.0 + blur * 1.6) * uPixelRatio * (8.0 / -mv.z);
    float twinkle = 0.7 + 0.3 * sin(uTime * (1.0 + aSeed * 2.0) + aSeed * 50.0);
    vAlpha = twinkle * uOpacity * (1.0 + uBurst * 0.9) / (1.0 + blur * 1.4);
    vColor = aColor;
  }
`;

const fragmentShader = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.0, d);
    float alpha = core * core * vAlpha;
    if (alpha < 0.01) discard;
    gl_FragColor = vec4(vColor * 1.35, alpha);
  }
`;

/** Pink, rose, lavender and a cold blue, kept a little dusty rather than neon. */
const PETAL_COLORS = [
  new THREE.Color(1.0, 0.36, 0.62),
  new THREE.Color(0.95, 0.5, 0.78),
  new THREE.Color(0.66, 0.52, 1.0),
  new THREE.Color(0.42, 0.55, 1.0),
];

/**
 * Clusters of particles shaped like open flowers, gathered along the chain.
 * Each cluster: petals radiate from a bright centre, with loose dust around it.
 */
function buildBlossoms(top: number, bottom: number, perCluster: number): THREE.BufferGeometry {
  const random = createRandom(611);
  const clusters = Math.max(8, Math.round((top - bottom) / 0.6));
  const count = clusters * perCluster;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const seeds = new Float32Array(count);
  const color = new THREE.Color();
  const white = new THREE.Color(1, 0.92, 0.96);

  let i = 0;
  for (let c = 0; c < clusters; c++) {
    const y = top - (c + random()) * ((top - bottom) / clusters);
    const angle = random() * Math.PI * 2;
    const reach = 0.35 + random() * 0.55;
    const cx = Math.cos(angle) * reach;
    const cz = Math.sin(angle) * reach;
    const radius = 0.3 + random() * 0.38;
    const petals = 5 + Math.floor(random() * 4);
    const base = PETAL_COLORS[Math.floor(random() * PETAL_COLORS.length)];
    const tilt = random() * Math.PI;

    for (let k = 0; k < perCluster; k++, i++) {
      const phi = random() * Math.PI * 2;
      const petalShape = Math.pow(Math.abs(Math.cos((petals / 2) * phi)), 0.6);
      const loose = random() < 0.18;
      const r = loose ? radius * (1 + random() * 1.4) : radius * Math.pow(random(), 0.5) * (0.25 + 0.75 * petalShape);
      const lift = (random() - 0.5) * 0.12 + (r / radius) * 0.12;
      // Lay the flower on a tilted disc.
      const lx = Math.cos(phi) * r;
      const lz = Math.sin(phi) * r;
      const ly = lift;
      const ty = ly * Math.cos(tilt) - lz * Math.sin(tilt);
      const tz = ly * Math.sin(tilt) + lz * Math.cos(tilt);
      positions[i * 3] = cx + lx;
      positions[i * 3 + 1] = y + ty;
      positions[i * 3 + 2] = cz + tz;

      const centre = 1 - Math.min(1, r / (radius * 0.35));
      color.copy(base).lerp(white, Math.max(0, centre) * 0.7);
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
      sizes[i] = loose ? 0.7 + random() * 0.9 : 1.4 + random() * 2.4;
      seeds[i] = random();
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  return g;
}

export function Blossoms({
  top,
  bottom,
  perCluster,
  reducedMotion,
}: {
  top: number;
  bottom: number;
  perCluster: number;
  reducedMotion: boolean;
}) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const geometry = useMemo(() => buildBlossoms(top, bottom, perCluster), [top, bottom, perCluster]);
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uPixelRatio: { value: 1 }, uOpacity: { value: 0 }, uBurst: { value: 0 } }),
    [],
  );

  useFrame((state) => {
    if (!material.current) return;
    material.current.uniforms.uTime.value = state.clock.elapsedTime;
    material.current.uniforms.uPixelRatio.value = state.viewport.dpr;
    material.current.uniforms.uOpacity.value = phases(scrollProgress()).exit;
    const { speed } = updateCarouselMotion(state.clock.elapsedTime, reducedMotion);
    material.current.uniforms.uBurst.value = Math.min(1, speed / 2.5);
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
