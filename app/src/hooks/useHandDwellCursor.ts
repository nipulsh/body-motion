import { useEffect, type RefObject } from 'react';
import { HoverDwell } from '../components/rehab/hoverDwell';

/**
 * Hand-hover clicking over `rootRef`: each frame the normalized point in `pointRef` becomes a
 * cursor, and a button marked with the rehab hover attribute is clicked after the cursor rests
 * on it for `dwellSeconds`. `cursorRef` / `arcRef` draw the cursor and its fill ring.
 */
export function useHandDwellCursor({
  rootRef,
  pointRef,
  cursorRef,
  arcRef,
  dwellSeconds,
}: {
  rootRef: RefObject<HTMLElement | null>;
  pointRef: RefObject<{ x: number; y: number } | null>;
  cursorRef: RefObject<HTMLElement | null>;
  arcRef: RefObject<SVGCircleElement | null>;
  dwellSeconds: number;
}): void {
  useEffect(() => {
    const dwell = new HoverDwell();
    let raf = 0;
    const loop = (nowMs: number) => {
      const root = rootRef.current;
      const norm = pointRef.current;
      // Layout size, not the bounding box: the kiosk shell rotates the stage.
      const point = root && norm ? { x: norm.x * root.clientWidth, y: norm.y * root.clientHeight } : null;
      const progress = root ? dwell.update(root, point, nowMs / 1000, true, dwellSeconds) : 0;
      const cursor = cursorRef.current;
      if (cursor) {
        cursor.style.transform = point ? `translate(${point.x}px, ${point.y}px)` : 'translate(-9999px, -9999px)';
      }
      arcRef.current?.setAttribute('stroke-dasharray', `${(progress * 63).toFixed(1)} 63`);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      dwell.clear();
    };
  }, [rootRef, pointRef, cursorRef, arcRef, dwellSeconds]);
}
