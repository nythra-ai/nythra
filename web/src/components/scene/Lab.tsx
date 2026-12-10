"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { createDropGeometry } from "./dropShape";
import { FresnelRimMaterial } from "./FresnelRim";
import { createRandom } from "./GoldDust";
import { VIEW_CENTER_Y, phases, scrollProgress, viewSizeAt } from "./stage";

const SHAFT_SEEDS = [0.1, 0.35, 0.6, 0.8, 0.95];
const FLOOR_Y = -1.15;
const FLOOR_Z = -2;

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  vec2 hash2(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
`;

/**
 * Caustics from a cellular (Worley) field: light gathers where two cells meet,
 * so the gap between the nearest and second-nearest point gives the bright web.
 * The cells are warped so the web wobbles like water rather than a net.
 */
const CAUSTICS = /* glsl */ `
  float causticLayer(vec2 uv, float t) {
    vec2 i = floor(uv), f = fract(uv);
    float f1 = 8.0, f2 = 8.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        vec2 o = 0.5 + 0.45 * sin(t + 6.2831 * hash2(i + g));
        float d = length(g + o - f);
        if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
      }
    }
    return 1.0 - smoothstep(0.0, 0.2, f2 - f1);
  }
  float caustics(vec2 uv, float t) {
    uv += (vec2(noise(uv * 0.7 + t * 0.2), noise(uv * 0.7 - t * 0.2 + 4.0)) - 0.5) * 0.9;
    float c = causticLayer(uv + vec2(t * 0.08, 0.0), t) * 0.6
            + causticLayer(uv * 1.6 + vec2(2.3, -t * 0.05), t * 1.25) * 0.4;
    return c * c;
  }
`;

const flatVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/* ---------- Water surface, seen from below ---------- */

const waterFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  varying vec2 vUv;
  ${NOISE}
  ${CAUSTICS}
  void main() {
    float c = caustics(vUv * vec2(12.0, 5.0), uTime * 0.55);
    // vUv.y = 1 is the edge nearest the camera; the far edge fades into the dark.
    float fade = smoothstep(0.0, 0.65, vUv.y) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    vec3 col = vec3(0.006, 0.018, 0.045) + vec3(0.2, 0.32, 0.75) * c * 0.75;
    gl_FragColor = vec4(col, fade * uOpacity);
  }
`;

/* ---------- Sand floor ---------- */

const seabedVertex = /* glsl */ `
  varying vec2 vFloor;
  void main() {
    vec3 p = position;
    // Plane lies in x/y before it is laid flat; y here becomes depth.
    float ripples = sin(p.x * 7.0 + sin(p.y * 2.3) * 1.6) * 0.012 + sin(p.x * 13.0 - p.y * 4.0) * 0.005;
    float dunes = sin(p.x * 0.7 + 1.3) * 0.08 + sin(p.y * 0.9) * 0.06;
    p.z += ripples + dunes;
    vFloor = p.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const seabedFragment = /* glsl */ `
  uniform float uTime;
  uniform float uOpacity;
  uniform vec2 uGlowAt;
  uniform float uGlow;
  varying vec2 vFloor;
  ${NOISE}
  ${CAUSTICS}
  void main() {
    float grain = noise(vFloor * 60.0) * 0.5 + noise(vFloor * 9.0) * 0.5;
    vec3 sand = vec3(0.016, 0.02, 0.03) + vec3(0.012, 0.012, 0.016) * grain;
    float c = caustics(vFloor * 1.4, uTime * 0.5);
    float dist = length(vFloor - vec2(0.0, -1.0));
    vec3 col = sand + vec3(0.12, 0.2, 0.42) * c * 0.5 * smoothstep(7.0, 1.0, dist);
    // The drop inside the bubble lights a pool of sand under it.
    float pool = exp(-pow(length(vFloor - uGlowAt) * 1.3, 2.0));
    col += vec3(0.16, 0.11, 0.3) * pool * uGlow;
    // Fade into the deep water far away.
    vec3 deep = vec3(0.002, 0.006, 0.014);
    col = mix(col, deep, smoothstep(2.5, 8.0, dist));
    gl_FragColor = vec4(col * uOpacity + deep * (1.0 - uOpacity), 1.0);
  }
