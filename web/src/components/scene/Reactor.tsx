"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { sceneAnchors } from "./anchors";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Crystals } from "./Crystals";
import { createRandom } from "./GoldDust";
import { VIEW_CENTER_Y, phases, scrollProgress, viewSizeAt } from "./stage";

/** The chamber turns with scroll; this is its angle, shared so the drop can stay facing us. */
function chamberAngle(orbit: number): number {
  return 0.35 + orbit * 0.4;
}

const FLOOR_Y = -1.25;
const TOP_Y = 1.32;
const REACTOR_Z = -1.6;
/** How far the camera sinks past the reactor before the sea scene settles (dive at p ≈ 9.9). */
const DIVE_HOLD = 0.97;
/** On tall screens the reactor is drawn smaller, so it stops lower to keep its cables in the water. */
const DIVE_HOLD_PORTRAIT = 0.62;
/** Bright enough to bloom; tone mapping is off for these. */
const GLOW = new THREE.Color(1.5, 1.15, 2.6);

const uvVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    vUv = uv;
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Octagonal chamber: dark panels with seams, lit violet around the reactor's height. */
const roomFragment = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos;
  void main() {
    float u = fract(vUv.x * 8.0);
    float seam = smoothstep(0.025, 0.0, u) + smoothstep(0.975, 1.0, u);
    float h = vPos.y;
    float gh = (h + 0.2) / 2.4;
    float glow = exp(-gh * gh);
    float band = smoothstep(0.03, 0.0, abs(fract(h * 0.7) - 0.5) - 0.46);
    vec3 col = vec3(0.004, 0.002, 0.01);
    col += vec3(0.02, 0.007, 0.045) * glow;
    col += vec3(0.04, 0.022, 0.08) * (seam + band * 0.6) * glow;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Wet floor: a dark, slightly uneven film over the mirrored reactor below it. */
const floorFragment = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    float d = length(vUv - 0.5) * 2.0;
    float n = noise(vUv * 38.0 + vec2(uTime * 0.04, 0.0)) * 0.6 + noise(vUv * 9.0) * 0.4;
    vec3 col = vec3(0.004, 0.003, 0.009) + vec3(0.03, 0.012, 0.06) * exp(-d * d * 5.0);
    float alpha = mix(0.66, 0.97, smoothstep(0.15, 0.85, d)) + (n - 0.5) * 0.14;
    gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
  }
