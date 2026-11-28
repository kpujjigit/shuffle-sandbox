/**
 * Pure Plinko round logic and trajectory geometry (SPEC.md §3.4,
 * docs/ARCHITECTURE.md §4).
 *
 * The path is read from the round's HMAC bytes before anything is drawn
 * (byte r >= 128 is Right). The canvas then only samples `ballPosition()`,
 * a piecewise cubic Hermite curve through the pegs that path touches, so the
 * ball always lands in exactly the bucket the bytes chose.
 *
 * Geometry is in board units: 1 unit is the horizontal peg spacing and the
 * vertical row gap. x = 0 is the board's centre line, peg row r sits at y = r.
 */
import { clampPlinkoRows, getPlinkoMultiplier, getPlinkoMultipliers, type PlinkoRisk } from './math';
import { plinkoBucketFromPath, plinkoPathFromBytes, type PlinkoDirection } from './rng';

/** Bytes a drop consumes: one per row. */
export function plinkoBytesNeeded(rows: number): number {
  return clampPlinkoRows(rows);
}

export interface PlinkoDrop {
  rows: number;
  risk: PlinkoRisk;
  path: PlinkoDirection[];
  bucket: number;
  multiplier: number;
  /** True when the drop returns more than the amount. */
  win: boolean;
}

export function resolvePlinkoDrop(bytes: Uint8Array, rows: number, risk: PlinkoRisk): PlinkoDrop {
  const r = clampPlinkoRows(rows);
  const path = plinkoPathFromBytes(bytes, r);
  const bucket = plinkoBucketFromPath(path);
  const multiplier = getPlinkoMultiplier(r, risk, bucket);
  return { rows: r, risk, path, bucket, multiplier, win: multiplier > 1 };
}

/** Probability of landing in each bucket, index 0 to R: C(R, i) / 2^R. */
export function plinkoBucketChances(rows: number): number[] {
  const r = clampPlinkoRows(rows);
  const out: number[] = [];
  let c = 1;
  for (let i = 0; i <= r; i++) {
    out.push(c / 2 ** r);
    c = (c * (r - i)) / (i + 1);
  }
  return out;
}

/**
 * Compact bucket label that fits a narrow bucket: at most 4 characters.
 * 1000 → "1k", 415.85 → "416", 57.76 → "57.8", 4.85 → "4.85", 0.2 → "0.2".
 */
export function formatBucketLabel(multiplier: number): string {
  if (multiplier >= 1000) return `${Math.round(multiplier / 100) / 10}k`;
  if (multiplier >= 100) return String(Math.round(multiplier));
  if (multiplier >= 10) return String(Math.round(multiplier * 10) / 10);
  return String(Math.round(multiplier * 100) / 100);
}

export interface BucketCell {
  index: number;
  multiplier: number;
  label: string;
  chance: number;
}

export function plinkoBuckets(rows: number, risk: PlinkoRisk): BucketCell[] {
  const chances = plinkoBucketChances(rows);
  return getPlinkoMultipliers(rows, risk).map((multiplier, index) => ({
    index,
    multiplier,
    label: formatBucketLabel(multiplier),
    chance: chances[index] as number,
  }));
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** Peg radius and ball radius in board units. */
export const PEG_RADIUS = 0.11;
export const BALL_RADIUS = 0.22;
/** How far above the first peg row the ball starts. */
export const DROP_HEIGHT = 0.9;
/** Where the ball settles, below the last peg row. */
export const BUCKET_OFFSET = 0.75;
/** Height of each hop between pegs, in units. */
const HOP = 0.32;

export interface Point {
  x: number;
  y: number;
}

/** Peg centres row by row. Row r holds r + 3 pegs, centred on x = 0. */
export function pegLayout(rows: number): Point[][] {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: r + 3 }, (_, j) => ({ x: j - (r + 2) / 2, y: r })),
  );
}

/** Centre of bucket i (0 to R), between the last row's pegs. */
export function bucketCenterX(rows: number, index: number): number {
  return index - rows / 2;
}

/** Board extents for scaling: half width from centre, and top/bottom y. */
export function boardBounds(rows: number): { halfWidth: number; top: number; bottom: number } {
  return { halfWidth: (rows + 2) / 2, top: -DROP_HEIGHT - BALL_RADIUS, bottom: rows - 1 + BUCKET_OFFSET + 0.5 };
}

/**
 * Contact points the ball visits: the drop start, the top of one peg per row,
 * then the chosen bucket. After r rows with s rights the ball is at
 * x = s - r / 2, which is always peg s + 1 of row r.
 */
export function plinkoKeyframes(path: readonly PlinkoDirection[]): Point[] {
  const rows = path.length;
  const lift = PEG_RADIUS + BALL_RADIUS;
  const points: Point[] = [{ x: 0, y: -DROP_HEIGHT }];
  let rights = 0;
  for (let r = 0; r < rows; r++) {
    points.push({ x: rights - r / 2, y: r - lift });
    rights += path[r] as number;
  }
  points.push({ x: bucketCenterX(rows, rights), y: rows - 1 + BUCKET_OFFSET });
  return points;
}

/** Cubic Hermite basis: value at t ∈ [0, 1] from end values p0, p1 and tangents m0, m1. */
export function hermite(p0: number, p1: number, m0: number, m1: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * p1 + (t3 - t2) * m1;
}

export interface BallSample extends Point {
  /** Segment being travelled: 0 is the drop, k ends on row k's peg, `rows` ends in the bucket. */
  segment: number;
  /** True once the ball has reached the bucket. */
  done: boolean;
}

/**
 * Ball centre at overall progress u ∈ [0, 1] (clamped). Each of the R + 1
 * segments takes equal time. Between pegs the ball hops: it leaves upward
 * and arrives falling, which is what the y tangents encode.
 */
export function ballPosition(keyframes: readonly Point[], u: number): BallSample {
  const segments = keyframes.length - 1;
  const clamped = Math.min(1, Math.max(0, u));
  const scaled = clamped * segments;
  const segment = Math.min(segments - 1, Math.floor(scaled));
  const t = scaled - segment;
  const a = keyframes[segment] as Point;
  const b = keyframes[segment + 1] as Point;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  // The drop falls straight; later segments leave the peg with an upward kick.
  const m0y = segment === 0 ? 0 : -HOP * 4;
  const m1y = dy + HOP * 4;
  return {
    x: hermite(a.x, b.x, dx * 0.6, dx * 0.6, t),
    y: hermite(a.y, b.y, m0y, m1y, t),
    segment,
    done: clamped >= 1,
  };
}

/** Time (ms) a ball takes for a board of `rows` rows. */
export function dropDuration(rows: number, msPerRow = 130): number {
  return (rows + 1) * msPerRow;
}
