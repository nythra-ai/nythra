"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { display, mono } from "@/app/fonts";
import { FresnelRimMaterial } from "./FresnelRim";
import { cardScreens } from "./anchors";
import { textCanvas, whenFontsReady } from "./textCanvas";
import { updateCarouselMotion } from "./carouselMotion";
import { WORKSPACES, type Workspace } from "./stage";

export const CARD_W = 2.1;
export const CARD_H = 1.32;
const CARD_D = 0.12;
export const TEX_W = 1024;
export const TEX_H = Math.round((TEX_W * CARD_H) / CARD_W);

export const uvVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Slow, folding colour fields with a faint pattern that hints at what the workspace does. */
export const imageFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uA;
  uniform vec3 uB;
  uniform vec3 uC;
  uniform float uPattern;
  uniform float uFocus;
  uniform float uSmear;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
    return v;
  }
  float line(float x, float w) { return smoothstep(w, 0.0, abs(x)); }

  float pattern(vec2 uv, int kind, float t) {
    if (kind == 0) {
      // Research: lines of text with gaps.
      float row = floor(uv.y * 22.0);
      float len = 0.35 + 0.55 * hash(vec2(row, 3.0));
      return line(fract(uv.y * 22.0) - 0.5, 0.18) * step(uv.x, len) * step(0.12, uv.x) * step(0.2, uv.y) * step(uv.y, 0.85);
    }
    if (kind == 1) {
      // File Lab: a spreadsheet grid.
      vec2 g = fract(uv * vec2(14.0, 9.0)) - 0.5;
      return max(line(g.x, 0.03), line(g.y, 0.04));
    }
    if (kind == 2) {
      // Watchers: a sweeping radar ring.
      float d = distance(uv * vec2(1.6, 1.0), vec2(1.1, 0.45));
      return line(fract(d * 9.0 - t * 0.6) - 0.5, 0.05) * smoothstep(1.0, 0.1, d);
    }
    if (kind == 3) {
      // Shield: a diamond lattice.
      vec2 g = uv * vec2(16.0, 10.0);
      float a = abs(fract(g.x + g.y) - 0.5);
      float b = abs(fract(g.x - g.y) - 0.5);
      return max(line(a, 0.05), line(b, 0.05));
    }
    if (kind == 5) {
      // Visibility: rising bars.
      float col = floor(uv.x * 18.0);
      float h = 0.25 + 0.6 * hash(vec2(col, 7.0));
      return step(uv.y, h) * line(fract(uv.x * 18.0) - 0.5, 0.32) * step(0.1, uv.y);
    }
    if (kind == 6) {
      // Quantum Readiness: interference fringes from two sources, drifting slowly.
      vec2 s = uv * vec2(1.6, 1.0);
      float d1 = distance(s, vec2(0.55, 0.5));
      float d2 = distance(s, vec2(1.05, 0.5));
      float w = sin(d1 * 46.0 - t * 1.2) + sin(d2 * 46.0 - t * 1.2);
      return line(w * 0.5, 0.16) * smoothstep(1.15, 0.15, (d1 + d2) * 0.5);
    }
    if (kind == 7) {
      // Trade Lab: candlesticks along a slow walk, each with a thin wick.
      float c = floor(uv.x * 20.0);
      float fx = fract(uv.x * 20.0) - 0.5;
      float mid = 0.5 + 0.18 * sin(c * 0.55 + t * 0.15) + 0.08 * (hash(vec2(c, 11.0)) - 0.5);
      float body = 0.04 + 0.08 * hash(vec2(c, 13.0));
      float wick = body + 0.05 + 0.06 * hash(vec2(c, 17.0));
      float b = line(fx, 0.28) * step(abs(uv.y - mid), body);
      float w = line(fx, 0.05) * step(abs(uv.y - mid), wick);
      return max(b, w) * step(0.12, uv.x) * step(uv.x, 0.92);
    }
    // Studio: no pattern, just colour.
    return 0.0;
  }

  void main() {
    float t = uTime * 0.07;
    // While the carousel turns, the image ripples and shears sideways like wet paint.
    vec2 uv = vUv;
    uv.x += (sin(vUv.y * 17.0 + uTime * 8.0) * 0.6 + (vUv.y - 0.5)) * 0.045 * uSmear;
    vec2 p = uv * vec2(3.2, 2.0) + vec2(uSmear * 0.5, 0.0);
    vec2 q = vec2(fbm(p + t), fbm(p + vec2(5.2, 1.3) - t));
    float f = fbm(p + 2.6 * q + vec2(t * 0.5, 0.0));
    vec3 col = mix(uA, uB, smoothstep(0.25, 0.75, f));
    col = mix(col, uC, smoothstep(0.55, 0.95, length(q) * f * 1.4));
    col += pattern(uv, int(uPattern + 0.5), uTime) * 0.06;
    col *= 0.45 + 0.55 * uFocus + 0.25 * uSmear;
    gl_FragColor = vec4(col, 1.0);
  }
