"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { createDropShape } from "./dropShape";
import { createRandom } from "./GoldDust";
import { phases, scrollProgress } from "./stage";

/** Height of the assembled drop, in reactor units. */
const DROP_HEIGHT = 1.7;
const DROP_CENTER_Y = 0.02;

type CrystalData = {
  start: Float32Array;
  target: Float32Array;
  delay: Float32Array;
  size: Float32Array;
  spin: Float32Array;
};

function insidePolygon(x: number, y: number, poly: THREE.Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * Targets fill the drop's face (with its hole), weighted toward the outline so
 * the silhouette reads crisply. Starts lie in a heap on the platform below.
 */
function buildCrystals(count: number): CrystalData {
  const random = createRandom(2718);
  const { shape: outline, holes } = createDropShape().extractPoints(48);
  const hole = holes[0];
  // Logo units: x 9..151, y -194..-6. Centre and scale into reactor units.
  const scale = DROP_HEIGHT / 188;
  const toX = (x: number) => (x - 80) * scale;
  const toY = (y: number) => (y + 100) * scale + DROP_CENTER_Y;

  const data: CrystalData = {
    start: new Float32Array(count * 3),
    target: new Float32Array(count * 3),
    delay: new Float32Array(count),
    size: new Float32Array(count),
    spin: new Float32Array(count),
  };

  for (let i = 0; i < count; i++) {
    let x = 0;
    let y = 0;
    const onEdge = random() < 0.45;
    if (onEdge) {
      // A point on the outer outline or the hole, nudged a little.
      const path = random() < 0.75 ? outline : hole;
      const k = Math.floor(random() * path.length);
      const a = path[k];
      const b = path[(k + 1) % path.length];
      const t = random();
      x = a.x + (b.x - a.x) * t + (random() - 0.5) * 6;
      y = a.y + (b.y - a.y) * t + (random() - 0.5) * 6;
    } else {
      for (let tries = 0; tries < 40; tries++) {
        x = 9 + random() * 142;
        y = -194 + random() * 188;
        if (insidePolygon(x, y, outline) && !insidePolygon(x, y, hole)) break;
      }
    }
    data.target[i * 3] = toX(x);
    data.target[i * 3 + 1] = toY(y);
    data.target[i * 3 + 2] = (random() - 0.5) * (onEdge ? 0.1 : 0.22);

    const angle = random() * Math.PI * 2;
    const reach = 0.25 + random() * 0.85;
    data.start[i * 3] = Math.cos(angle) * reach;
    data.start[i * 3 + 1] = -1.05 + random() * 0.25;
    data.start[i * 3 + 2] = Math.sin(angle) * reach;

    data.delay[i] = random();
    data.size[i] = onEdge ? 0.026 + random() * 0.03 : 0.03 + random() * 0.05;
    data.spin[i] = (random() - 0.5) * 2;
  }
  return data;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export function Crystals({ count, reducedMotion }: { count: number; reducedMotion: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const data = useMemo(() => buildCrystals(count), [count]);
  const geometry = useMemo(() => {
    const g = new THREE.OctahedronGeometry(1, 0);
    g.scale(0.7, 1.4, 0.7);
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const temp = useMemo(
    () => ({
      matrix: new THREE.Matrix4(),
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      euler: new THREE.Euler(),
      scale: new THREE.Vector3(),
    }),
    [],
  );

  useFrame((state) => {
    if (!mesh.current) return;
    const t = reducedMotion ? 0 : state.clock.elapsedTime;
    const { assemble } = phases(scrollProgress());
    const { matrix, position, quaternion, euler, scale } = temp;

    for (let i = 0; i < count; i++) {
      // Each crystal leaves the heap at its own moment, spiralling up into place.
      const k = easeInOut(Math.min(1, Math.max(0, (assemble * 1.6 - data.delay[i] * 0.6) / 1.0)));
      const swirl = (1 - k) * 2.4;
      const sx = data.start[i * 3];
      const sz = data.start[i * 3 + 2];
      const rx = sx * Math.cos(swirl) - sz * Math.sin(swirl);
      const rz = sx * Math.sin(swirl) + sz * Math.cos(swirl);
      position.set(
        rx + (data.target[i * 3] - rx) * k,
        data.start[i * 3 + 1] + (data.target[i * 3 + 1] - data.start[i * 3 + 1]) * k + Math.sin(k * Math.PI) * 0.35,
        rz + (data.target[i * 3 + 2] - rz) * k,
      );
      // Settled crystals shimmer gently; flying ones tumble.
      const spin = data.spin[i];
      euler.set(t * spin * (1.6 - k) + i, t * 0.4 * spin + i * 0.7, (1 - k) * 3 * spin);
      quaternion.setFromEuler(euler);
      const s = data.size[i] * (0.6 + 0.4 * k);
      scale.set(s, s, s);
      matrix.compose(position, quaternion, scale);
      mesh.current.setMatrixAt(i, matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} frustumCulled={false}>
      <meshPhysicalMaterial
        color="#f4ecff"
        metalness={0.15}
        roughness={0.06}
        iridescence={1}
        iridescenceIOR={1.5}
        iridescenceThicknessMinimum={150}
        iridescenceThicknessMaximum={650}
        clearcoat={1}
        emissive="#7a58e6"
        emissiveIntensity={0.22}
        envMapIntensity={2.6}
        flatShading
      />
    </instancedMesh>
  );
}
