"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { phases, scrollProgress } from "./stage";

/** Far backdrop: near-black with a cold glow rising from the lower left, as in the reference. */
const backdropFragment = /* glsl */ `
  uniform float uWarm;
  uniform float uViolet;
  uniform float uDeep;
  varying vec2 vUv;
  void main() {
    vec3 base = vec3(0.008, 0.007, 0.014);
    float glow = smoothstep(0.55, 0.0, distance(vUv, vec2(0.18, 0.2)));
    float violet = smoothstep(0.5, 0.0, distance(vUv, vec2(0.6, 0.12)));
    vec3 col = base + vec3(0.05, 0.085, 0.09) * pow(max(glow, 0.0), 2.2) + vec3(0.05, 0.035, 0.09) * violet * violet;
    // During the burst the dark lifts into a warm haze cut by vertical light shafts.
    float shafts = pow(clamp(0.5 + 0.5 * sin(vUv.x * 70.0 + sin(vUv.x * 11.0) * 4.0), 0.0, 1.0), 8.0);
    float haze = smoothstep(0.55, 0.0, distance(vUv, vec2(0.5, 0.52)));
    col += uWarm * (vec3(0.16, 0.12, 0.05) * haze + vec3(0.03, 0.07, 0.05) * shafts * smoothstep(0.15, 0.7, vUv.y));
    // Carousel: a deep violet glow rising from the floor.
    float floorGlow = smoothstep(0.75, 0.0, vUv.y) * smoothstep(0.0, 0.5, 1.0 - abs(vUv.x - 0.55) * 1.4);
    col += uViolet * (vec3(0.045, 0.012, 0.085) * floorGlow + vec3(0.006, 0.002, 0.012));
    // Under water: deep blue-black, lighter toward the surface above.
    vec3 deep = vec3(0.002, 0.006, 0.014) + vec3(0.01, 0.03, 0.06) * smoothstep(0.35, 1.0, vUv.y);
    col = mix(col, deep, uDeep);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const uvVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** A soft prismatic streak, the light leak on the right edge of the reference frames. */
const streakFragment = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uFade;
  varying vec2 vUv;
  vec3 spectrum(float x) {
    return clamp(abs(mod(x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  }
  void main() {
    float across = 1.0 - abs(vUv.x - 0.5) * 2.0;
    float along = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
    float flicker = 0.7 + 0.3 * sin(uTime * 1.3 + uSeed * 12.0);
    vec3 col = mix(vec3(1.0, 0.93, 0.8), spectrum(vUv.x + uSeed), 0.35);
    gl_FragColor = vec4(col, pow(max(across, 0.0), 3.0) * along * flicker * 0.55 * uFade);
  }
`;

function Streak({ seed, position, rotation, scale }: {
  seed: number;
  position: [number, number, number];
  rotation: number;
  scale: [number, number, number];
}) {
  const mat = useRef<THREE.ShaderMaterial>(null);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uSeed: { value: seed }, uFade: { value: 1 } }), [seed]);
  useFrame((s) => {
    if (!mat.current) return;
    mat.current.uniforms.uTime.value = s.clock.elapsedTime;
    // The leak belongs to the air above; it fades as the camera goes under water.
    const ph = phases(scrollProgress());
    mat.current.uniforms.uFade.value = 1 - ph.dive * (1 - ph.home);
  });
  return (
    <mesh position={position} rotation={[0, 0, rotation]} scale={scale}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={mat}
        vertexShader={uvVertex}
        fragmentShader={streakFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}

export function Atmosphere() {
  const backdrop = useRef<THREE.ShaderMaterial>(null);
  const backdropUniforms = useMemo(() => ({ uWarm: { value: 0 }, uViolet: { value: 0 }, uDeep: { value: 0 } }), []);
  useFrame(() => {
    if (!backdrop.current) return;
    const ph = phases(scrollProgress());
    backdrop.current.uniforms.uWarm.value = ph.flash;
    // Back above water at the end, the frame returns to the opening's dark.
    backdrop.current.uniforms.uViolet.value = ph.exit * (1 - ph.home);
    backdrop.current.uniforms.uDeep.value = ph.dive * (1 - ph.home);
  });

  return (
    <group>
      <mesh position={[0, 0, -12]} scale={[40, 24, 1]}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          ref={backdrop}
          vertexShader={uvVertex}
          fragmentShader={backdropFragment}
          uniforms={backdropUniforms}
          depthWrite={false}
        />
      </mesh>
      <group position={[3.1, 0.55, -1.5]}>
        <Streak seed={0.1} position={[0, 0, 0]} rotation={0.5} scale={[0.14, 1.5, 1]} />
        <Streak seed={0.35} position={[0.12, -0.08, 0]} rotation={0.55} scale={[0.09, 1.3, 1]} />
        <Streak seed={0.62} position={[0.24, -0.12, 0]} rotation={0.45} scale={[0.16, 1.7, 1]} />
        <Streak seed={0.84} position={[0.36, -0.2, 0]} rotation={0.52} scale={[0.07, 1.2, 1]} />
        <Streak seed={0.5} position={[0.5, -0.26, 0]} rotation={0.48} scale={[0.12, 1.4, 1]} />
      </group>
    </group>
  );
}