`;

/** Card text, smeared sideways while moving, with a band of light that sweeps across on arrival. */
export const textFragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  uniform float uSmear;
  uniform float uSheen;
  varying vec2 vUv;
  void main() {
    float spread = uSmear * 0.06;
    vec4 c = vec4(0.0);
    for (int i = 0; i < 7; i++) {
      float k = float(i) / 6.0 - 0.5;
      c += texture2D(uMap, vUv + vec2(k * spread, 0.0));
    }
    c /= 7.0;
    vec2 split = vec2(uSmear * 0.014, 0.0);
    float r = texture2D(uMap, vUv + split).r;
    float b = texture2D(uMap, vUv - split).b;
    vec3 rgb = mix(c.rgb, vec3(r, c.g, b), uSmear);
    float alpha = c.a * uOpacity;

    float s = vUv.x + (vUv.y - 0.5) * 0.45 - uSheen;
    float band = exp(-s * s * 55.0) * step(-0.6, uSheen) * step(uSheen, 1.6) * 0.3;
    float outAlpha = max(alpha, band);
    rgb = mix(rgb, vec3(1.0, 0.97, 1.0), band / max(outAlpha, 0.001) * (1.0 - alpha));
    gl_FragColor = vec4(rgb, outAlpha);
  }
`;
/** How long the band of light takes to cross a card that has just turned to the front. */
const SHEEN_SECONDS = 1.1;

const SCRAMBLE = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+/<>=";
const SCRAMBLE_SECONDS = 0.9;

function scrambled(text: string, progress: number): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const settled = i / text.length < progress * 1.25 - 0.2;
    out += ch === " " || settled ? ch : SCRAMBLE[Math.floor(Math.random() * SCRAMBLE.length)];
  }
  return out;
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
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

