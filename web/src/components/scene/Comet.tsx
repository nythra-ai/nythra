"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { createRandom } from "./GoldDust";
import { VIEW_CENTER_Y, phases, scrollProgress, viewSizeAt } from "./stage";

const COMET_Z = -1.2;

const trailVertex = /* glsl */ `
  uniform vec3 uHead;
  uniform vec3 uDir;
  uniform float uLen;
  uniform float uWidth;
  uniform float uTime;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // uv.x runs from the tail (0) to the head (1); the strip is rebuilt around the head each frame.
    float a = uv.x;
    vec3 perp = normalize(vec3(-uDir.y, uDir.x, 0.0));
    float w = uWidth * (0.12 + 0.88 * pow(a, 1.6));
    float wiggle = sin(a * 9.0 - uTime * 6.0) * 0.014 * (1.0 - a);
    vec3 p = uHead - uDir * (1.0 - a) * uLen + perp * ((uv.y - 0.5) * w + wiggle);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const trailFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float a = vUv.x;
    float across = max(1.0 - abs(vUv.y - 0.5) * 2.0, 0.0);
    float body = across * across;
    float hot = pow(across, 10.0);
    vec3 col = mix(vec3(0.62, 0.52, 1.0), vec3(1.0, 0.74, 0.38), smoothstep(0.25, 0.9, a));
    vec3 c = (col * body * 0.9 + vec3(1.0, 0.97, 0.92) * hot * 1.6 * a) * a * a * 2.2;
    gl_FragColor = vec4(c * uOpacity, 1.0);
  }
`;

const headVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const headFragment = /* glsl */ `
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    vec2 q = (vUv - 0.5) * 2.0;
    float d = length(q);
    float core = exp(-d * d * 40.0) * 3.2;
    float halo = exp(-d * 4.5) * 0.4 * smoothstep(1.0, 0.6, d);
    float flare = exp(-abs(q.y) * 70.0) * exp(-abs(q.x) * 3.0) * 0.7;
    vec3 c = vec3(1.0, 0.96, 0.9) * core + vec3(0.78, 0.68, 1.0) * (halo + flare);
    gl_FragColor = vec4(c * uOpacity, 1.0);
  }
`;

const sparkVertex = /* glsl */ `
  uniform vec3 uHead;
  uniform vec3 uDir;
  uniform float uLen;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uOpacity;
  attribute float aSeed;
  attribute float aSide;
  varying float vAlpha;
  void main() {
    // Each spark falls off the head and drifts back along the trail, then starts again.
    float t = fract(aSeed * 7.13 + uTime * (0.35 + aSeed * 0.3));
    vec3 perp = normalize(vec3(-uDir.y, uDir.x, 0.0));
    vec3 p = uHead - uDir * t * uLen * 1.1 + perp * (aSide - 0.5) * 0.3 * t + vec3(0.0, -0.12 * t * t, 0.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = (1.5 + aSeed * 3.0) * (1.0 - t) * uPixelRatio * (8.0 / -mv.z);
    vAlpha = (1.0 - t) * uOpacity;
  }
`;

const sparkFragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d) * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vec3(1.0, 0.82, 0.55) * a * 1.8, 1.0);
  }
