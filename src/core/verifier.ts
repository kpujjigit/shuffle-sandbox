/**
 * Stateless round verification (docs/ARCHITECTURE.md §2, SPEC.md §4.1 item 5).
 *
 * Given a revealed server seed, client seed and nonce, these functions rebuild
 * the exact outcome a round produced, using the same RNG and outcome mapping
 * the games use. Nothing here reads or writes app state.
 */
import { coinflipBytesNeeded, coinSidesFromBytes, type CoinflipMode } from './coinflip';
import { DICE_BYTES } from './dice';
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