export function drawCard(canvas: HTMLCanvasElement, ws: Workspace, index: number, title: string, bodyPx: number) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, TEX_W, TEX_H);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  // A soft dark halo keeps the text readable over bright parts of the image.
  ctx.shadowColor = "rgba(4, 2, 10, 0.75)";
  ctx.shadowBlur = 24;

  ctx.font = `400 ${Math.round(bodyPx * 0.85)}px ${mono.style.fontFamily}`;
  ctx.fillStyle = "rgba(237, 232, 245, 0.7)";
  ctx.textAlign = "left";
  ctx.fillText(`${String(index + 1).padStart(2, "0")} / ${String(WORKSPACES.length).padStart(2, "0")}`, TEX_W * 0.06, TEX_H * 0.07);
  ctx.textAlign = "center";

  const titleLines = title.split(" ");
  // The line shrinks a little before the title does: on a phone (larger body text) a long line
  // took five rows and left the title tiny.
  let linePx = bodyPx;
  let body: string[] = [];
  let bodyHeight = 0;
  let size = 0;
  for (let step = 0; step < 6; step++) {
    ctx.font = `400 ${linePx}px ${mono.style.fontFamily}`;
    body = wrapLines(ctx, ws.line, TEX_W * 0.78);
    bodyHeight = body.length * linePx * 1.5;
    const room = TEX_H * 0.82 - bodyHeight - TEX_H * 0.12;
    size = Math.min(TEX_W * 0.11, room / (titleLines.length * 1.02 + 0.3));
    if (size >= TEX_W * 0.08 || linePx <= bodyPx * 0.8) break;
    linePx = Math.max(bodyPx * 0.8, linePx * 0.95);
  }
  ctx.font = `700 ${size}px ${display.style.fontFamily}`;
  const widest = Math.max(...titleLines.map((l) => ctx.measureText(l).width));
  if (widest > TEX_W * 0.84) {
    size *= (TEX_W * 0.84) / widest;
    ctx.font = `700 ${size}px ${display.style.fontFamily}`;
  }
  const blockHeight = titleLines.length * size * 1.02 + size * 0.3 + bodyHeight;
  let y = (TEX_H - blockHeight) / 2 + TEX_H * 0.03;
  ctx.fillStyle = "#f4f0fa";
  for (const line of titleLines) {
    ctx.fillText(line, TEX_W / 2, y);
    y += size * 1.02;
  }
  y += size * 0.3;
  ctx.font = `400 ${linePx}px ${mono.style.fontFamily}`;
  ctx.fillStyle = "rgba(237, 232, 245, 0.88)";
  for (const line of body) {
    ctx.fillText(line, TEX_W / 2, y);
    y += linePx * 1.5;
  }
}

