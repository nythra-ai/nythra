"use client";

import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import * as THREE from "three";

const LINK_RADIUS = 0.24;
const LINK_TUBE = 0.075;
const LINK_STRETCH = 1.55;
/** Centre-to-centre distance; less than a link's length so neighbours interlock. */
export const LINK_SPACING = 0.62;

/**
 * A vertical chain of oval links, each turned 90° from the last.
 * Chrome with a thin-film sheen; the column the carousel turns around.
 */
/**
 * Links are laid out top to bottom, so showing fewer instances (`mesh.count`) shortens the chain from below.
 */
export function Chain({ top, bottom, meshRef }: { top: number; bottom: number; meshRef?: RefObject<THREE.InstancedMesh | null> }) {
  const own = useRef<THREE.InstancedMesh>(null);
  const mesh = meshRef ?? own;
  const count = Math.ceil((top - bottom) / LINK_SPACING) + 1;

  const geometry = useMemo(() => {
    const g = new THREE.TorusGeometry(LINK_RADIUS, LINK_TUBE, 20, 48);
    g.scale(1, LINK_STRETCH, 1);
    return g;
  }, []);

  useLayoutEffect(() => {
    if (!mesh.current) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const pos = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < count; i++) {
      // A slight twist down the chain so the highlights do not repeat exactly.
      e.set(0, (i % 2) * (Math.PI / 2) + i * 0.06, 0);
      q.setFromEuler(e);
      pos.set(0, top - i * LINK_SPACING, 0);
      m.compose(pos, q, one);
      mesh.current.setMatrixAt(i, m);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [count, top, mesh]);

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshPhysicalMaterial
        color="#f3e4ff"
        metalness={1}
        roughness={0.14}
        iridescence={1}
        iridescenceIOR={1.7}
        iridescenceThicknessMinimum={180}
        iridescenceThicknessMaximum={720}
        clearcoat={1}
        clearcoatRoughness={0.08}
        envMapIntensity={2.2}
      />
    </instancedMesh>
  );
}
