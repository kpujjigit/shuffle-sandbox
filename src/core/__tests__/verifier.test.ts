import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyCoinflip, verifyDice, verifyServerSeedHash } from '../verifier';

const seeds = { serverSeed: 'a'.repeat(64), clientSeed: 'verify-me', nonce: 3 };
const nodeBlock = () => createHmac('sha256', seeds.serverSeed).update(`${seeds.clientSeed}:${seeds.nonce}`).digest();

describe('verifier', () => {
  it('checks the SHA-256 commitment, ignoring case and whitespace', async () => {
    const hash = createHash('sha256').update(seeds.serverSeed).digest('hex');
    expect(await verifyServerSeedHash(seeds.serverSeed, hash)).toBe(true);
    expect(await verifyServerSeedHash(seeds.serverSeed, ` ${hash.toUpperCase()} `)).toBe(true);
    expect(await verifyServerSeedHash('b'.repeat(64), hash)).toBe(false);
  });

  it('rebuilds Coinflip flips from an independent HMAC', async () => {
    const block = nodeBlock();
    const expected = [...block].map((b) => (b < 128 ? 0 : 1));
    expect(await verifyCoinflip(seeds, 'classic')).toEqual(expected.slice(0, 1));
    expect(await verifyCoinflip(seeds, 'streak')).toEqual(expected.slice(0, 20));
    expect(await verifyCoinflip(seeds, 'target', 7)).toEqual(expected.slice(0, 7));
  });

  it('rebuilds the Dice roll from an independent HMAC', async () => {
    const u32 = nodeBlock().readUInt32BE(0);
    expect(await verifyDice(seeds)).toBe(Math.floor((u32 / 2 ** 32) * 10_000) / 100);
  });
});
