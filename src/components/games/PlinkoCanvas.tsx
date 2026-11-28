import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import { BALL_RADIUS, PEG_RADIUS, ballPosition, boardBounds, pegLayout, type Point } from '../../core/plinko';
import type { PlinkoDirection } from '../../core/rng';

/** A ball in the air. Its whole path is fixed before it is added (docs/ARCHITECTURE.md §4). */
export interface ActiveBall {
  id: number;
  startTime: number;
  duration: number;
  path: readonly PlinkoDirection[];
  keyframes: readonly Point[];
  /** Last trajectory segment drawn, to detect peg impacts between frames. */
  segment: number;
}

export interface PlinkoCanvasHandle {
  addBall(ball: Omit<ActiveBall, 'segment'>): void;
}

interface PlinkoCanvasProps {
  rows: number;
  /** Pixels per board unit. */
  scale: number;
  /** Vertical compression, MIN_ROW_SQUISH to 1. */
  squish: number;
  /** Called once per peg impact, with the peg's row. */
  onPeg?: (row: number) => void;
}

const PEG_PULSE_MS = 160;
/**
 * On short stages rows may be drawn up to 20% closer together than pegs are
 * spaced, so the pyramid still spans the width. Purely visual: the path and
 * landing bucket are unchanged.
 */
export const MIN_ROW_SQUISH = 0.8;
const PEG_COLOR = '#94a3b8';
const PEG_HIT_COLOR = '#f8fafc';
const BALL_COLOR = '#f59e0b';
const BALL_HIGHLIGHT = '#fde68a';

/**
 * 60fps HTML5 Canvas renderer for Plinko. It never decides anything: each
 * ball samples the precomputed Hermite trajectory at its elapsed time, so the
 * frame rate cannot change where it lands. The loop only runs while balls
 * are in the air.
 */
export const PlinkoCanvas = forwardRef<PlinkoCanvasHandle, PlinkoCanvasProps>(function PlinkoCanvas(
  { rows, scale, squish, onPeg },
  ref,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const balls = useRef<ActiveBall[]>([]);
  const pegHits = useRef(new Map<string, number>());
  const frame = useRef(0);
  const onPegRef = useRef(onPeg);
  onPegRef.current = onPeg;

  const bounds = boardBounds(rows);
  const width = Math.round(bounds.halfWidth * 2 * scale);
  const height = Math.round((bounds.bottom - bounds.top) * scale * squish);

  const draw = useCallback(
    (now: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || scale <= 0) return false;
      const dpr = window.devicePixelRatio || 1;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const toX = (x: number) => width / 2 + x * scale;
      const toY = (y: number) => (y - bounds.top) * scale * squish;

      // Advance balls first so peg pulses start on the frame of impact.
      const alive: ActiveBall[] = [];
      const positions: Point[] = [];
      for (const ball of balls.current) {
        const u = ball.duration > 0 ? (now - ball.startTime) / ball.duration : 1;
        const p = ballPosition(ball.keyframes, u);
        let rights = 0;
        for (let s = 1; s <= Math.min(p.segment, rows); s++) {
          const row = s - 1;
          if (s > ball.segment) {
            pegHits.current.set(`${row}:${rights + 1}`, now);
            onPegRef.current?.(row);
          }
          rights += ball.path[row] as number;
        }
        ball.segment = Math.max(ball.segment, p.segment);
        if (!p.done) {
          alive.push(ball);
          positions.push(p);
        }
      }
      balls.current = alive;

      const pegR = Math.max(1.5, PEG_RADIUS * scale);
      for (const row of pegLayout(rows)) {
        for (let j = 0; j < row.length; j++) {
          const peg = row[j] as Point;
          const hit = pegHits.current.get(`${peg.y}:${j}`);
          const age = hit === undefined ? Infinity : now - hit;
          const pulse = age < PEG_PULSE_MS ? 1 - age / PEG_PULSE_MS : 0;
          ctx.beginPath();
          ctx.fillStyle = pulse > 0 ? PEG_HIT_COLOR : PEG_COLOR;
          ctx.globalAlpha = pulse > 0 ? 1 : 0.75;
          ctx.arc(toX(peg.x), toY(peg.y), pegR * (1 + 0.6 * pulse), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      const ballR = Math.max(3, BALL_RADIUS * scale);
      for (const p of positions) {
        const x = toX(p.x);
        const y = toY(p.y);
        const g = ctx.createRadialGradient(x - ballR * 0.35, y - ballR * 0.35, ballR * 0.1, x, y, ballR);
        g.addColorStop(0, BALL_HIGHLIGHT);
        g.addColorStop(1, BALL_COLOR);
        ctx.beginPath();
        ctx.fillStyle = g;
        ctx.arc(x, y, ballR, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const [key, t] of pegHits.current) if (now - t > PEG_PULSE_MS) pegHits.current.delete(key);
      return balls.current.length > 0 || pegHits.current.size > 0;
    },
    [rows, scale, squish, width, height, bounds.top],
  );

  const loop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    const tick = (now: number) => {
      frame.current = draw(now) ? requestAnimationFrame(tick) : 0;
    };
    frame.current = requestAnimationFrame(tick);
  }, [draw]);

  // Resize the backing store for sharp pegs on high-DPI screens, then redraw.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    draw(performance.now());
    if (balls.current.length) loop();
  }, [width, height, draw, loop]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  useImperativeHandle(
    ref,
    () => ({
      addBall(ball) {
        balls.current.push({ ...ball, segment: 0 });
        loop();
      },
    }),
    [loop],
  );

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="touch-surface block shrink-0"
      style={{ width, height }}
    />
  );
});
