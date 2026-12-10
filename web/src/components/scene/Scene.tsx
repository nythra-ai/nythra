"use client";

import { Suspense, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer, PerformanceMonitor } from "@react-three/drei";
import {
  Bloom,
  ChromaticAberration,
  EffectComposer,
  Noise,
  Vignette,
} from "@react-three/postprocessing";
import type { BloomEffect } from "postprocessing";
import * as THREE from "three";
import { Pendant } from "./Pendant";
import { GoldDust } from "./GoldDust";
import { Atmosphere } from "./Atmosphere";
import { Flare } from "./Flare";
import { HeroPanel } from "./HeroPanel";
import { Carousel } from "./Carousel";
import { Reactor } from "./Reactor";
import { Lab } from "./Lab";
import { Comet } from "./Comet";
import { PENDANT_DROP_Y, VIEW_CENTER_Y, pendantWorld, phases, scrollProgress } from "./stage";

/** Pendant, dust and flare move together as the camera closes in on the drop. */
function PendantWorld({ children }: { children: ReactNode }) {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!group.current) return;
    const world = pendantWorld(phases(scrollProgress()).descend);
    group.current.position.y = world.y;
    group.current.scale.setScalar(world.scale);
  });
  return <group ref={group}>{children}</group>;
}

/**
 * A dark veil just in front of the camera that hides the cut from the sea bed back
 * to the pendant, like breaking through the surface at night. The comet draws above it.
 */
function Veil() {
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const v = phases(scrollProgress()).veil;
    if (mesh.current) mesh.current.visible = v > 0.001;
    if (mat.current) mat.current.opacity = v;
  });
  return (
    <mesh ref={mesh} position={[0, 0.1, 4.6]} renderOrder={10} visible={false}>
      <planeGeometry args={[6, 4]} />
      <meshBasicMaterial ref={mat} color="#03050b" transparent opacity={0} depthTest={false} depthWrite={false} />
    </mesh>
  );
}

/** Post-processing; the bloom swells with the burst. */
function Effects() {
  const bloom = useRef<BloomEffect>(null);
  useFrame(() => {
    if (bloom.current) bloom.current.intensity = 1.1 + phases(scrollProgress()).flash * 0.7;
  });
  return (
    <EffectComposer multisampling={4}>
      <Bloom ref={bloom} mipmapBlur intensity={1.1} luminanceThreshold={0.55} luminanceSmoothing={0.2} />
      <ChromaticAberration offset={new THREE.Vector2(0.00035, 0.00035)} radialModulation={false} modulationOffset={0} />
      <Noise opacity={0.035} />
      <Vignette eskil={false} offset={0.25} darkness={0.75} />
    </EffectComposer>
  );
}

/** Camera drifts a little toward the pointer, like the subtle parallax in the reference. */
function PointerParallax({ enabled }: { enabled: boolean }) {
  useFrame((state, delta) => {
    if (!enabled) return;
    const target = new THREE.Vector3(state.pointer.x * 0.25, 0.1 + state.pointer.y * 0.15, 6);
    state.camera.position.lerp(target, 1 - Math.exp(-delta * 2));
    state.camera.lookAt(0, VIEW_CENTER_Y, 0);
  });
  return null;
}

/** Studio lighting built from light cards, so no HDR file has to be downloaded. */
function GlassLighting() {
  return (
    <Environment resolution={256} frames={1}>
      <Lightformer form="rect" intensity={3} color="#ffffff" position={[0, 4, -3]} scale={[8, 1.2, 1]} />
      <Lightformer form="rect" intensity={2.4} color="#cfe8ff" position={[-5, 1, 1]} rotation-y={Math.PI / 2} scale={[6, 2, 1]} />
      <Lightformer form="rect" intensity={2.2} color="#ffd59a" position={[5, -1, 1]} rotation-y={-Math.PI / 2} scale={[6, 1.5, 1]} />
      <Lightformer form="ring" intensity={2} color="#b9a6f0" position={[0, -2, 4]} scale={3} />
      <Lightformer form="rect" intensity={1.5} color="#ff9ad5" position={[2, 3, 3]} scale={[2, 0.4, 1]} />
    </Environment>
  );
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(onChange: () => void) {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}

/** Lighter dust on small or low-power screens. This component only renders in the browser. */
function pickDustCount(): number {
  const small = window.matchMedia("(max-width: 760px)").matches;
  const cores = navigator.hardwareConcurrency ?? 8;
  return small || cores <= 4 ? 1800 : 4600;
}

/** Sharpest resolution used: 1.5 looks the same as 2 on Retina screens and costs far less. */
const DPR_MAX = 1.5;
const DPR_MIN = 1;
const DPR_STEP = 0.25;

export default function Scene() {
  const reducedMotion = useReducedMotion();
  const [dustCount] = useState(pickDustCount);
  // Resolution adapts to the device: it steps down when frames drop and back up when they recover.
  const [ceiling] = useState(() => Math.max(DPR_MIN, Math.min(DPR_MAX, window.devicePixelRatio || 1)));
  const [dpr, setDpr] = useState(ceiling);

  return (
    <Canvas
      dpr={dpr}
      camera={{ position: [0, 0.1, 6], fov: 35, near: 0.1, far: 60 }}
      gl={{ antialias: false, powerPreference: "high-performance" }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
    >
      <PerformanceMonitor
        flipflops={4}
        onDecline={() => setDpr((d) => Math.max(DPR_MIN, d - DPR_STEP))}
        onIncline={() => setDpr((d) => Math.min(ceiling, d + DPR_STEP))}
        onFallback={() => setDpr(DPR_MIN)}
      />
      <color attach="background" args={["#07050c"]} />
      <Suspense fallback={null}>
        <GlassLighting />
        <Atmosphere />
        <HeroPanel />
        <PendantWorld>
          <Pendant reducedMotion={reducedMotion} />
          <GoldDust count={dustCount} reducedMotion={reducedMotion} />
          <Flare y={PENDANT_DROP_Y} />
        </PendantWorld>
        <Carousel reducedMotion={reducedMotion} light={dustCount < 3000} />
        <Reactor reducedMotion={reducedMotion} light={dustCount < 3000} />
        <Lab reducedMotion={reducedMotion} light={dustCount < 3000} />
        <Comet reducedMotion={reducedMotion} light={dustCount < 3000} />
        <Veil />
      </Suspense>
      <PointerParallax enabled={!reducedMotion} />
      <Effects />
    </Canvas>
  );
}
