"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { display, mono } from "@/app/fonts";
import {
  HERO_BODY,
  HERO_TITLE,
  PANEL_Z,
  VIEW_CENTER_Y,
  heroLayout,
  phases,
  scrollProgress,
  viewSizeAt,
  type HeroLayout,
} from "./stage";
import { heroAnchors } from "./anchors";

const uvVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Near-black slab with a soft light along its top edge and a cold glow on the right. */
const panelFragment = /* glsl */ `
  uniform vec2 uSize;
  uniform float uExit;
  varying vec2 vUv;
  void main() {
    float fromTop = (1.0 - vUv.y) * uSize.y;
    // Linear values: 0.0024 is roughly the page background #07050c.
    vec3 col = vec3(0.0024, 0.0016, 0.0042);
    col += vec3(0.05, 0.065, 0.08) * exp(-fromTop * 14.0);
    float right = smoothstep(0.55, 1.0, vUv.x);
    col += vec3(0.002, 0.012, 0.012) * right * exp(-fromTop * 0.6);
    col += vec3(0.006, 0.004, 0.014) * smoothstep(0.6, 0.0, vUv.x) * exp(-fromTop * 1.2);
    // Leaving: the lower part warms toward the carousel's violet and its edge dissolves,
    // so the slab melts into the room below instead of lifting off with a hard line.
    float leaving = smoothstep(0.0, 0.45, uExit);
    float low = smoothstep(0.55, 0.0, vUv.y);
    col = mix(col, vec3(0.03, 0.01, 0.06), low * leaving * 0.6);
    float edge = smoothstep(0.0, mix(0.015, 0.5, leaving), vUv.y);
    gl_FragColor = vec4(col, edge);
  }
`;

/**
 * Hero text drawn to a canvas texture. Rows decode in at random moments with a
 * little sideways jitter and colour split, like the glitchy title in the reference.
 */
const textFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uReveal;
  uniform float uTime;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n * 91.345) * 43758.5453); }

  void main() {
    float row = floor(vUv.y * 70.0);
    float start = hash(row) * 0.7;
    float v = clamp((uReveal - start) / 0.3, 0.0, 1.0);
    if (v <= 0.0) discard;

    float frame = floor(uTime * 20.0);
    float jitter = (1.0 - v) * (hash(row + frame) - 0.5) * 0.06;
    vec2 uv = vUv + vec2(jitter, 0.0);
    // Rows still decoding show a faint ghost copy offset to the side.
    vec4 base = texture2D(uMap, uv);
    vec4 ghost = texture2D(uMap, uv + vec2((1.0 - v) * 0.02, 0.0));
    vec3 col = base.rgb * base.a + ghost.rgb * ghost.a * (1.0 - v) * 0.5;
    float flicker = mix(0.55 + 0.45 * hash(row * 3.1 + frame), 1.0, v);
    gl_FragColor = vec4(col * flicker * 0.8, 1.0);
  }
