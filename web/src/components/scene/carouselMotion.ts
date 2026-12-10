import { carouselPosition, phases, scrollProgress } from "./stage";

/**
 * The carousel's on-screen position, chasing the scroll position through a
 * slightly loose spring: cards swing past their mark and settle back.
 * Shared by the carousel, its cards and its particles, updated once per frame.
 */
export type CarouselMotion = {
  /** Displayed card position (float, may overshoot a little). */
  pos: number;
  /** Signed speed in cards per second. */
  vel: number;
  /** Smoothed absolute speed, for blur and particle bursts (0 when still). */
  speed: number;
};

const STIFFNESS = 70;
/** Damping ratio ≈ 0.6: one visible overshoot, then it settles. */
const DAMPING = 10;

const motion: CarouselMotion & { time: number } = { time: -1, pos: 0, vel: 0, speed: 0 };

export function updateCarouselMotion(time: number, reducedMotion: boolean): CarouselMotion {
  if (time === motion.time) return motion;
  const p = scrollProgress();
  const target = carouselPosition(p);
  const ph = phases(p);
  const offstage = ph.exit <= 0.001 || ph.leave >= 0.999;

  if (motion.time < 0 || reducedMotion || offstage) {
    motion.pos = target;
    motion.vel = 0;
    motion.speed = 0;
    motion.time = time;
    return motion;
  }

  const frameDt = Math.min(0.05, Math.max(0, time - motion.time));
  let dt = frameDt;
  motion.time = time;
  // Small fixed steps keep the spring stable on slow frames.
  while (dt > 0) {
    const h = Math.min(dt, 1 / 120);
    const force = (target - motion.pos) * STIFFNESS - motion.vel * DAMPING;
    motion.vel += force * h;
    motion.pos += motion.vel * h;
    dt -= h;
  }
  motion.speed += (Math.abs(motion.vel) - motion.speed) * (1 - Math.exp(-frameDt * 12));
  return motion;
}
