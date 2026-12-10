import * as THREE from "three";

/**
 * The Nythra drop, traced from the logo path (viewBox 0 0 160 200, y pointing down).
 * Outline: M80 6 C84 18 102.6 49.3 125.6 68.6 A71 71 0 1 1 34.4 68.6 C57.4 49.3 76 18 80 6 Z
 * Hole: circle r28 at (80, 120).
 * Y is flipped so the tip points up in three.js space.
 */
export function createDropShape(holeRadius = 28): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(80, -6);
  shape.bezierCurveTo(84, -18, 102.6, -49.3, 125.6, -68.6);
  // The arc's centre sits 54.4 below the chord between the two shoulders.
  const start = Math.atan2(54.4, 45.6);
  const end = Math.atan2(54.4, -45.6);
  shape.absarc(80, -123, 71, start, end, true);
  shape.bezierCurveTo(57.4, -49.3, 76, -18, 80, -6);

  const hole = new THREE.Path();
  hole.absarc(80, -120, holeRadius, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return shape;
}

export function createDropGeometry(): THREE.ExtrudeGeometry {
  const geometry = new THREE.ExtrudeGeometry(createDropShape(), {
    depth: 22,
    bevelEnabled: true,
    bevelThickness: 9,
    bevelSize: 6,
    bevelSegments: 10,
    curveSegments: 72,
  });
  geometry.center();
  geometry.computeVertexNormals();
  return geometry;
}
