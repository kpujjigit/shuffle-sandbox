import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MINES_TILES, calculateMinesMultiplier } from '../math';
import {
  canCollectMines,
  collectMines,
  gemsFound,
  isMine,
  isValidTile,
  minesMultiplier,
  minesRoundBytes,
  nextMinesStep,
  replayMines,
  revealTile,
  startMines,
  type MinesState,
} from '../mines';
import { minePositionsFromBytes } from '../rng';

/** Bytes for `mines` steps, from an independent HMAC (enough blocks for 24 mines). */
function stream(mines: number): Uint8Array {
  const out = new Uint8Array(mines * 4);
  for (let c = 0; c * 32 < out.length; c++) {
    const msg = c === 0 ? 'mines-test:0' : `mines-test:0:${c}`;
    out.set(createHmac('sha256', 'k'.repeat(64)).update(msg).digest().subarray(0, Math.min(32, out.length - c * 32)), c * 32);
  }
  return out;
}

const safeTiles = (s: MinesState) => Array.from({ length: MINES_TILES }, (_, i) => i).filter((t) => !isMine(s, t));

describe('startMines', () => {
  it('places the mines the Fisher-Yates draw chose', () => {
    const bytes = stream(5);
    const s = startMines(bytes, 5);
    expect(s).toEqual({ mines: 5, minePositions: minePositionsFromBytes(bytes, 5), revealed: [], status: 'active' });
    expect(new Set(s.minePositions).size).toBe(5);
  });

  it('needs 4 bytes per mine, with the count clamped', () => {
    expect(minesRoundBytes(3)).toBe(12);
    expect(minesRoundBytes(24)).toBe(96);
    expect(minesRoundBytes(99)).toBe(96);
  });

  it('accepts tile indices 0–24 only', () => {
    expect(isValidTile(0)).toBe(true);
    expect(isValidTile(24)).toBe(true);
    expect(isValidTile(25)).toBe(false);
    expect(isValidTile(-1)).toBe(false);
    expect(isValidTile(1.5)).toBe(false);
  });
});

describe('revealTile', () => {
  const s0 = startMines(stream(3), 3);
  const [g1, g2] = safeTiles(s0) as [number, number];
  const mine = s0.minePositions[0] as number;

  it('counts gems and prices them with the SPEC.md formula', () => {
    expect(minesMultiplier(s0)).toBe(0);
    expect(canCollectMines(s0)).toBe(false);
    const s1 = revealTile(s0, g1);
    expect(gemsFound(s1)).toBe(1);
    expect(minesMultiplier(s1)).toBe(1.11);
    expect(canCollectMines(s1)).toBe(true);
    const s2 = revealTile(s1, g2);
    expect(minesMultiplier(s2)).toBe(1.27);
    expect(nextMinesStep(s2)).toEqual({ multiplier: 1.46, chance: 20 / 23 });
  });

  it('ends the round on a mine and forfeits the multiplier', () => {
    const lost = revealTile(revealTile(s0, g1), mine);
    expect(lost.status).toBe('lost');
    expect(lost.revealed).toEqual([g1, mine]);
    expect(minesMultiplier(lost)).toBe(0);
    expect(canCollectMines(lost)).toBe(false);
    expect(nextMinesStep(lost)).toBeNull();
    expect(() => revealTile(lost, g2)).toThrow(/already over/);
  });

  it('rejects repeated and out-of-range tiles', () => {
    const s1 = revealTile(s0, g1);
    expect(() => revealTile(s1, g1)).toThrow(/already revealed/);
    expect(() => revealTile(s1, 25)).toThrow(RangeError);
  });

  it('clears the board after the last gem', () => {
    let s = startMines(stream(24), 24);
    const [only] = safeTiles(s) as [number];
    expect(nextMinesStep(s)).toEqual({ multiplier: 24.5, chance: 1 / 25 });
    s = revealTile(s, only);
    expect(s.status).toBe('cleared');
    expect(minesMultiplier(s)).toBe(24.5);
    expect(nextMinesStep(s)).toBeNull();
  });

  it('has no next step when every gem is open but the status is still active', () => {
    const s = startMines(stream(24), 24);
    const forged: MinesState = { ...s, revealed: safeTiles(s) };
    expect(nextMinesStep(forged)).toBeNull();
  });
});

describe('collectMines', () => {
  it('collects after a gem and refuses otherwise', () => {
    const s0 = startMines(stream(1), 1);
    expect(() => collectMines(s0)).toThrow(/nothing to collect/);
    const s1 = revealTile(s0, safeTiles(s0)[0] as number);
    const done = collectMines(s1);
    expect(done.status).toBe('collected');
    expect(minesMultiplier(done)).toBe(calculateMinesMultiplier(1, 1));
  });
});

describe('replayMines', () => {
  it('replays picks and ignores any after the round ended', () => {
    const bytes = stream(3);
    const s0 = startMines(bytes, 3);
    const [g1] = safeTiles(s0) as [number];
    const mine = s0.minePositions[1] as number;
    expect(replayMines(bytes, 3, [g1])).toEqual(revealTile(s0, g1));
    const lost = replayMines(bytes, 3, [g1, mine, 7]);
    expect(lost.status).toBe('lost');
    expect(lost.revealed).toEqual([g1, mine]);
  });
});
