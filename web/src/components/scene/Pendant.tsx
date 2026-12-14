"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { MeshTransmissionMaterial } from "@react-three/drei";
import * as THREE from "three";
import { createDropGeometry } from "./dropShape";
import { FresnelRimMaterial } from "./FresnelRim";
import {
  DROP_HEIGHT_UNITS,
  DROP_SCALE,
  HERO_DROP_Z,
  PENDANT_DROP_Y as DROP_Y,
  VIEW_CENTER_Y,
  heroLayout,
  pendantWorld,
  phases,
  scrollProgress,
  viewSizeAt,
  smooth,
} from "./stage";

const DROP_BOTTOM = DROP_Y - 0.36;
/** How far above its resting place the pendant starts when it comes back at the end (local units). */
const RETURN_DROP = 3.2;
/** On tall screens the closing copy sits low, so the returning pendant hangs a little higher. */
const PORTRAIT_LIFT = 0.42;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Closed figure-eight loop that hangs from the bottom of the drop:
 * it crosses just below the drop, then opens into a long tear-shaped loop
 * that runs off the bottom of the frame, as in the reference pendant.
 */
function createLoopCurve(): THREE.CatmullRomCurve3 {
  const top = DROP_BOTTOM;
  const points = [
    new THREE.Vector3(0, top, 0),
    new THREE.Vector3(0.12, top - 0.18, 0.05),
    new THREE.Vector3(0.0, top - 0.48, 0.02),
    new THREE.Vector3(-0.36, top - 1.05, -0.04),
    new THREE.Vector3(-0.7, top - 1.9, 0.05),
    new THREE.Vector3(-0.62, top - 2.85, 0.0),
    new THREE.Vector3(0, top - 3.45, -0.05),
    new THREE.Vector3(0.62, top - 2.85, 0.0),
    new THREE.Vector3(0.7, top - 1.9, -0.05),
    new THREE.Vector3(0.36, top - 1.05, 0.04),
    new THREE.Vector3(0.0, top - 0.48, -0.02),
    new THREE.Vector3(-0.12, top - 0.18, -0.05),
  ];
  return new THREE.CatmullRomCurve3(points, true, "centripetal");
}

