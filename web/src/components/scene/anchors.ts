import { WORKSPACES } from "./stage";

/**
 * World positions one part of the scene publishes for another, updated every frame.
 * The reactor writes where its crown is, so the carousel's chain can run straight into it.
 */
export const sceneAnchors = {
  /** World Y of the top of the reactor crown. */
  crownY: Number.NEGATIVE_INFINITY,
  /** Whether the reactor is on screen at all. */
  crownShown: false,
};

/** Where the hero's body copy ends, as a fraction of the frame height from the top (HeroPanel writes it). */
export const heroAnchors = { bodyBottom: 0.62, left: 0.06 };

/** Where each workspace card is on screen (CSS pixels), for the clickable areas over the canvas. */
export type CardScreen = { x: number; y: number; w: number; h: number; offset: number; shown: boolean };
export const cardScreens: CardScreen[] = Array.from({ length: WORKSPACES.length }, () => ({ x: 0, y: 0, w: 0, h: 0, offset: 99, shown: false }));
