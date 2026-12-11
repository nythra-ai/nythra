"use client";

import { Environment, Lightformer } from "@react-three/drei";

/** Studio lighting built from light cards, so no HDR file has to be downloaded. */
export function GlassLighting() {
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

