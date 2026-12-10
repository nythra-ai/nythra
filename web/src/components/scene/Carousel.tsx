"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Chain } from "./Chain";
import { Blossoms } from "./Blossoms";
import { CARD_W, WorkspaceCard, createCardShell } from "./WorkspaceCard";
import { updateCarouselMotion } from "./carouselMotion";
import {
  VIEW_CENTER_Y,
  WORKSPACES,
  phases,
  scrollProgress,
  viewSizeAt,
} from "./stage";

/** Turn between neighbouring cards, and how far each card sits below the last (a helix). */
const STEP_ANGLE = (Math.PI * 2) / WORKSPACES.length;
const STEP_DROP = 0.62;
/** Far enough out that neighbouring cards never cut through each other. */
const RADIUS = 1.9;
const AXIS_Z = -1.4;
/** High enough that the top end never shows, even while the carousel rises in under the hero. */
const CHAIN_TOP = 13;
const CHAIN_BOTTOM = -7;

/**
 * Glass cards for the six workspaces, turning around an iridescent chain.
 * Scrolling turns the carousel one card at a time and lifts it so the
 * front card stays centred.
 */
export function Carousel({ reducedMotion, light }: { reducedMotion: boolean; light: boolean }) {
  const outer = useRef<THREE.Group>(null);
  const spin = useRef<THREE.Group>(null);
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
      outer.current.visible = ph.exit > 0.001 && ph.leave < 0.999;
      outer.current.position.y =
        VIEW_CENTER_Y + lift - (1 - ph.exit) * frame.h * 1.0 + ph.leave * frame.h * 1.6;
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
  });

  return (
    <group ref={outer} position={[axisX, VIEW_CENTER_Y, AXIS_Z]} scale={scale} visible={false}>
      <group ref={spin}>
        <Chain top={CHAIN_TOP} bottom={CHAIN_BOTTOM} />
        <Blossoms
          top={1.6}
          bottom={-STEP_DROP * WORKSPACES.length - 1.4}
          perCluster={light ? 220 : 420}
          reducedMotion={reducedMotion}
        />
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
  );
}
