/** Frames between the springs of the three shapes of the logo. */
export const LOGO_STAGGER = 8;
/** Frames a shape springs for before it is held at its own size. */
export const LOGO_SPRING_FRAMES = 24;
/** From this many frames after `assembleAt`, the logo is the still one. */
export const LOGO_ASSEMBLED = 2 * LOGO_STAGGER + LOGO_SPRING_FRAMES;

/** Scale of the shape at `order` (0 to 2), `since` frames after `assembleAt`. */
export function logoShapeScale(since: number, order: number, springAt: (frame: number) => number): number {
  const own = since - order * LOGO_STAGGER;
  return own >= LOGO_SPRING_FRAMES ? 1 : springAt(own);
}