`;

/* ---------- Kelp ---------- */

const kelpVertex = /* glsl */ `
  uniform float uTime;
  uniform float uHeight;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    float h = clamp((p.y + uHeight * 0.5) / uHeight, 0.0, 1.0);
    // Narrower toward the tip; sways more the higher it goes.
    p.x *= 1.0 - 0.55 * h;
    float sway = pow(h, 1.5);
    p.x += sin(uTime * 0.7 + h * 2.6 + uSeed * 10.0) * 0.28 * sway;
    p.z += cos(uTime * 0.5 + h * 2.0 + uSeed * 7.0) * 0.16 * sway;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const kelpFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float edge = smoothstep(0.35, 0.5, abs(vUv.x - 0.5));
    vec3 col = vec3(0.006, 0.03, 0.03) + vec3(0.05, 0.13, 0.16) * edge * vUv.y;
    float alpha = (0.88 - 0.25 * vUv.y) * uOpacity;
    gl_FragColor = vec4(col, alpha);
  }
`;

/* ---------- Light shafts, marine snow, rising bubbles ---------- */

const shaftFragment = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    float across = pow(max(1.0 - abs(vUv.x - 0.5) * 2.0, 0.0), 2.5);
    float along = smoothstep(0.0, 0.85, vUv.y);
    float flicker = 0.75 + 0.25 * sin(uTime * 0.7 + uSeed * 9.0);
    gl_FragColor = vec4(vec3(0.35, 0.5, 0.95) * across * along * flicker * 0.18 * uOpacity, 1.0);
  }
`;

const snowVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    // Marine snow drifts slowly down.
    p.y = mod(p.y - uTime * (0.03 + aSeed * 0.05) + 2.5, 4.6) - 2.5;
    p.x += sin(uTime * 0.3 + aSeed * 30.0) * 0.08;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (0.6 + aSeed * 1.4) * uPixelRatio * (8.0 / -mv.z);
    vAlpha = 0.2 + 0.45 * aSeed;
  }
`;

const snowFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d) * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.6, 0.72, 0.95) * a, 1.0);
  }
`;

const bubbleVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uRise;
  attribute float aSeed;
  varying float vAlpha;
  void main() {
    vec3 p = position;
    float travel = mod(uTime * (0.18 + aSeed * 0.22) + aSeed * uRise, uRise);
    p.y += travel;
    p.x += sin(uTime * 2.0 + aSeed * 40.0) * 0.03 * (0.4 + travel);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (2.0 + aSeed * 5.0) * uPixelRatio * (8.0 / -mv.z);
    vAlpha = smoothstep(0.0, 0.15, travel / uRise) * smoothstep(1.0, 0.8, travel / uRise);
  }
`;

/** A small bubble: a thin bright ring with a highlight near the top. */
const bubbleFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q);
    float ring = smoothstep(0.5, 0.43, d) * smoothstep(0.28, 0.42, d);
    float spark = smoothstep(0.12, 0.0, length(q - vec2(-0.14, -0.16)));
    float a = (ring * 0.7 + spark) * vAlpha * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(0.75, 0.85, 1.0) * a, 1.0);
  }
`;

function buildSnow(count: number): THREE.BufferGeometry {
  const random = createRandom(31);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (random() - 0.5) * 8;
    positions[i * 3 + 1] = -2.5 + random() * 4.6;
    positions[i * 3 + 2] = -3 + random() * 4.5;
    seeds[i] = random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  return g;
}