`;

function buildSparks(count: number): THREE.BufferGeometry {
  const random = createRandom(909);
  const seeds = new Float32Array(count);
  const sides = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    seeds[i] = random();
    sides[i] = random();
  }
  const g = new THREE.BufferGeometry();
  // Positions are computed in the shader; the attribute only sets the vertex count.
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
  g.setAttribute("aSide", new THREE.BufferAttribute(sides, 1));
  return g;
}

/**
 * Scene 6 opens with a comet that rises from the sea bed and leaves through the
 * surface; the camera follows it up, back to the pendant.
 */
export function Comet({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const group = useRef<THREE.Group>(null);
  const trail = useRef<THREE.ShaderMaterial>(null);
  const head = useRef<THREE.Mesh>(null);
  const headMat = useRef<THREE.ShaderMaterial>(null);
  const sparks = useRef<THREE.ShaderMaterial>(null);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const portrait = aspect < 1.05;
  const frame = viewSizeAt(COMET_Z, aspect);

  // A gentle curve from the lower left, up past the bubble, out through the top.
  const path = useMemo(() => {
    const cx = (x: number) => x * frame.w;
    const cy = (y: number) => VIEW_CENTER_Y + y * frame.h;
    return portrait
      ? [new THREE.Vector3(cx(-0.42), cy(-0.38), COMET_Z), new THREE.Vector3(cx(-0.05), cy(0.0), COMET_Z), new THREE.Vector3(cx(0.32), cy(0.8), COMET_Z)]
      : [new THREE.Vector3(cx(-0.4), cy(-0.42), COMET_Z), new THREE.Vector3(cx(0.02), cy(-0.08), COMET_Z), new THREE.Vector3(cx(0.3), cy(0.8), COMET_Z)];
  }, [frame.w, frame.h, portrait]);

  const sparkGeometry = useMemo(() => buildSparks(light ? 40 : 90), [light]);
  useEffect(() => () => sparkGeometry.dispose(), [sparkGeometry]);

  const shared = useMemo(
    () => ({
      uHead: { value: new THREE.Vector3() },
      uDir: { value: new THREE.Vector3(0, 1, 0) },
      uLen: { value: frame.h * 0.42 },
      uWidth: { value: portrait ? 0.07 : 0.09 },
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPixelRatio: { value: 1 },
    }),
    [frame.h, portrait],
  );
  const headUniforms = useMemo(() => ({ uOpacity: { value: 0 } }), []);

  useFrame((state) => {
    const c = phases(scrollProgress()).comet;
    const shown = c > 0 && c < 1;
    if (group.current) group.current.visible = shown;
    if (!shown) return;

    const [p0, p1, p2] = path;
    const u = 1 - c;
    const pos = new THREE.Vector3()
      .addScaledVector(p0, u * u)
      .addScaledVector(p1, 2 * u * c)
      .addScaledVector(p2, c * c);
    const dir = new THREE.Vector3()
      .addScaledVector(new THREE.Vector3().subVectors(p1, p0), 2 * u)
      .addScaledVector(new THREE.Vector3().subVectors(p2, p1), 2 * c)
      .normalize();
    // The tail grows out of the sea bed instead of popping in at full length.
    const opacity = Math.min(1, c / 0.08) * Math.min(1, (1 - c) / 0.05);
    const t = reducedMotion ? 0 : state.clock.elapsedTime;

    for (const m of [trail.current, sparks.current]) {
      if (!m) continue;
      m.uniforms.uHead.value.copy(pos);
      m.uniforms.uDir.value.copy(dir);
      m.uniforms.uTime.value = t;
      m.uniforms.uOpacity.value = opacity;
      m.uniforms.uLen.value = frame.h * 0.42 * Math.min(1, c / 0.25 + 0.2);
      m.uniforms.uPixelRatio.value = state.viewport.dpr;
    }
    if (head.current) head.current.position.copy(pos);
    if (headMat.current) headMat.current.uniforms.uOpacity.value = opacity;
  });

  return (
    <group ref={group} visible={false}>
      <mesh frustumCulled={false} renderOrder={11}>
        <planeGeometry args={[1, 1, 64, 1]} />
        <shaderMaterial
          ref={trail}
          vertexShader={trailVertex}
          fragmentShader={trailFragment}
          uniforms={shared}
          transparent
          depthWrite={false}
          depthTest={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={head} scale={portrait ? 0.7 : 0.9} frustumCulled={false} renderOrder={11}>
        <planeGeometry args={[1, 1]} />
        <shaderMaterial
          ref={headMat}
          vertexShader={headVertex}
          fragmentShader={headFragment}
          uniforms={headUniforms}
          transparent
          depthWrite={false}
          depthTest={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <points geometry={sparkGeometry} frustumCulled={false} renderOrder={11}>
        <shaderMaterial
          ref={sparks}
          vertexShader={sparkVertex}
          fragmentShader={sparkFragment}
          uniforms={shared}
          transparent
          depthWrite={false}
          depthTest={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