`;

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawHero(canvas: HTMLCanvasElement, layout: HeroLayout, cssHeight: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const W = canvas.width;
  const H = canvas.height;
  const px = (fx: number) => (fx + 0.5) * W;
  const py = (fy: number) => (0.5 - fy) * H;
  ctx.clearRect(0, 0, W, H);
  ctx.textBaseline = "top";

  // Title: as large as the layout allows, shrunk to fit its column.
  let size = layout.title.size * H;
  ctx.font = `700 ${size}px ${display.style.fontFamily}`;
  const widest = Math.max(...HERO_TITLE.map((l) => ctx.measureText(l).width));
  const maxTitle = layout.title.maxWidth * W;
  if (widest > maxTitle) {
    size *= maxTitle / widest;
    ctx.font = `700 ${size}px ${display.style.fontFamily}`;
  }
  ctx.fillStyle = "#ede8f5";
  HERO_TITLE.forEach((line, i) => {
    ctx.fillText(line, px(layout.title.x), py(layout.title.y) + i * size * 0.98);
  });
  const titleBottom = py(layout.title.y) + (HERO_TITLE.length - 1) * size * 0.98 + size * 0.82;

  // Body copy: never smaller than 13 CSS pixels.
  const minSize = 13 * (H / cssHeight);
  const bodySize = Math.max(minSize, layout.body.size * H);
  ctx.font = `400 ${bodySize}px ${mono.style.fontFamily}`;
  ctx.fillStyle = "#b7afc8";
  let y = layout.body.y === null ? titleBottom + size * 0.55 : py(layout.body.y);
  for (const paragraph of HERO_BODY) {
    for (const line of wrapLines(ctx, paragraph, layout.body.maxWidth * W)) {
      ctx.fillText(line, px(layout.body.x), y);
      y += bodySize * 1.65;
    }
    y += bodySize * 0.9;
  }
  // The HTML buttons sit right under the copy.
  heroAnchors.bodyBottom = (y - bodySize * 0.9) / H;
  heroAnchors.left = layout.body.x + 0.5;
}

export function HeroPanel() {
  const group = useRef<THREE.Group>(null);
  const textMaterial = useRef<THREE.ShaderMaterial>(null);
  const panelMaterial = useRef<THREE.ShaderMaterial>(null);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const aspect = size.width / Math.max(1, size.height);
  const view = viewSizeAt(PANEL_Z, aspect);

  const [texture] = useState(() => {
    const t = new THREE.CanvasTexture(document.createElement("canvas"));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  });

  const textUniforms = useMemo(
    () => ({ uMap: { value: texture }, uReveal: { value: 0 }, uTime: { value: 0 } }),
    [texture],
  );
  const panelUniforms = useMemo(
    () => ({ uSize: { value: new THREE.Vector2(view.w * 1.8 + 2, view.h * 1.2) }, uExit: { value: 0 } }),
    [view.w, view.h],
  );

  // Redraw the text whenever the frame size changes, once the web fonts are ready.
  useEffect(() => {
    let cancelled = false;
    const width = Math.min(2560, Math.round(size.width * dpr));
    const height = Math.round(width / aspect);
    const layout = heroLayout(aspect);
    Promise.all([
      document.fonts.load(`700 64px ${display.style.fontFamily}`),
      document.fonts.load(`400 16px ${mono.style.fontFamily}`),
    ]).then(() => {
      if (cancelled) return;
      const canvas = texture.image as HTMLCanvasElement;
      if (canvas.width !== width || canvas.height !== height) {
        // three.js keeps the GPU texture at its first size and only writes the new
        // image into its corner, so a resize (or the adaptive resolution stepping
        // down) left the old title showing next to a smaller new one. Dropping the
        // GPU copy makes the next upload allocate it at the new size.
        texture.dispose();
        canvas.width = width;
        canvas.height = height;
      }
      drawHero(canvas, layout, size.height);
      texture.needsUpdate = true;
    });
    return () => {
      cancelled = true;
    };
  }, [texture, size.width, size.height, dpr, aspect]);

  useEffect(() => () => texture.dispose(), [texture]);

  useFrame((state) => {
    const ph = phases(scrollProgress());
    if (group.current) {
      group.current.visible = ph.rise > 0.001 && ph.exit < 0.999;
      const lean = 1 - ph.rise;
      // Rises in tilted from below; later slides up and away, tilting the other way.
      group.current.position.y = VIEW_CENTER_Y - lean * view.h * 1.25 + ph.exit * view.h * 1.3;
      group.current.rotation.x = -0.45 * lean + 0.25 * ph.exit;
      group.current.rotation.z = 0.16 * lean - 0.1 * ph.exit;
    }
    if (panelMaterial.current) panelMaterial.current.uniforms.uExit.value = ph.exit;
    if (textMaterial.current) {
      textMaterial.current.uniforms.uReveal.value = ph.reveal;
      textMaterial.current.uniforms.uTime.value = state.clock.elapsedTime;
    }
  });

  const panelWidth = view.w * 1.8 + 2;
  // Top edge just above the frame, bottom edge just below it, once fully risen.
  const panelHeight = view.h * 1.2;

  return (
    <group ref={group} position={[0, VIEW_CENTER_Y - view.h * 1.25, PANEL_Z]} visible={false}>
      <mesh position={[0, view.h * 0.62 - panelHeight / 2, 0]}>
        <planeGeometry args={[panelWidth, panelHeight]} />
        <shaderMaterial
          ref={panelMaterial}
          vertexShader={uvVertex}
          fragmentShader={panelFragment}
          uniforms={panelUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
      <mesh position={[0, 0, 0.01]}>
        <planeGeometry args={[view.w, view.h]} />
        <shaderMaterial
          ref={textMaterial}
          vertexShader={uvVertex}
          fragmentShader={textFragment}
          uniforms={textUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}
