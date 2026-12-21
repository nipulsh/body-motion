import type { PoseResult } from '@vision';

const L_SHOULDER = 11;
const R_SHOULDER = 12;
const L_INDEX = 19;
const R_INDEX = 20;

/** Fingertips need at least this MediaPipe visibility to steer the cursor. */
const MIN_VISIBILITY = 0.5;

/**
 * The fingertip of a hand raised above the shoulders, in mirrored normalized screen space
 * (0..1, the player's right on the screen's right). Null while both hands are lower.
 *
 * Bowling swings stay below the shoulders, so a swing never moves the cursor: only a hand
 * deliberately lifted toward the top of the screen does.
 */
export function raisedHandPoint(pose: PoseResult | null): { x: number; y: number } | null {
  const lm = pose?.landmarks;
  if (!lm || lm.length <= R_INDEX) return null;
  const ls = lm[L_SHOULDER]!;
  const rs = lm[R_SHOULDER]!;
  const shoulderY = Math.min(ls.y, rs.y);
  let best: { x: number; y: number } | null = null;
  for (const i of [L_INDEX, R_INDEX]) {
    const p = lm[i]!;
    if (p.visibility < MIN_VISIBILITY || p.y >= shoulderY) continue;
    if (!best || p.y < best.y) best = { x: 1 - p.x, y: p.y };
  }
  if (!best) return null;
  return { x: Math.min(1, Math.max(0, best.x)), y: Math.min(1, Math.max(0, best.y)) };
}
