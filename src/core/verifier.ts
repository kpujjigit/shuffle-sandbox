/**
 * Stateless round verification (docs/ARCHITECTURE.md §2, SPEC.md §4.1 item 5).
 *
 * Given a revealed server seed, client seed and nonce, these functions rebuild
 * the exact outcome a round produced, using the same RNG and outcome mapping
 * the games use. Nothing here reads or writes app state.
 */
import { coinflipBytesNeeded, coinSidesFromBytes, type CoinflipMode } from './coinflip';
import { DICE_BYTES } from './dice';
import type { PlinkoRisk } from './math';
import { minesRoundBytes, startMines } from './mines';
import { plinkoBytesNeeded, resolvePlinkoDrop, type PlinkoDrop } from './plinko';
import { diceRollFromBytes, generateBytes, sha256Hex, type CoinSide } from './rng';

export interface SeedTriple {
  serverSeed: string;
  clientSeed: string;
  nonce: number;
}

/** True when SHA-256(serverSeed) matches the published commitment (case-insensitive). */
export async function verifyServerSeedHash(serverSeed: string, expectedHash: string): Promise<boolean> {
  return (await sha256Hex(serverSeed)) === expectedHash.trim().toLowerCase();
}

/** The flips a Coinflip round produced. Streak mode returns all 20 pre-drawn flips. */
export async function verifyCoinflip(
  seeds: SeedTriple,
  mode: CoinflipMode,
  flips = 1,
): Promise<CoinSide[]> {
  const count = coinflipBytesNeeded(mode, flips);
  const bytes = await generateBytes(seeds.serverSeed, seeds.clientSeed, seeds.nonce, count);
  return coinSidesFromBytes(bytes, count);
}

/** The roll a Dice round produced, 0.00 to 99.99. */
export async function verifyDice(seeds: SeedTriple): Promise<number> {
  const bytes = await generateBytes(seeds.serverSeed, seeds.clientSeed, seeds.nonce, DICE_BYTES);
  return diceRollFromBytes(bytes, 0);
}

/** Mine positions of a Mines round, in draw order. */
export async function verifyMines(seeds: SeedTriple, mines: number): Promise<number[]> {
  const bytes = await generateBytes(seeds.serverSeed, seeds.clientSeed, seeds.nonce, minesRoundBytes(mines));
  return [...startMines(bytes, mines).minePositions];
}

/** Path, bucket and multiplier of a Plinko drop. */
export async function verifyPlinko(seeds: SeedTriple, rows: number, risk: PlinkoRisk): Promise<PlinkoDrop> {
  const bytes = await generateBytes(seeds.serverSeed, seeds.clientSeed, seeds.nonce, plinkoBytesNeeded(rows));
  return resolvePlinkoDrop(bytes, rows, risk);
}