export function WorkspaceCard({
  index,
  angle,
  radius,
  y,
  bodyPx,
  shellGeometry,
  reducedMotion,
}: {
  index: number;
  angle: number;
  radius: number;
  y: number;
  bodyPx: number;
  shellGeometry: RoundedBoxGeometry;
  reducedMotion: boolean;
}) {
  const ws = WORKSPACES[index];
  const group = useRef<THREE.Group>(null);
  const image = useRef<THREE.ShaderMaterial>(null);
  const text = useRef<THREE.ShaderMaterial>(null);
  const fontsReady = useRef(false);
  const scramble = useRef<{ start: number | null; last: number; done: boolean }>({
    start: null,
    last: 0,
    done: true,
  });

  const corner = useMemo(() => new THREE.Vector3(), []);

  const [texture] = useState(() => {
    const t = new THREE.CanvasTexture(textCanvas(TEX_W, TEX_H));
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
      uFocus: { value: 0 },
      uSmear: { value: 0 },
    }),
    [ws],
  );
  const textUniforms = useMemo(
    () => ({ uMap: { value: texture }, uOpacity: { value: 0 }, uSmear: { value: 0 }, uSheen: { value: -1 } }),
    [texture],
  );

  useEffect(
    () =>
      whenFontsReady(() => {
        fontsReady.current = true;
        drawCard(texture.image as HTMLCanvasElement, ws, index, ws.name.toUpperCase(), bodyPx);
        texture.needsUpdate = true;
      }),
    [texture, ws, index, bodyPx],
  );

  useEffect(() => () => texture.dispose(), [texture]);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const motion = updateCarouselMotion(t, reducedMotion);
    const position = motion.pos;
    const offset = index - position;
    const closeness = 1 - Math.min(1, Math.abs(offset));
    const smear = Math.min(1, motion.speed / 2.4);

    if (group.current) {
      const g = group.current;
      // The front card steps out towards the camera; neighbours turn further away, like open doors.
      const front = Math.exp(-offset * offset * 3);
      const r = radius + front * 0.3;
      g.position.set(Math.sin(angle) * r, y + Math.sin(t * 0.7 + index * 1.7) * 0.03, Math.cos(angle) * r);
      const fan = Math.max(-1.5, Math.min(1.5, offset)) * 0.28;
      // While turning, cards trail behind the spin like flags, and roll into it.
      const vel = reducedMotion ? 0 : Math.max(-4, Math.min(4, motion.vel));
      g.rotation.set(smear * 0.06 + Math.sin(t * 0.5 + index) * 0.015, angle + fan + vel * 0.09, -vel * 0.035);
      g.scale.setScalar(1 + front * 0.07);

      // Publish where the card is on screen, so the page can put a clickable area over it.
      g.updateWorldMatrix(true, false);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        corner.set((cx * CARD_W) / 2, (cy * CARD_H) / 2, 0).applyMatrix4(g.matrixWorld).project(state.camera);
        const sx = ((corner.x + 1) / 2) * state.size.width;
        const sy = ((1 - corner.y) / 2) * state.size.height;
        minX = Math.min(minX, sx);
        maxX = Math.max(maxX, sx);
        minY = Math.min(minY, sy);
        maxY = Math.max(maxY, sy);
      }
      let shown = true;
      for (let node: THREE.Object3D | null = g; node; node = node.parent) if (!node.visible) shown = false;
      const screen = cardScreens[index]!;
      screen.x = minX;
      screen.y = minY;
      screen.w = maxX - minX;
      screen.h = maxY - minY;
      screen.offset = offset;
      // Cards turned away (behind the chain) are not clickable.
      screen.shown = shown && Math.cos(angle - position * ((Math.PI * 2) / WORKSPACES.length)) > 0.2;
    }
    if (image.current) {
      image.current.uniforms.uTime.value = t;
      image.current.uniforms.uFocus.value = closeness;
      image.current.uniforms.uSmear.value = smear;
    }
    if (text.current) {
      text.current.uniforms.uOpacity.value = 0.3 + 0.7 * closeness;
      text.current.uniforms.uSmear.value = smear;
      const start = scramble.current.start;
      const sheen = start === null || reducedMotion ? 2 : (t - start) / SHEEN_SECONDS;
      text.current.uniforms.uSheen.value = sheen < 1 ? -0.5 + sheen * 2 : -1;
    }

    // The title scrambles, then settles, each time this card turns to the front.
    if (!fontsReady.current || !text.current) return;
    const map = text.current.uniforms.uMap.value as THREE.CanvasTexture;
    const s = scramble.current;
    const focused = Math.round(position) === index;
    if (focused && s.start === null) {
      s.start = t;
      s.done = false;
    }
    if (!focused) s.start = null;
    if (s.done || (s.start !== null && t - s.last < 1 / 24)) return;
    // Always finish on the real title: when time runs out, or when the card turns away early.
    s.last = t;
    const progress = s.start === null ? 1 : Math.min(1, (t - s.start) / SCRAMBLE_SECONDS);
    const title = ws.name.toUpperCase();
    drawCard(map.image as HTMLCanvasElement, ws, index, progress >= 1 ? title : scrambled(title, progress), bodyPx);
    map.needsUpdate = true;
    if (progress >= 1) s.done = true;
  });

  return (
    <group
      ref={group}
      position={[Math.sin(angle) * radius, y, Math.cos(angle) * radius]}
      rotation={[0, angle, 0]}
    >
      <mesh>
        <planeGeometry args={[CARD_W - 0.14, CARD_H - 0.14]} />
        <shaderMaterial
          ref={image}
          vertexShader={uvVertex}
          fragmentShader={imageFragment}
          uniforms={imageUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh geometry={shellGeometry}>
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
      <mesh geometry={shellGeometry} scale={1.004}>
        <FresnelRimMaterial power={2.2} strength={1.1} iridescence={0.5} />
      </mesh>
      <mesh position={[0, 0, CARD_D / 2 + 0.006]}>
        <planeGeometry args={[CARD_W, CARD_H]} />
        <shaderMaterial
          ref={text}
          vertexShader={uvVertex}
          fragmentShader={textFragment}
          uniforms={textUniforms}
          transparent
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}

export function createCardShell(): RoundedBoxGeometry {
  return new RoundedBoxGeometry(CARD_W, CARD_H, CARD_D, 5, 0.09);
}
