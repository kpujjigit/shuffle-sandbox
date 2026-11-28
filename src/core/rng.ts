/**
 * Deterministic provably fair RNG built on the Web Crypto API.
 *
 * Pipeline (SPEC.md §4, docs/ARCHITECTURE.md §3):
 *   commitment  = SHA-256(serverSeed)                      shown before play
 *   block[c]    = HMAC-SHA256(key = serverSeed, msg)       32 bytes per block
 *   msg         = `${clientSeed}:${nonce}`                 block 0 (SPEC.md §4.2)
 *               = `${clientSeed}:${nonce}:${cursor}`       blocks 1, 2, … (ARCHITECTURE.md §3)
 *   floats      = big-endian UInt32 / 2^32 for each 4 bytes, in [0, 1)
 *
 * Block 0 uses the SPEC.md message exactly, so any outcome that needs at most
 * 32 bytes (Coinflip, Dice, Plinko up to 16 rows, Mines up to 8 mines) is
 * byte-for-byte what SPEC.md §4.2 produces. Longer streams append further
 * blocks using the ARCHITECTURE.md cursor message.
 *
 * Seeds are only ever generated with crypto.getRandomValues. Math.random is
 * never used (CLAUDE.md §3).
 */

const encoder = new TextEncoder();

export const HMAC_BLOCK_BYTES = 32;
export const SERVER_SEED_BYTES = 32;
export const CLIENT_SEED_MAX_LENGTH = 64;
const CLIENT_SEED_PATTERN = /^[a-zA-Z0-9_-]+$/;
const UINT32_RANGE = 4_294_967_296;

function subtle(): SubtleCrypto {
  return globalThis.crypto.subtle;
}

function toBytes(input: string | Uint8Array): Uint8Array<ArrayBuffer> {
  return typeof input === 'string' ? encoder.encode(input) : new Uint8Array(input);
}

/** Lowercase hex encoding of a byte array. */
export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

/** SHA-256 digest of a UTF-8 string or raw bytes. */
export async function sha256(input: string | Uint8Array): Promise<Uint8Array> {
  const digest = await subtle().digest('SHA-256', toBytes(input));
  return new Uint8Array(digest);
}

/** Hex SHA-256 digest; used for the server seed commitment hash. */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  return bytesToHex(await sha256(input));
}

