"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { sceneAnchors } from "./anchors";
import { Chain, LINK_SPACING } from "./Chain";
import { Blossoms } from "./Blossoms";
import { CARD_W, WorkspaceCard, createCardShell } from "./WorkspaceCard";
import { updateCarouselMotion } from "./carouselMotion";
import { VIEW_CENTER_Y, WORKSPACES, phases, scrollProgress, viewSizeAt } from "./stage";

/** Turn between neighbouring cards, and how far each card sits below the last (a helix). */
const STEP_ANGLE = (Math.PI * 2) / WORKSPACES.length;
const STEP_DROP = 0.62;
/**
 * Far enough out that neighbouring cards never cut through each other, also while the front card steps
 * out and its neighbours swing open (checked for eight cards, 45° apart, at rest and while turning).
 */
const RADIUS = 2.35;
/** The axis moves back as the radius grows, so the front card keeps its distance from the camera (and its size). */
const AXIS_Z = -1.85;
/** High enough that the top end never shows, even while the carousel rises in under the hero. */
const CHAIN_TOP = 13;
/** Long enough to reach the reactor's crown far below; the links under the crown are not drawn. */
const CHAIN_BOTTOM = -24;

/**
 * Glass cards for the eight workspaces, turning around an iridescent chain.
 * Scrolling turns the carousel one card at a time and lifts it so the
 * front card stays centred.
 */
export function Carousel({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const outer = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
  const cards = useRef<THREE.Group>(null);
  const chain = useRef<THREE.InstancedMesh>(null);
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);
  const portrait = aspect < 1.05;
  const scale = portrait ? Math.min(1, Math.max(0.55, aspect * 1.35)) : 1;
  const frame = viewSizeAt(0, aspect);
  const axisX = portrait ? 0 : frame.w * 0.1;
  const lift = portrait ? frame.h * 0.08 : 0;

  // Body copy on the cards should land at 13 CSS pixels or more.
  const frontZ = AXIS_Z + RADIUS * scale;
  const cardCssWidth = ((CARD_W * scale) / viewSizeAt(frontZ, aspect).w) * size.width;
  const bodyPx = Math.round(Math.max(28, (13.5 * 1024) / Math.max(1, cardCssWidth)));

  const shell = useMemo(() => createCardShell(), []);
  useEffect(() => () => shell.dispose(), [shell]);

  useFrame((state) => {
    const ph = phases(scrollProgress());
    const motion = updateCarouselMotion(state.clock.elapsedTime, reducedMotion);
    const position = motion.pos;
    if (outer.current) {
      // The chain stays after the cards have gone: it runs down into the reactor until the room is left behind.
      outer.current.visible = ph.exit > 0.001 && ph.surface < 0.999;
      outer.current.position.y = VIEW_CENTER_Y + lift - (1 - ph.exit) * frame.h * 1.0 + ph.leave * frame.h * 1.6;
      // The whole carousel banks into the turn, like something heavy swinging round.
      const bank = Math.max(-1, Math.min(1, motion.vel / 3));
      outer.current.rotation.z = bank * 0.05;
      outer.current.rotation.x = Math.abs(bank) * 0.04;
    }
    if (spin.current) {
      const sway = reducedMotion ? 0 : Math.sin(state.clock.elapsedTime * 0.25) * 0.04;
      spin.current.rotation.y = -position * STEP_ANGLE + sway;
      spin.current.position.y = position * STEP_DROP;
    }
    if (cards.current) cards.current.visible = ph.leave < 0.999;
    if (chain.current && outer.current && spin.current) {
      // Draw only the links above the crown, so the chain disappears into the reactor instead of ending in the air.
      const total = Math.ceil((CHAIN_TOP - CHAIN_BOTTOM) / LINK_SPACING) + 1;
      const topY = outer.current.position.y + scale * (spin.current.position.y + CHAIN_TOP);
      const cut = sceneAnchors.crownShown ? sceneAnchors.crownY : Number.NEGATIVE_INFINITY;
      chain.current.count = Number.isFinite(cut)
        ? Math.max(0, Math.min(total, Math.floor((topY - cut) / (scale * LINK_SPACING)) + 1))
        : total;
    }
  });

  return (
    <group ref={outer} position={[axisX, VIEW_CENTER_Y, AXIS_Z]} scale={scale} visible={false}>
      <group ref={spin}>
        <Chain top={CHAIN_TOP} bottom={CHAIN_BOTTOM} meshRef={chain} />
        <group ref={cards}>
          <Blossoms top={1.6} bottom={-STEP_DROP * WORKSPACES.length - 1.4} perCluster={light ? 220 : 420} reducedMotion={reducedMotion} />
          {WORKSPACES.map((ws, i) => (
            <WorkspaceCard
              key={ws.name}
              index={i}
              angle={i * STEP_ANGLE}
              radius={RADIUS}
              y={-i * STEP_DROP}
              bodyPx={bodyPx}
              shellGeometry={shell}
              reducedMotion={reducedMotion}
            />
          ))}
        </group>
      </group>
    </group>
  );
}
