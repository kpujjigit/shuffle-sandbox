import { describe, expect, it } from 'vitest';
import { PLINKO_RISKS, PLINKO_ROWS, binomialPmf, getPlinkoMultipliers } from '../math';
import {
  BALL_RADIUS,
  BUCKET_OFFSET,
  DROP_HEIGHT,
  PEG_RADIUS,
  ballPosition,
  boardBounds,
  bucketCenterX,
  dropDuration,
  formatBucketLabel,
  hermite,
  pegLayout,
  plinkoBucketChances,
  plinkoBuckets,
  plinkoBytesNeeded,
  plinkoKeyframes,
  resolvePlinkoDrop,
} from '../plinko';
import type { PlinkoDirection } from '../rng';

const bytesFor = (path: number[]) => Uint8Array.from(path.map((d) => (d ? 200 : 10)));

describe('resolvePlinkoDrop', () => {
  it('reads one byte per row and lands on the number of rights', () => {
    const path = [1, 0, 1, 1, 0, 0, 1, 1];
    const drop = resolvePlinkoDrop(bytesFor(path), 8, 'high');
    expect(drop).toEqual({ rows: 8, risk: 'high', path, bucket: 5, multiplier: 0.3, win: false });
  });

  it('treats 128 as Right and only a multiplier above 1 as a win', () => {
    expect(resolvePlinkoDrop(new Uint8Array(8).fill(128), 8, 'high')).toMatchObject({ bucket: 8, multiplier: 29, win: true });
    expect(resolvePlinkoDrop(bytesFor([1, 1, 1, 0, 0, 0, 0, 0]), 8, 'low')).toMatchObject({ multiplier: 1, win: false });
  });

  it('snaps unsupported row counts like the rest of the engine', () => {
    expect(plinkoBytesNeeded(16)).toBe(16);
    expect(plinkoBytesNeeded(99)).toBe(16);
    expect(resolvePlinkoDrop(new Uint8Array(16), 15, 'low').rows).toBe(16);
  });
});

describe('buckets', () => {
  it.each(PLINKO_ROWS)('bucket chances for %i rows are the binomial distribution', (rows) => {
    const chances = plinkoBucketChances(rows);
    expect(chances).toHaveLength(rows + 1);
    chances.forEach((c, i) => expect(c).toBeCloseTo(binomialPmf(rows, i), 15));
    expect(chances.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it('pairs every multiplier with a label and chance', () => {
    for (const rows of PLINKO_ROWS) {
      for (const risk of PLINKO_RISKS) {
        const cells = plinkoBuckets(rows, risk);
        expect(cells.map((c) => c.multiplier)).toEqual(getPlinkoMultipliers(rows, risk));
        for (const c of cells) expect(c.label.length).toBeLessThanOrEqual(4);
      }
    }
  });

  it.each([
    [1000, '1k'],
    [1500, '1.5k'],
    [415.85, '416'],
    [130, '130'],
    [57.76, '57.8'],
    [10, '10'],
    [4.85, '4.85'],
    [1.1, '1.1'],
    [0.2, '0.2'],
  ])('labels %s as %s', (m, label) => {
    expect(formatBucketLabel(m)).toBe(label);
  });
});

describe('geometry', () => {
  it('lays out r + 3 pegs per row, centred', () => {
    const pegs = pegLayout(3);
    expect(pegs.map((r) => r.length)).toEqual([3, 4, 5]);
    expect(pegs[0]).toEqual([{ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }]);
    expect(pegs[2]![0]).toEqual({ x: -2, y: 2 });
  });

  it('centres buckets between the last row of pegs', () => {
    expect(bucketCenterX(8, 0)).toBe(-4);
    expect(bucketCenterX(8, 8)).toBe(4);
    expect(boardBounds(8)).toEqual({ halfWidth: 5, top: -DROP_HEIGHT - BALL_RADIUS, bottom: 7 + BUCKET_OFFSET + 0.5 });
  });

  it('visits one real peg per row and ends in the chosen bucket', () => {
    const path: PlinkoDirection[] = [1, 1, 0, 1, 0, 0, 0, 1, 1, 1, 0, 1];
    const frames = plinkoKeyframes(path);
    const pegs = pegLayout(path.length);
    expect(frames).toHaveLength(path.length + 2);
    expect(frames[0]).toEqual({ x: 0, y: -DROP_HEIGHT });
    let rights = 0;
    for (let r = 0; r < path.length; r++) {
      const peg = pegs[r]![rights + 1]!;
      expect(frames[r + 1]!.x).toBe(peg.x);
      expect(frames[r + 1]!.y).toBeCloseTo(peg.y - PEG_RADIUS - BALL_RADIUS, 12);
      rights += path[r]!;
    }
    expect(frames.at(-1)).toEqual({ x: bucketCenterX(12, rights), y: 11 + BUCKET_OFFSET });
  });

  it('Hermite interpolation hits both ends and follows the tangents', () => {
    expect(hermite(2, 5, 1, 1, 0)).toBe(2);
    expect(hermite(2, 5, 1, 1, 1)).toBe(5);
    expect(hermite(0, 1, 1, 1, 0.5)).toBeCloseTo(0.5, 12);
    expect(hermite(0, 0, -1, 1, 0.5)).toBeLessThan(0);
  });

  it('samples the trajectory: start, every keyframe, a hop above the peg, and the bucket', () => {
    const path: PlinkoDirection[] = [0, 1, 1, 0, 1, 0, 0, 0];
    const frames = plinkoKeyframes(path);
    const segments = frames.length - 1;
    expect(ballPosition(frames, -1)).toEqual({ ...frames[0], segment: 0, done: false });
    for (let k = 1; k < segments; k++) {
      const p = ballPosition(frames, k / segments);
      expect(p.x).toBeCloseTo(frames[k]!.x, 12);
      expect(p.y).toBeCloseTo(frames[k]!.y, 12);
      expect(p.segment).toBe(k);
    }
    // Just after leaving a peg the ball rises before it falls.
    const after = ballPosition(frames, 2.1 / segments);
    expect(after.y).toBeLessThan(frames[2]!.y);
    const end = ballPosition(frames, 2);
    expect(end).toMatchObject({ x: frames.at(-1)!.x, segment: segments - 1, done: true });
    expect(end.y).toBeCloseTo(frames.at(-1)!.y, 12);
  });

  it('times a drop per row', () => {
    expect(dropDuration(8)).toBe(9 * 130);
    expect(dropDuration(16, 100)).toBe(1700);
  });
});