/** HMAC-SHA256(key, message) with UTF-8 encoded key and message. */
export async function hmacSha256(key: string, message: string): Promise<Uint8Array> {
  const cryptoKey = await subtle().importKey(
    'raw',
    toBytes(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await subtle().sign('HMAC', cryptoKey, toBytes(message));
  return new Uint8Array(signature);
}

function assertNonNegativeInteger(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer, received ${String(value)}`);
  }
}

/** HMAC message for a given block: SPEC.md format for cursor 0, cursor-suffixed after. */
export function buildHmacMessage(clientSeed: string, nonce: number, cursor = 0): string {
  assertNonNegativeInteger(nonce, 'nonce');
  assertNonNegativeInteger(cursor, 'cursor');
  return cursor === 0 ? `${clientSeed}:${nonce}` : `${clientSeed}:${nonce}:${cursor}`;
}

/**
 * Deterministic byte stream for one round. Returns exactly `count` bytes,
 * drawing as many 32-byte HMAC blocks as needed.
 */
export async function generateBytes(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number = HMAC_BLOCK_BYTES,
): Promise<Uint8Array> {
  assertNonNegativeInteger(count, 'count');
  const out = new Uint8Array(count);
  const blocks = Math.ceil(count / HMAC_BLOCK_BYTES);
  for (let cursor = 0; cursor < blocks; cursor++) {
    const block = await hmacSha256(serverSeed, buildHmacMessage(clientSeed, nonce, cursor));
    const offset = cursor * HMAC_BLOCK_BYTES;
    out.set(block.subarray(0, Math.min(HMAC_BLOCK_BYTES, count - offset)), offset);
  }
  return out;
}

/** Big-endian UInt32 at `offset` divided by 2^32, giving a float in [0, 1). */
export function bytesToFloat(bytes: Uint8Array, offset = 0): number {
  if (!Number.isInteger(offset) || offset < 0 || offset + 4 > bytes.length) {
    throw new RangeError('not enough bytes to read a float at this offset');
  }
  const value =
    ((bytes[offset] as number) << 24) |
    ((bytes[offset + 1] as number) << 16) |
    ((bytes[offset + 2] as number) << 8) |
    (bytes[offset + 3] as number);
  return (value >>> 0) / UINT32_RANGE;
}

/** Converts every complete 4-byte group into a float in [0, 1). */
export function bytesToFloats(bytes: Uint8Array): number[] {
  const floats: number[] = [];
  for (let offset = 0; offset + 4 <= bytes.length; offset += 4) {
    floats.push(bytesToFloat(bytes, offset));
  }
  return floats;
}

/** `count` deterministic floats in [0, 1) for one round (SPEC.md §4.2). */
export async function generateFloats(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  count: number,
): Promise<number[]> {
  assertNonNegativeInteger(count, 'count');
  return bytesToFloats(await generateBytes(serverSeed, clientSeed, nonce, count * 4));
}

// ---------------------------------------------------------------------------
// Seeds (SECURITY.md §2.1, §3.3)
// ---------------------------------------------------------------------------

/** Cryptographically secure random hex string of `byteLength` bytes. */
export function randomHex(byteLength: number): string {
  assertNonNegativeInteger(byteLength, 'byteLength');
  return bytesToHex(globalThis.crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** New 256-bit server seed as a 64-character hex string. */
export function generateServerSeed(): string {
  return randomHex(SERVER_SEED_BYTES);
}

/** New default client seed (128 bits, 32 hex characters). */
export function generateClientSeed(): string {
  return randomHex(16);
}

/**
 * Client seed input rule: truncate to 64 characters, then require
 * ^[a-zA-Z0-9_-]+$. Empty or invalid input is replaced with a fresh
 * CSPRNG-generated seed.
 */
export function sanitizeClientSeed(input: string): string {
  const truncated = input.slice(0, CLIENT_SEED_MAX_LENGTH);
  return CLIENT_SEED_PATTERN.test(truncated) ? truncated : generateClientSeed();
}

// ---------------------------------------------------------------------------
// Byte-to-outcome mapping (docs/ARCHITECTURE.md §3 "Exact Byte Consumption")
// ---------------------------------------------------------------------------

export type CoinSide = 0 | 1; // 0 = Heads, 1 = Tails
export type PlinkoDirection = 0 | 1; // 0 = Left, 1 = Right

function byteAt(bytes: Uint8Array, index: number): number {
  const value = bytes[index];
  if (value === undefined) throw new RangeError(`byte stream too short: need index ${index}`);
  return value;
}

/**
 * Coinflip: byte[index] < 128 is Heads (0), otherwise Tails (1). This equals
 * SPEC.md's "float < 0.5" rule because the float's top bit is byte 0's top bit.
 */
export function coinflipFromBytes(bytes: Uint8Array, index = 0): CoinSide {
  return byteAt(bytes, index) < 128 ? 0 : 1;
}

/** Dice roll in [0.00, 99.99]: floor(float * 10000) / 100. */
export function diceRollFromBytes(bytes: Uint8Array, offset = 0): number {
  return Math.floor(bytesToFloat(bytes, offset) * 10_000) / 100;
}

/** Bytes needed to place `mines` mines (4 per Fisher-Yates step). */
export function minesBytesNeeded(mines: number): number {
  return mines * 4;
}

/**
 * Mines: partial Fisher-Yates over tiles [0..24]. Step i reads float f from
 * bytes [4i, 4i + 4), swaps A[i] with A[i + floor(f * (25 - i))]. The first
 * `mines` entries are the mine tile indices, in draw order.
 */
export function minePositionsFromBytes(bytes: Uint8Array, mines: number, tiles = 25): number[] {
  if (!Number.isInteger(mines) || mines < 1 || mines >= tiles) {
    throw new RangeError(`mines must be within [1, ${tiles - 1}]`);
  }
  const board = Array.from({ length: tiles }, (_, i) => i);
  for (let i = 0; i < mines; i++) {
    const j = i + Math.floor(bytesToFloat(bytes, i * 4) * (tiles - i));
    const tmp = board[i] as number;
    board[i] = board[j] as number;
    board[j] = tmp;
  }
  return board.slice(0, mines);
}

/** Plinko path: byte[r] >= 128 is Right (1), otherwise Left (0), for each row. */
export function plinkoPathFromBytes(bytes: Uint8Array, rows: number): PlinkoDirection[] {
  if (!Number.isInteger(rows) || rows < 1) throw new RangeError('rows must be a positive integer');
  const path: PlinkoDirection[] = [];
  for (let r = 0; r < rows; r++) {
    path.push(byteAt(bytes, r) >= 128 ? 1 : 0);
  }
  return path;
}

/** Landing bucket index: the number of rightward deflections, in [0, R]. */
export function plinkoBucketFromPath(path: readonly PlinkoDirection[]): number {
  return path.reduce<number>((sum, dir) => sum + dir, 0);
}