export function Pendant({ reducedMotion }: { reducedMotion: boolean }) {
  const dropRef = useRef<THREE.Group>(null);
  /** The drop's turn around its vertical axis, kept apart so the hero can bring it to rest. */
  const spin = useRef(0);
  const glassRef = useRef<THREE.Mesh>(null);
  const loopRef = useRef<THREE.Group>(null);

  const dropGeometry = useMemo(() => createDropGeometry(), []);
  const loopGeometry = useMemo(
    () => new THREE.TubeGeometry(createLoopCurve(), 480, 0.011, 10, true),
    [],
  );

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    const ph = phases(scrollProgress());
    const aspect = state.size.width / Math.max(1, state.size.height);
    const lift = aspect < 1.05 ? PORTRAIT_LIFT * ph.home : 0;

    if (dropRef.current) {
      // Hero pose in world space, converted into the pendant world's local space.
      const layout = heroLayout(aspect);
      const view = viewSizeAt(HERO_DROP_Z, aspect);
      const world = pendantWorld(ph.descend);
      const heroX = (layout.drop.x * view.w) / world.scale;
      // The hero drop leaves upward with the hero panel.
      const heroWorldY = VIEW_CENTER_Y + layout.drop.y * view.h + ph.exit * view.h * 1.4;
      const heroY = (heroWorldY - world.y) / world.scale;
      const heroZ = HERO_DROP_Z / world.scale;
      const heroScale = (layout.drop.height * view.h) / DROP_HEIGHT_UNITS / world.scale;

      if (ph.home > 0) {
        // Closing scene: the pendant comes back down into its first pose, so the page loops.
        const bob = reducedMotion ? 0 : Math.sin(t * 0.8) * 0.012;
        dropRef.current.position.set(0, DROP_Y + (1 - ph.home) * RETURN_DROP + lift + bob, 0);
        dropRef.current.scale.setScalar(DROP_SCALE);
      } else {
        const bob = reducedMotion ? 0 : Math.sin(t * 0.8) * 0.012 * (1 - ph.hero);
        dropRef.current.position.set(
          lerp(0, heroX, ph.hero),
          lerp(DROP_Y, heroY, ph.hero) + bob,
          lerp(0, heroZ, ph.hero),
        );
        dropRef.current.scale.setScalar(lerp(DROP_SCALE, heroScale, ph.hero));
      }
      // Slow spin on the vertical axis, as in the reference pendant; faster while it bursts.
      // In the hero it winds down and comes to rest facing the reader (seen edge-on it reads as a
      // sliver, not as the Nythra drop), with a slight sway; it picks the spin up again as the hero leaves.
      const settle = ph.home > 0 ? 0 : smooth(0.35, 1, ph.hero) * (1 - smooth(0, 0.35, ph.exit));
      if (!reducedMotion) {
        spin.current += delta * (0.6 + ph.flash * 2.4) * (1 - settle);
        const front = Math.round(spin.current / (Math.PI * 2)) * Math.PI * 2;
        spin.current += (front - spin.current) * (1 - Math.exp(-delta * 3)) * settle;
      }
      const sway = reducedMotion ? 0 : Math.sin(t * 0.5) * 0.22 * settle;
      dropRef.current.rotation.y = spin.current + sway;
    }

    const back = ph.home > 0.001;
    const dropShown = ph.exit < 0.999 || back;
    if (dropRef.current) dropRef.current.visible = dropShown;
    // The glass material renders the whole scene into its own buffers every frame unless the
    // material itself is hidden; hiding only the group is not enough.
    if (glassRef.current) (glassRef.current.material as THREE.Material).visible = dropShown;

    // The loop vanishes inside the flash; the drop carries on into the hero.
    if (loopRef.current) {
      loopRef.current.visible = ph.spread < 0.25 || back;
      loopRef.current.position.y = back ? (1 - ph.home) * RETURN_DROP + lift : 0;
    }

    if (reducedMotion) return;
    if (loopRef.current) {
      loopRef.current.rotation.z = Math.sin(t * 0.45) * 0.02;
      loopRef.current.rotation.y = Math.sin(t * 0.3) * 0.1;
    }
  });

  return (
    <group>
      <group ref={dropRef} position={[0, DROP_Y, 0]} scale={DROP_SCALE}>
        <mesh ref={glassRef} geometry={dropGeometry}>
          <MeshTransmissionMaterial
            samples={6}
            resolution={512}
            transmission={1}
            thickness={0.12}
            roughness={0.02}
            ior={1.4}
            chromaticAberration={0.5}
            anisotropicBlur={0.1}
            distortion={0.15}
            distortionScale={0.4}
            temporalDistortion={0.05}
            iridescence={1}
            iridescenceIOR={1.3}
            iridescenceThicknessMinimum={120}
            iridescenceThicknessMaximum={900}
            clearcoat={1}
            clearcoatRoughness={0.03}
            envMapIntensity={3}
            color="#ffffff"
            attenuationColor="#ffffff"
            backside
            backsideThickness={0.1}
          />
        </mesh>
        <mesh geometry={dropGeometry} scale={1.002}>
          <FresnelRimMaterial power={2.6} strength={1.8} iridescence={0.4} />
        </mesh>
      </group>

      <group ref={loopRef}>
        <mesh geometry={loopGeometry}>
          <meshPhysicalMaterial
            color="#ffffff"
            transmission={1}
            thickness={0.05}
            roughness={0.04}
            ior={1.5}
            iridescence={1}
            iridescenceIOR={1.25}
            iridescenceThicknessMinimum={100}
            iridescenceThicknessMaximum={800}
            clearcoat={1}
            envMapIntensity={2.5}
          />
        </mesh>
        <mesh geometry={loopGeometry}>
          <FresnelRimMaterial power={1.4} strength={1.4} iridescence={0.4} />
        </mesh>
      </group>
    </group>
  );
}
