import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { minePositionsFromBytes } from '../rng';
import { verifyCoinflip, verifyDice, verifyMines, verifyPlinko, verifyServerSeedHash } from '../verifier';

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

  it('rebuilds Mines positions, drawing a second HMAC block past 8 mines', async () => {
    const block1 = createHmac('sha256', seeds.serverSeed).update(`${seeds.clientSeed}:${seeds.nonce}:1`).digest();
    const stream = Buffer.concat([nodeBlock(), block1]);
    expect(await verifyMines(seeds, 3)).toEqual(minePositionsFromBytes(stream, 3));
    expect(await verifyMines(seeds, 12)).toEqual(minePositionsFromBytes(stream, 12));
  });

  it('rebuilds a Plinko drop from an independent HMAC', async () => {
    const path = [...nodeBlock()].slice(0, 12).map((b) => (b >= 128 ? 1 : 0));
    const drop = await verifyPlinko(seeds, 12, 'high');
    expect(drop.path).toEqual(path);
    expect(drop.bucket).toBe(path.filter((d) => d === 1).length);
  });
});