/** Most bubbles leave the top of the glass bubble; a few rise from vents in the sand. */
function buildBubbles(count: number, from: THREE.Vector3, radius: number): THREE.BufferGeometry {
  const random = createRandom(77);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  const vents = [
    [-1.6, -1.2],
    [1.9 + from.x * 0.2, -2.2],
    [-0.4, -2.8],
  ];
  for (let i = 0; i < count; i++) {
    if (random() < 0.6) {
      positions[i * 3] = from.x + (random() - 0.5) * radius * 0.5;
      positions[i * 3 + 1] = from.y + radius * 0.9;
      positions[i * 3 + 2] = from.z + (random() - 0.5) * radius * 0.3;
    } else {
      const v = vents[Math.floor(random() * vents.length)];
      positions[i * 3] = v[0] + (random() - 0.5) * 0.1;
      positions[i * 3 + 1] = FLOOR_Y;
      positions[i * 3 + 2] = v[1] + (random() - 0.5) * 0.1;
    }
    seeds[i] = random();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  return g;
}

const KELP = [
  { x: -2.9, z: -2.2, h: 2.6, w: 0.2, seed: 0.1 },
  { x: -2.6, z: -2.6, h: 3.1, w: 0.16, seed: 0.4 },
  { x: -2.35, z: -2.0, h: 2.0, w: 0.18, seed: 0.7 },
  { x: 3.1, z: -2.8, h: 3.3, w: 0.2, seed: 0.25 },
  { x: 3.4, z: -2.3, h: 2.4, w: 0.16, seed: 0.55 },
  { x: -1.4, z: 1.2, h: 1.6, w: 0.22, seed: 0.85 },
];

/**
 * Under the reactor floor: a sandy sea bed lit by caustics, where a sealed
 * glass bubble holds the glowing Nythra drop — your work, in its own pocket.
 */
export function Lab({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const outer = useRef<THREE.Group>(null);
  const drop = useRef<THREE.Group>(null);
  const bubble = useRef<THREE.Group>(null);
  const glow = useRef<THREE.PointLight>(null);
  const shafts = useRef<THREE.Group>(null);
  const kelp = useRef<THREE.Group>(null);
  const water = useRef<THREE.ShaderMaterial>(null);
  const seabed = useRef<THREE.ShaderMaterial>(null);
  const snow = useRef<THREE.ShaderMaterial>(null);
  const bubbles = useRef<THREE.ShaderMaterial>(null);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const portrait = aspect < 1.05;
  const frame = viewSizeAt(0, aspect);

  const radius = portrait ? 0.55 : 0.78;
  const bubbleAt = useMemo(
    () => (portrait ? new THREE.Vector3(0, 0.3, -0.4) : new THREE.Vector3(frame.w * 0.18, -0.25, -0.5)),
    [portrait, frame.w],
  );

  const dropGeometry = useMemo(() => createDropGeometry(), []);
  const snowGeometry = useMemo(() => buildSnow(light ? 300 : 700), [light]);
  const bubbleGeometry = useMemo(
    () => buildBubbles(light ? 40 : 80, bubbleAt, radius),
    [light, bubbleAt, radius],
  );
  useEffect(
    () => () => {
      dropGeometry.dispose();
      snowGeometry.dispose();
      bubbleGeometry.dispose();
    },
    [dropGeometry, snowGeometry, bubbleGeometry],
  );

  const waterUniforms = useMemo(() => ({ uTime: { value: 0 }, uOpacity: { value: 0 } }), []);
  const seabedUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      // Seabed plane coordinates: x across, y = -(world z - floor z) once laid flat.
      uGlowAt: { value: new THREE.Vector2(bubbleAt.x, -(bubbleAt.z - FLOOR_Z)) },
      uGlow: { value: 0 },
    }),
    [bubbleAt],
  );
  const snowUniforms = useMemo(() => ({ uTime: { value: 0 }, uPixelRatio: { value: 1 }, uOpacity: { value: 0 } }), []);
  const bubbleUniforms = useMemo(
    () => ({ uTime: { value: 0 }, uPixelRatio: { value: 1 }, uOpacity: { value: 0 }, uRise: { value: 4.2 } }),
    [],
  );
  const shaftUniforms = useMemo(
    () => SHAFT_SEEDS.map((seed) => ({ uTime: { value: 0 }, uOpacity: { value: 0 }, uSeed: { value: seed } })),
    [],
  );
  const kelpUniforms = useMemo(
    () => KELP.map((k) => ({ uTime: { value: 0 }, uOpacity: { value: 0 }, uHeight: { value: k.h }, uSeed: { value: k.seed } })),
    [],
  );

  useFrame((state) => {
    const ph = phases(scrollProgress());
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const shown = ph.dive > 0.001 && ph.surface < 0.999;
    if (outer.current) {
      outer.current.visible = shown;
      // Sinks in from below on the way down; drifts down as the camera rises out, behind the veil.
      outer.current.position.y = VIEW_CENTER_Y - (1 - ph.dive) * frame.h * 1.7 - ph.surface * frame.h * 0.5;
    }
    if (bubble.current) {
      // A soft wobble, as a real air bubble never holds still.
      const w = Math.sin(t * 1.3) * 0.025;
      bubble.current.scale.set(radius * (1 + w), radius * (1 - w), radius * (1 + w * 0.5));
      bubble.current.position.y = bubbleAt.y + Math.sin(t * 0.6) * 0.04;
    }
    if (drop.current) {
      // Sways rather than spins, so the drop never turns edge-on to the camera.
      drop.current.rotation.y = Math.sin(t * 0.45) * 0.5;
      drop.current.rotation.z = Math.sin(t * 0.3 + 1) * 0.06;
      drop.current.position.y = bubbleAt.y + Math.sin(t * 0.6 + 0.4) * 0.05;
    }
    if (glow.current) glow.current.intensity = shown ? 2.5 * ph.seabed : 0;
    if (water.current) {
      water.current.uniforms.uTime.value = state.clock.elapsedTime;
      water.current.uniforms.uOpacity.value = ph.dive;
    }
    if (seabed.current) {
      seabed.current.uniforms.uTime.value = state.clock.elapsedTime;
      seabed.current.uniforms.uOpacity.value = ph.dive;
      seabed.current.uniforms.uGlow.value = ph.seabed;
    }
    for (const m of [snow.current, bubbles.current]) {
      if (!m) continue;
      m.uniforms.uTime.value = t;
      m.uniforms.uPixelRatio.value = state.viewport.dpr;
      m.uniforms.uOpacity.value = m === bubbles.current ? ph.seabed : ph.dive;
    }
    for (const group of [shafts.current, kelp.current]) {
      group?.children.forEach((child) => {
        const u = ((child as THREE.Mesh).material as THREE.ShaderMaterial).uniforms;
        u.uTime.value = t;
        u.uOpacity.value = ph.dive;
      });
    }
  });

  return (
    <group ref={outer} position={[0, VIEW_CENTER_Y - 8, 0]} visible={false}>
      {/* Water surface overhead, tilted a little so it reads as a slanted ceiling. */}
      <mesh position={[0, frame.h * 0.62, -4]} rotation={[Math.PI / 2, 0, 0.06]}>
        <planeGeometry args={[30, 12]} />
        <shaderMaterial
          ref={water}
          vertexShader={flatVertex}
          fragmentShader={waterFragment}
          uniforms={waterUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      <group ref={shafts} position={[0, frame.h * 0.1, -3]}>
        {SHAFT_SEEDS.map((seed, i) => (
          <mesh key={seed} position={[(i - 2) * 1.6 + seed, 0, 0]} rotation={[0, 0, 0.18 - seed * 0.2]} scale={[0.5 + seed * 0.6, 7, 1]}>
            <planeGeometry args={[1, 1]} />
            <shaderMaterial
              vertexShader={flatVertex}
              fragmentShader={shaftFragment}
              uniforms={shaftUniforms[i]}
              transparent
              depthWrite={false}
              blending={THREE.AdditiveBlending}
            />
          </mesh>
        ))}
      </group>

      {/* Sand floor. */}
      <mesh position={[0, FLOOR_Y, FLOOR_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[22, 14, 180, 110]} />
        <shaderMaterial ref={seabed} vertexShader={seabedVertex} fragmentShader={seabedFragment} uniforms={seabedUniforms} />
      </mesh>

      {/* Kelp swaying at the edges of the frame. */}
      <group ref={kelp}>
        {KELP.map((k, i) => (
          <mesh key={k.seed} position={[k.x * (portrait ? 0.55 : 1), FLOOR_Y + k.h / 2 - 0.05, k.z]}>
            <planeGeometry args={[k.w, k.h, 1, 40]} />
            <shaderMaterial
              vertexShader={kelpVertex}
              fragmentShader={kelpFragment}
              uniforms={kelpUniforms[i]}
              transparent
              side={THREE.DoubleSide}
            />
          </mesh>
        ))}
      </group>

      {/* The sealed glass bubble and the drop glowing inside it. */}
      <group ref={drop} position={[bubbleAt.x, bubbleAt.y, bubbleAt.z]} scale={radius * 0.0042}>
        <mesh geometry={dropGeometry}>
          <meshPhysicalMaterial
            color="#ffffff"
            emissive="#b9a6f0"
            emissiveIntensity={0.85}
            roughness={0.12}
            clearcoat={1}
            iridescence={0.8}
            envMapIntensity={1.6}
          />
        </mesh>
      </group>
      <pointLight ref={glow} position={[bubbleAt.x, bubbleAt.y, bubbleAt.z + 0.2]} color="#b9a6f0" intensity={0} distance={3} decay={1.6} />
      <group ref={bubble} position={[bubbleAt.x, bubbleAt.y, bubbleAt.z]} scale={radius}>
        <mesh>
          <sphereGeometry args={[1, 64, 48]} />
          <meshPhysicalMaterial
            color="#eef4ff"
            transmission={1}
            thickness={0.25}
            roughness={0.02}
            ior={1.25}
            iridescence={0.7}
            iridescenceIOR={1.3}
            clearcoat={1}
            envMapIntensity={0.7}
          />
        </mesh>
        <mesh scale={1.003}>
          <sphereGeometry args={[1, 64, 48]} />
          <FresnelRimMaterial power={2.4} strength={1.3} iridescence={0.5} />
        </mesh>
      </group>

      <points geometry={bubbleGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={bubbles}
          vertexShader={bubbleVertex}
          fragmentShader={bubbleFragment}
          uniforms={bubbleUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>

      <points geometry={snowGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={snow}
          vertexShader={snowVertex}
          fragmentShader={snowFragment}
          uniforms={snowUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
