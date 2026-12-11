"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { display, mono } from "@/app/fonts";
import { Chain } from "../scene/Chain";
import { FresnelRimMaterial } from "../scene/FresnelRim";
import { GlassLighting } from "../scene/GlassLighting";
import { createRandom } from "../scene/GoldDust";
import { CARD_H, CARD_W, TEX_H, TEX_W, createCardShell, drawCard, imageFragment, textFragment, uvVertex } from "../scene/WorkspaceCard";
import { WORKSPACES } from "../scene/stage";

/** One glass workspace card hanging from the chain, as on the landing page, but light: no post-processing. */
function HangingCard({ index }: { index: number }) {
  const ws = WORKSPACES[index]!;
  const group = useRef<THREE.Group>(null);
  const image = useRef<THREE.ShaderMaterial>(null);
  const text = useRef<THREE.ShaderMaterial>(null);
  const arrived = useRef<number | null>(null);
  const shell = useMemo(() => createCardShell(), []);
  const [texture] = useState(() => {
    const canvas = document.createElement("canvas");
    canvas.width = TEX_W;
    canvas.height = TEX_H;
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });
  const imageUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uA: { value: new THREE.Vector3(...ws.palette[0]) },
      uB: { value: new THREE.Vector3(...ws.palette[1]) },
      uC: { value: new THREE.Vector3(...ws.palette[2]) },
      uPattern: { value: ws.pattern },
      uFocus: { value: 1 },
      uSmear: { value: 0 },
    }),
    [ws],
  );
  const textUniforms = useMemo(() => ({ uMap: { value: texture }, uOpacity: { value: 1 }, uSmear: { value: 0 }, uSheen: { value: -1 } }), [texture]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([document.fonts.load(`700 64px ${display.style.fontFamily}`), document.fonts.load(`400 16px ${mono.style.fontFamily}`)]).then(() => {
      if (cancelled) return;
      drawCard(texture.image as HTMLCanvasElement, ws, index, ws.name.toUpperCase(), 34);
      texture.needsUpdate = true;
    });
    return () => {
      cancelled = true;
    };
  }, [texture, ws, index]);
  useEffect(
    () => () => {
      texture.dispose();
      shell.dispose();
    },
    [texture, shell],
  );

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    arrived.current ??= t;
    if (group.current) {
      // A slow swing on the chain, leaning a little towards the pointer.
      const g = group.current;
      g.rotation.y = Math.sin(t * 0.45) * 0.22 + state.pointer.x * 0.18;
      g.rotation.x = -state.pointer.y * 0.08;
      g.position.y = Math.sin(t * 0.8) * 0.04;
    }
    if (image.current) image.current.uniforms.uTime.value = t;
    if (text.current) {
      const sheen = (t - arrived.current - 0.4) / 1.1;
      text.current.uniforms.uSheen.value = sheen >= 0 && sheen < 1 ? -0.5 + sheen * 2 : -1;
    }
  });

  return (
    <group ref={group}>
      {/* The chain runs behind the card, as it does through the carousel on the landing page. */}
      <group position={[0, 0, -0.2]}>
        <Chain top={7} bottom={-0.2} />
      </group>
      <mesh>
        <planeGeometry args={[CARD_W - 0.14, CARD_H - 0.14]} />
        <shaderMaterial ref={image} vertexShader={uvVertex} fragmentShader={imageFragment} uniforms={imageUniforms} side={THREE.DoubleSide} />
      </mesh>
      <mesh geometry={shell}>
        <meshPhysicalMaterial
          color="#f6f2ff"
          transmission={1}
          roughness={0.2}
          thickness={0.35}
          ior={1.45}
          iridescence={0.6}
          iridescenceIOR={1.3}
          clearcoat={1}
          clearcoatRoughness={0.05}
          envMapIntensity={1.6}
          attenuationColor="#ece4ff"
          attenuationDistance={2}
        />
      </mesh>
      <mesh geometry={shell} scale={1.004}>
        <FresnelRimMaterial power={2.2} strength={1.1} iridescence={0.5} />
      </mesh>
      <mesh position={[0, 0, 0.066]}>
        <planeGeometry args={[CARD_W, CARD_H]} />
        <shaderMaterial ref={text} vertexShader={uvVertex} fragmentShader={textFragment} uniforms={textUniforms} transparent depthWrite={false} />
      </mesh>
    </group>
  );
}

/** A few hundred specks drifting behind the card. */
function Dust() {
  const points = useRef<THREE.Points>(null);
  const geometry = useMemo(() => {
    const random = createRandom(2026);
    const positions = new Float32Array(420 * 3);
    for (let i = 0; i < 420; i++) {
      positions[i * 3] = (random() - 0.5) * 9;
      positions[i * 3 + 1] = (random() - 0.5) * 6;
      positions[i * 3 + 2] = -1 - random() * 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useFrame((state) => {
    if (points.current) points.current.rotation.y = state.clock.elapsedTime * 0.015;
  });
  return (
    <points ref={points} geometry={geometry}>
      <pointsMaterial color="#d9c9ff" size={0.025} sizeAttenuation transparent opacity={0.55} depthWrite={false} />
    </points>
  );
}

export default function FeatureScene({ index }: { index: number }) {
  return (
    <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0, 4.2], fov: 35 }} gl={{ antialias: true, alpha: true }}>
      <GlassLighting />
      <ambientLight intensity={0.2} />
      <Dust />
      <HangingCard index={index} />
    </Canvas>
  );
}
