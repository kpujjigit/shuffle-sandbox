import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  CLIENT_SEED_MAX_LENGTH,
  buildHmacMessage,
  bytesToFloat,
  bytesToFloats,
  bytesToHex,
  coinflipFromBytes,
  diceRollFromBytes,
  generateBytes,
  generateClientSeed,
  generateFloats,
  generateServerSeed,
  hmacSha256,
  minePositionsFromBytes,
  minesBytesNeeded,
  plinkoBucketFromPath,
  plinkoPathFromBytes,
  randomHex,
  sanitizeClientSeed,
  sha256,
  sha256Hex,
} from '../rng';

const SERVER = 'server-seed';
const CLIENT = 'client-seed';

/** Independent reference implementation using node:crypto. */
function referenceBlock(key: string, message: string): Buffer {
  return createHmac('sha256', key).update(message).digest();
}

describe('SHA-256', () => {
  it('matches FIPS 180-2 vectors', async () => {
    expect(await sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await sha256Hex(new Uint8Array([0x61, 0x62, 0x63]))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect((await sha256('abc')).length).toBe(32);
  });

  it('matches node:crypto for a server seed commitment', async () => {
    const seed = 'a'.repeat(64);
    expect(await sha256Hex(seed)).toBe(createHash('sha256').update(seed).digest('hex'));
  });
});

describe('HMAC-SHA256', () => {
  it('matches RFC 4231 test case 2', async () => {
    const mac = await hmacSha256('Jefe', 'what do ya want for nothing?');
    expect(bytesToHex(mac)).toBe('5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
  });
});

describe('byte stream', () => {
  it('builds SPEC block-0 messages and cursor-suffixed later blocks', () => {
    expect(buildHmacMessage('abc', 7)).toBe('abc:7');
    expect(buildHmacMessage('abc', 7, 0)).toBe('abc:7');
    expect(buildHmacMessage('abc', 7, 2)).toBe('abc:7:2');
    expect(() => buildHmacMessage('abc', -1)).toThrow(RangeError);
    expect(() => buildHmacMessage('abc', 1.5)).toThrow(RangeError);
    expect(() => buildHmacMessage('abc', 1, -1)).toThrow(RangeError);
  });

  it('produces pinned deterministic vectors', async () => {
    const bytes = await generateBytes(SERVER, CLIENT, 0, 64);
    expect(bytesToHex(bytes)).toBe(
      'e4855fab63cbdebbb54a426a78d98f48a3edc2bda72642152997c70bd1ec7c33' +
        'bb26839f027c7b8a9177b093cebfb07eea2216c0c5cfff1e8284c095f8031b6f',
    );
    expect(await generateFloats(SERVER, CLIENT, 0, 2)).toEqual([0.8926601212006062, 0.389829559950158]);
  });

  it('defaults to one 32-byte block and supports partial and empty lengths', async () => {
    const full = await generateBytes(SERVER, CLIENT, 3);
    expect(full).toHaveLength(32);
    expect(bytesToHex(full)).toBe(referenceBlock(SERVER, `${CLIENT}:3`).toString('hex'));
    expect(await generateBytes(SERVER, CLIENT, 3, 5)).toEqual(full.slice(0, 5));
    expect(await generateBytes(SERVER, CLIENT, 3, 0)).toHaveLength(0);
    const long = await generateBytes(SERVER, CLIENT, 3, 70);
    expect(long).toHaveLength(70);
    expect(long.slice(64)).toEqual(new Uint8Array(referenceBlock(SERVER, `${CLIENT}:3:2`).subarray(0, 6)));
    await expect(generateBytes(SERVER, CLIENT, 0, -1)).rejects.toThrow(RangeError);
    await expect(generateFloats(SERVER, CLIENT, 0, 1.5)).rejects.toThrow(RangeError);
  });

  it('is reproducible and matches node:crypto across 100,000 nonces', async () => {
    let heads = 0;
    for (let nonce = 0; nonce < 100_000; nonce++) {
      const bytes = await generateBytes(SERVER, CLIENT, nonce, 32);
      const ref = referenceBlock(SERVER, `${CLIENT}:${nonce}`);
      if (bytes[0] !== ref[0] || bytes[31] !== ref[31]) {
        throw new Error(`mismatch at nonce ${nonce}`);
      }
      if (coinflipFromBytes(bytes) === 0) heads++;
    }
    // Fair coin: 100k flips land within ±1% of 50% (≈6.3σ).
    expect(heads / 100_000).toBeGreaterThan(0.49);
    expect(heads / 100_000).toBeLessThan(0.51);
    // Spot-check full equality and repeatability.
    const again = await generateBytes(SERVER, CLIENT, 99_999, 32);
    expect(bytesToHex(again)).toBe(referenceBlock(SERVER, `${CLIENT}:99999`).toString('hex'));
  }, 60_000);

  it('changes output when any input changes', async () => {
    const base = bytesToHex(await generateBytes(SERVER, CLIENT, 1));
    expect(bytesToHex(await generateBytes(SERVER, CLIENT, 2))).not.toBe(base);
    expect(bytesToHex(await generateBytes(SERVER, 'other', 1))).not.toBe(base);
    expect(bytesToHex(await generateBytes('other', CLIENT, 1))).not.toBe(base);
  });
});

describe('float conversion', () => {
  it('reads big-endian UInt32 / 2^32 in [0, 1)', () => {
    expect(bytesToFloat(new Uint8Array([0, 0, 0, 0]))).toBe(0);
    expect(bytesToFloat(new Uint8Array([0x80, 0, 0, 0]))).toBe(0.5);
    expect(bytesToFloat(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).toBe(4294967295 / 4294967296);
    expect(bytesToFloat(new Uint8Array([9, 0, 0, 0, 1]), 1)).toBe(1 / 4294967296);
  });

  it('rejects out-of-range offsets', () => {
    expect(() => bytesToFloat(new Uint8Array(3))).toThrow(RangeError);
    expect(() => bytesToFloat(new Uint8Array(8), 5)).toThrow(RangeError);
    expect(() => bytesToFloat(new Uint8Array(8), -1)).toThrow(RangeError);
    expect(() => bytesToFloat(new Uint8Array(8), 0.5)).toThrow(RangeError);
  });

  it('converts complete 4-byte groups and ignores a trailing remainder', () => {
    expect(bytesToFloats(new Uint8Array([0x80, 0, 0, 0, 0x40, 0, 0, 0, 0xff]))).toEqual([0.5, 0.25]);
    expect(bytesToFloats(new Uint8Array(0))).toEqual([]);
  });
});

describe('seeds', () => {
  it('generates 256-bit hex server seeds and 128-bit client seeds', () => {
    const a = generateServerSeed();
    const b = generateServerSeed();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
    expect(generateClientSeed()).toMatch(/^[0-9a-f]{32}$/);
    expect(randomHex(0)).toBe('');
    expect(() => randomHex(-1)).toThrow(RangeError);
  });

  it('sanitizes client seeds per SECURITY §3.3', () => {
    expect(sanitizeClientSeed('my_seed-42')).toBe('my_seed-42');
    expect(sanitizeClientSeed('x'.repeat(100))).toBe('x'.repeat(CLIENT_SEED_MAX_LENGTH));
    expect(sanitizeClientSeed('')).toMatch(/^[0-9a-f]{32}$/);
    expect(sanitizeClientSeed('bad seed!')).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('byte-to-outcome mapping', () => {
  it('maps Coinflip byte < 128 to Heads', () => {
    expect(coinflipFromBytes(new Uint8Array([127]))).toBe(0);
    expect(coinflipFromBytes(new Uint8Array([128]))).toBe(1);
    expect(coinflipFromBytes(new Uint8Array([0, 200]), 1)).toBe(1);
    expect(() => coinflipFromBytes(new Uint8Array(0))).toThrow(RangeError);
  });

  it('maps Dice to floor(f * 10000) / 100', () => {
    expect(diceRollFromBytes(new Uint8Array([0, 0, 0, 0]))).toBe(0);
    expect(diceRollFromBytes(new Uint8Array([0xff, 0xff, 0xff, 0xff]))).toBe(99.99);
    expect(diceRollFromBytes(new Uint8Array([0x80, 0, 0, 0]))).toBe(50);
  });

  it('places mines with a partial Fisher-Yates shuffle', () => {
    expect(minesBytesNeeded(3)).toBe(12);
    // All-zero floats: j = i every step, so mines are tiles 0..M-1.
    expect(minePositionsFromBytes(new Uint8Array(12), 3)).toEqual([0, 1, 2]);
    // f = 0.5 at step 0: j = floor(0.5 * 25) = 12.
    expect(minePositionsFromBytes(new Uint8Array([0x80, 0, 0, 0]), 1)).toEqual([12]);
    // Max float: step 0 swaps tile 24 to the front, step 1 swaps tile 0 (now at 24) to slot 1.
    expect(minePositionsFromBytes(new Uint8Array(8).fill(0xff), 2)).toEqual([24, 0]);
    expect(() => minePositionsFromBytes(new Uint8Array(100), 0)).toThrow(RangeError);
    expect(() => minePositionsFromBytes(new Uint8Array(100), 25)).toThrow(RangeError);
    expect(() => minePositionsFromBytes(new Uint8Array(100), 2.5)).toThrow(RangeError);
    expect(() => minePositionsFromBytes(new Uint8Array(4), 2)).toThrow(RangeError);
  });

  it('produces unique, deterministic mine positions from the stream', async () => {
    const bytes = await generateBytes(SERVER, CLIENT, 0, minesBytesNeeded(24));
    const mines = minePositionsFromBytes(bytes, 24);
    expect(new Set(mines).size).toBe(24);
    for (const tile of mines) expect(tile).toBeGreaterThanOrEqual(0);
    for (const tile of mines) expect(tile).toBeLessThan(25);
    const three = minePositionsFromBytes(await generateBytes(SERVER, CLIENT, 0, 12), 3);
    expect(three).toEqual([22, 10, 18]);
  });

  it('maps Plinko bytes >= 128 to Right and sums the bucket', async () => {
    const path = plinkoPathFromBytes(new Uint8Array([0, 127, 128, 255]), 4);
    expect(path).toEqual([0, 0, 1, 1]);
    expect(plinkoBucketFromPath(path)).toBe(2);
    expect(plinkoBucketFromPath([])).toBe(0);
    const pinned = plinkoPathFromBytes(await generateBytes(SERVER, CLIENT, 0, 8), 8);
    expect(pinned.join('')).toBe('11010111');
    expect(plinkoBucketFromPath(pinned)).toBe(6);
    expect(() => plinkoPathFromBytes(new Uint8Array(4), 8)).toThrow(RangeError);
    expect(() => plinkoPathFromBytes(new Uint8Array(4), 0)).toThrow(RangeError);
  });
});