`;

/** Cables: most sag from the top ring to the floor; some run up out of frame. */
function buildCables(): { dark: THREE.BufferGeometry; lit: THREE.BufferGeometry } {
  const random = createRandom(4242);
  const dark: THREE.BufferGeometry[] = [];
  const lit: THREE.BufferGeometry[] = [];
  const total = 40;
  for (let i = 0; i < total; i++) {
    const a = (i / total) * Math.PI * 2 + (random() - 0.5) * 0.25;
    const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const start = out.clone().multiplyScalar(1.12).setY(TOP_Y - 0.02);
    let points: THREE.Vector3[];
    if (random() < 0.32) {
      const lean = 0.9 + random() * 1.2;
      points = [
        start,
        out.clone().multiplyScalar(1.25).setY(TOP_Y + 0.9),
        out.clone().multiplyScalar(lean).setY(TOP_Y + 3.2),
        out.clone().multiplyScalar(lean * 0.8).setY(TOP_Y + 7),
      ];
    } else {
      const a2 = a + (random() - 0.5) * 0.5;
      const out2 = new THREE.Vector3(Math.cos(a2), 0, Math.sin(a2));
      const reach = 2.1 + random() * 1.6;
      points = [
        start,
        out.clone().multiplyScalar(1.5 + random() * 0.4).setY(TOP_Y - 0.25 - random() * 0.3),
        out2.clone().multiplyScalar(reach - 0.4).setY(FLOOR_Y + 0.15 + random() * 0.3),
        out2.clone().multiplyScalar(reach).setY(FLOOR_Y + 0.01),
      ];
    }
    const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
    const tube = new THREE.TubeGeometry(curve, 48, 0.008 + random() * 0.012, 6, false);
    (i % 6 === 0 ? lit : dark).push(tube);
  }
  const merged = { dark: mergeGeometries(dark)!, lit: mergeGeometries(lit)! };
  [...dark, ...lit].forEach((g) => g.dispose());
  return merged;
}

/** Rocks scattered on the floor around the platform. */
function buildRocks(): { position: [number, number, number]; scale: [number, number, number]; rotation: number }[] {
  const random = createRandom(99);
  return Array.from({ length: 18 }, () => {
    const a = random() * Math.PI * 2;
    const r = 1.45 + random() * 1.9;
    const s = 0.07 + random() * 0.2;
    return {
      position: [Math.cos(a) * r, FLOOR_Y + s * 0.25, Math.sin(a) * r] as [number, number, number],
      scale: [s * (1 + random() * 0.6), s * 0.6, s] as [number, number, number],
      rotation: random() * Math.PI,
    };
  });
}

/** Everything that stands in the chamber; drawn twice, once mirrored under the floor. */
function ReactorBody({
  cables,
  rocks,
  crystalCount,
  reducedMotion,
}: {
  cables: { dark: THREE.BufferGeometry; lit: THREE.BufferGeometry };
  rocks: ReturnType<typeof buildRocks>;
  crystalCount: number;
  reducedMotion: boolean;
}) {
  const posts = Array.from({ length: 8 }, (_, i) => (i / 8) * Math.PI * 2 + Math.PI / 8);
  const postHeight = TOP_Y - (FLOOR_Y + 0.14);
  const facing = useRef<THREE.Group>(null);
  useFrame((state) => {
    if (!facing.current) return;
    // Cancel the chamber's turn so the drop stays readable, with a gentle sway.
    const sway = reducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 0.3) * 0.3;
    facing.current.rotation.y = -chamberAngle(phases(scrollProgress()).orbit) + sway;
  });
  return (
    <group>
      {/* Crown: two stacked discs, a rim and a glowing ring underneath. */}
      <mesh position={[0, TOP_Y + 0.06, 0]}>
        <cylinderGeometry args={[1.3, 1.3, 0.1, 72]} />
        <meshStandardMaterial color="#8d86a0" metalness={1} roughness={0.28} envMapIntensity={1.3} />
      </mesh>
      <mesh position={[0, TOP_Y + 0.22, 0]}>
        <cylinderGeometry args={[0.85, 0.95, 0.18, 72]} />
        <meshStandardMaterial color="#6f6884" metalness={1} roughness={0.32} envMapIntensity={1.2} />
      </mesh>
      <mesh position={[0, TOP_Y - 0.04, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.22, 0.045, 16, 96]} />
        <meshStandardMaterial color="#b4acc6" metalness={1} roughness={0.18} envMapIntensity={1.6} />
      </mesh>
      <mesh position={[0, TOP_Y - 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.98, 0.012, 8, 96]} />
        <meshBasicMaterial color={GLOW} toneMapped={false} />
      </mesh>

      {/* Posts between crown and platform. */}
      {posts.map((a) => (
        <mesh key={a} position={[Math.cos(a) * 1.12, FLOOR_Y + 0.14 + postHeight / 2, Math.sin(a) * 1.12]}>
          <cylinderGeometry args={[0.016, 0.016, postHeight, 8]} />
          <meshStandardMaterial color="#a39bb6" metalness={1} roughness={0.22} envMapIntensity={1.4} />
        </mesh>
      ))}

      {/* Platform with a glowing rim. */}
      <mesh position={[0, FLOOR_Y + 0.07, 0]}>
        <cylinderGeometry args={[1.22, 1.3, 0.14, 72]} />
        <meshStandardMaterial color="#3a3446" metalness={0.9} roughness={0.35} envMapIntensity={1} />
      </mesh>
      <mesh position={[0, FLOOR_Y + 0.145, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[1.06, 0.012, 8, 96]} />
        <meshBasicMaterial color={GLOW} toneMapped={false} />
      </mesh>

      <mesh geometry={cables.dark}>
        <meshStandardMaterial color="#2a2533" metalness={0.8} roughness={0.35} envMapIntensity={1.2} />
      </mesh>
      <mesh geometry={cables.lit}>
        <meshStandardMaterial color="#b98ad8" emissive="#a05cc8" emissiveIntensity={0.6} roughness={0.4} />
      </mesh>

      {rocks.map((rock, i) => (
        <mesh key={i} position={rock.position} scale={rock.scale} rotation={[0.3, rock.rotation, 0.2]}>
          <dodecahedronGeometry args={[1, 0]} />
          <meshStandardMaterial color="#1c1628" roughness={0.55} metalness={0.3} flatShading />
        </mesh>
      ))}

      <group ref={facing}>
        <Crystals count={crystalCount} reducedMotion={reducedMotion} />
      </group>
    </group>
  );
}

/**
 * The engine room: a reactor whose crystals assemble into the Nythra drop,
 * standing on a wet floor inside an octagonal chamber.
 */
export function Reactor({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const outer = useRef<THREE.Group>(null);
  const turn = useRef<THREE.Group>(null);
  const floor = useRef<THREE.ShaderMaterial>(null);
  const lights = useRef<THREE.Group>(null);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const portrait = aspect < 1.05;
  const scale = portrait ? Math.min(1, Math.max(0.5, aspect * 1.25)) : 1;
  const frame = viewSizeAt(REACTOR_Z, aspect);
  const axisX = portrait ? 0 : frame.w * 0.1;

  const cables = useMemo(() => buildCables(), []);
  const rocks = useMemo(() => buildRocks(), []);
  useEffect(
    () => () => {
      cables.dark.dispose();
      cables.lit.dispose();
    },
    [cables],
  );
  const floorUniforms = useMemo(() => ({ uTime: { value: 0 } }), []);
  const crystalCount = light ? 380 : 720;

  const crown = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const ph = phases(scrollProgress());
    // The room stays in view under water until the veil falls, so the cables keep hanging into the sea.
    const shown = ph.leave > 0.001 && ph.surface < 0.999;
    const sunk = Math.min(ph.dive, portrait ? DIVE_HOLD_PORTRAIT : DIVE_HOLD);
    if (outer.current) {
      outer.current.visible = shown;
      // Rises from below as the camera follows the cables down; later the camera sinks past the floor
      // and stops partway, with the room above and its cables reaching down into the water.
      outer.current.position.y =
        VIEW_CENTER_Y + (portrait ? 0.35 : 0.05) - (1 - ph.leave) * frame.h * 1.7 + sunk * frame.h * 1.9;
      // Tell the carousel's chain where the crown is, so it always runs into it.
      outer.current.updateMatrixWorld();
      sceneAnchors.crownY = outer.current.localToWorld(crown.set(0, TOP_Y + 0.2, 0)).y;
      sceneAnchors.crownShown = shown;
    }
    if (turn.current) {
      const idle = reducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 0.2) * 0.05;
      turn.current.rotation.y = chamberAngle(ph.orbit) + idle;
    }
    if (floor.current) floor.current.uniforms.uTime.value = state.clock.elapsedTime;
    // Lights stay in the scene (so shaders never recompile) but go dark when unseen.
    lights.current?.children.forEach((child) => {
      const l = child as THREE.PointLight;
      l.intensity = shown ? (l.userData.base as number) * (0.4 + 0.6 * ph.assemble) : 0;
    });
  });

  return (
    <group ref={outer} position={[axisX, VIEW_CENTER_Y - 6, REACTOR_Z]} scale={scale} rotation={[0.14, 0, 0]} visible={false}>
      <group ref={turn}>
        {/* Tall enough that its ends never show while the room rises into view. */}
        <mesh>
          <cylinderGeometry args={[5.2, 5.2, 30, 8, 1, true]} />
          <shaderMaterial vertexShader={uvVertex} fragmentShader={roomFragment} side={THREE.BackSide} />
        </mesh>

        <ReactorBody cables={cables} rocks={rocks} crystalCount={crystalCount} reducedMotion={reducedMotion} />
        {/* Reflection: the same reactor mirrored under the floor, seen through the wet film. */}
        <group position={[0, FLOOR_Y * 2, 0]} scale={[1, -1, 1]}>
          <ReactorBody cables={cables} rocks={rocks} crystalCount={crystalCount} reducedMotion={reducedMotion} />
        </group>

        <mesh position={[0, FLOOR_Y, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[5.2, 64]} />
          <shaderMaterial
            ref={floor}
            vertexShader={uvVertex}
            fragmentShader={floorFragment}
            uniforms={floorUniforms}
            transparent
            depthWrite={false}
          />
        </mesh>

        <group ref={lights}>
          <pointLight position={[0, 0.1, 0.4]} color="#b9a6f0" intensity={0} distance={6} decay={1.6} userData={{ base: 5 }} />
          <pointLight position={[0, FLOOR_Y + 0.7, 0.6]} color="#ff7ac8" intensity={0} distance={4} decay={1.8} userData={{ base: 2.2 }} />
          <pointLight position={[0, TOP_Y - 0.3, 0]} color="#8fb4ff" intensity={0} distance={4} decay={1.8} userData={{ base: 4 }} />
        </group>
      </group>
    </group>
  );
}
