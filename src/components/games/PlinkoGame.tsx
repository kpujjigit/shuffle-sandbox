import { useRef, useState } from 'react';
import { PLINKO_ROWS, doubleBet, formatCoins, halveBet, type PlinkoRisk } from '../../core/math';
import {
  boardBounds,
  dropDuration,
  plinkoBuckets,
  plinkoBytesNeeded,
  plinkoKeyframes,
  resolvePlinkoDrop,
  type PlinkoDrop,
} from '../../core/plinko';
import { generateBytes } from '../../core/rng';
import { delay, prefersReducedMotion } from '../../hooks/delay';
import { useElementSize } from '../../hooks/useElementSize';
import { useHaptics } from '../../hooks/useHaptics';
import { useHotkeys } from '../../hooks/useHotkeys';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import { useSound } from '../../hooks/useSound';
import { PLINKO_MAX_IN_FLIGHT } from '../../store/sandboxStore';
import { BetControls } from '../layout/BetControls';
import { ActionButton, GameLayout, HotkeyHint } from '../layout/GameLayout';
import { Segmented } from '../ui/Segmented';
import { MIN_ROW_SQUISH, PlinkoCanvas, type PlinkoCanvasHandle } from './PlinkoCanvas';

const RISK_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
] as const;

const RECENT_MAX = 6;
/** Bucket row (28px) plus its gap above, kept out of the board's height budget. */
const BUCKET_ROW_PX = 34;
/** Minimum gap between peg ticks so many balls don't stack into noise. */
const PEG_SOUND_GAP_MS = 28;

interface GameProps {
  amount: number;
  onAmountChange: (amount: number) => void;
}

interface Recent {
  id: number;
  multiplier: number;
  win: boolean;
}

const fmtX = (m: number) => `${m.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}×`;

/** Bucket colour tier: violet for big multipliers, amber around break-even, muted below 1×. */
function bucketTone(m: number): string {
  if (m >= 10) return 'plinko-bucket-hot';
  if (m >= 2) return 'plinko-bucket-warm';
  if (m >= 1) return 'plinko-bucket-even';
  return 'plinko-bucket-cold';
}

/** Plinko (SPEC.md §3.4): 8–16 rows, three risk levels, several balls in the air at once. */
export function PlinkoGame({ amount, onAmountChange }: GameProps) {
  const store = useStore();
  const { sandbox, serverSeedHash, activeRounds } = useSandbox();
  const [rows, setRows] = useState<number>(12);
  const [risk, setRisk] = useState<PlinkoRisk>('medium');
  const [inFlight, setInFlight] = useState(0);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [hits, setHits] = useState<Record<number, number>>({});
  const [notice, setNotice] = useState('');
  const [inspect, setInspect] = useState<number | null>(null);
  const canvasRef = useRef<PlinkoCanvasHandle>(null);
  const pending = useRef(0);
  const lastPeg = useRef(0);
  const areaRef = useRef<HTMLDivElement>(null);
  const area = useElementSize(areaRef);
  const haptic = useHaptics();
  const sound = useSound();

  const otherGameActive = activeRounds.some((r) => r.ticket.gameId !== 'plinko');
  const full = activeRounds.length >= PLINKO_MAX_IN_FLIGHT;
  const buckets = plinkoBuckets(rows, risk);
  const bounds = boardBounds(rows);
  const boardHeight = bounds.bottom - bounds.top;
  const boardArea = area.height - BUCKET_ROW_PX;
  const scale = Math.max(0, Math.min(area.width / (bounds.halfWidth * 2), boardArea / (boardHeight * MIN_ROW_SQUISH), 34));
  const squish = scale > 0 ? Math.min(1, Math.max(MIN_ROW_SQUISH, boardArea / (boardHeight * scale))) : 1;
  const bucketWidth = Math.max(0, scale - 2);
  // Fit the longest label: mono digits are about 0.6em wide.
  const longest = Math.max(...buckets.map((b) => b.label.length));
  const bucketFont = Math.max(7, Math.min(11, scale * 0.45, (bucketWidth - 2) / (longest * 0.58)));

  const land = (drop: PlinkoDrop, id: number, payout: number) => {
    setHits((h) => ({ ...h, [drop.bucket]: (h[drop.bucket] ?? 0) + 1 }));
    setRecent((r) => [{ id, multiplier: drop.multiplier, win: drop.win }, ...r].slice(0, RECENT_MAX));
    sound('bucket', { multiplier: drop.multiplier });
    haptic(drop.win ? 'collect' : 'tap');
    setNotice(drop.win ? `${fmtX(drop.multiplier)} · won ${formatCoins(payout)} Coins` : `${fmtX(drop.multiplier)}`);
  };

  const dropBall = async () => {
    if (otherGameActive) return;
    const ticket = store.beginRound('plinko', amount, { rows, risk });
    if (!ticket) {
      if (full) setNotice(`Up to ${PLINKO_MAX_IN_FLIGHT} balls at once.`);
      else setNotice(serverSeedHash ? 'Not enough Coins for that amount.' : 'Preparing seeds…');
      return;
    }
    pending.current += 1;
    setInFlight(pending.current);
    try {
      let bytes: Uint8Array;
      try {
        bytes = await generateBytes(ticket.serverSeed, ticket.clientSeed, ticket.nonce, plinkoBytesNeeded(rows));
      } catch {
        store.cancelRound(ticket);
        setNotice('Could not generate this round. Your Coins were returned.');
        return;
      }
      // The full path is fixed here, before the ball is drawn.
      const drop = resolvePlinkoDrop(bytes, rows, risk);
      const duration = prefersReducedMotion() ? 0 : dropDuration(rows);
      canvasRef.current?.addBall({
        id: ticket.nonce,
        startTime: performance.now(),
        duration,
        path: drop.path,
        keyframes: plinkoKeyframes(drop.path),
      });
      await delay(duration);
      const record = store.settleRound(ticket, {
        win: drop.win,
        multiplier: drop.multiplier,
        params: { rows: drop.rows, risk, bucket: drop.bucket },
        outcome: drop.path,
      });
      land(drop, record.id, record.payout);
    } finally {
      pending.current -= 1;
      setInFlight(pending.current);
    }
  };

  const onPeg = (row: number) => {
    const now = performance.now();
    if (now - lastPeg.current < PEG_SOUND_GAP_MS) return;
    lastPeg.current = now;
    sound('peg', { row, rows });
  };

  const configLocked = inFlight > 0 || activeRounds.length > 0;

  useHotkeys({
    Space: () => void dropBall(),
    KeyW: () => onAmountChange(doubleBet(amount, sandbox.balance)),
    KeyS: () => onAmountChange(halveBet(amount, sandbox.balance)),
  });

  const inspected = inspect === null ? null : buckets[inspect];

  const stage = (
    <div className="flex min-h-0 w-full max-w-md flex-1 flex-col items-center gap-1.5">
      <div ref={areaRef} className="relative flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-1.5">
        {/* The pyramid's top corners are empty, so the status and recent results sit there. */}
        <p
          role="status"
          className={`absolute left-0 top-0 max-w-[45%] text-xs font-semibold ${notice.includes('won') ? 'text-accent-primary' : 'text-text-secondary'}`}
        >
          {inspected
            ? `${fmtX(inspected.multiplier)} · ${(inspected.chance * 100).toPrecision(3)}% chance`
            : notice || `${rows} rows · ${risk} risk`}
        </p>
        <ol aria-label="Recent drops" className="absolute right-0 top-0 flex flex-col items-end gap-1">
          {recent.map((r) => (
            <li
              key={r.id}
              className={`numeric-display rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                r.win ? 'bg-accent-secondary/30 text-text-primary' : 'bg-control text-text-muted'
              }`}
            >
              {fmtX(r.multiplier)}
            </li>
          ))}
        </ol>
        <PlinkoCanvas ref={canvasRef} rows={rows} scale={scale} squish={squish} onPeg={onPeg} />
        <div role="group" className="flex shrink-0 justify-center gap-0.5" style={{ width: (rows + 1) * scale }} aria-label="Buckets">
          {buckets.map((b) => (
            <button
              key={`${rows}-${risk}-${b.index}-${hits[b.index] ?? 0}`}
              type="button"
              onClick={() => setInspect((i) => (i === b.index ? null : b.index))}
              onBlur={() => setInspect(null)}
              aria-label={`Bucket ${b.index + 1}: ${fmtX(b.multiplier)}`}
              title={`${fmtX(b.multiplier)} · ${(b.chance * 100).toPrecision(3)}%`}
              className={`plinko-bucket numeric-display ${bucketTone(b.multiplier)} ${hits[b.index] ? 'plinko-bucket-hit' : ''}`}
              style={{ width: bucketWidth, fontSize: bucketFont }}
            >
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const dock = (
    <>
      <div className="flex gap-2">
        <div className="min-w-0 flex-[3]">
          <Segmented
            label="Risk"
            value={risk}
            options={RISK_OPTIONS}
            onChange={(v) => {
              setRisk(v);
              setHits({});
            }}
            disabled={configLocked}
          />
        </div>
        <label className={`relative flex min-h-[52px] flex-1 flex-col items-center justify-center rounded-xl bg-control ${configLocked ? "opacity-50" : ""}`}>
          <span className="text-[10px] text-text-muted">Rows</span>
          <span className="numeric-display text-sm font-medium">{rows} ▾</span>
          <select
            aria-label="Rows"
            value={rows}
            disabled={configLocked}
            onChange={(e) => {
              setRows(Number(e.target.value));
              setHits({});
            }}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          >
            {PLINKO_ROWS.map((r) => (
              <option key={r} value={r}>
                {r} rows
              </option>
            ))}
          </select>
        </label>
      </div>
      <BetControls amount={amount} onChange={onAmountChange} />
      <ActionButton disabled={otherGameActive || full} onClick={() => void dropBall()}>
        Drop ball
        {inFlight > 0 && <span className="numeric-display text-[10px] font-normal">{inFlight} in play</span>}
      </ActionButton>
      <HotkeyHint>Space drop · W double · S halve</HotkeyHint>
    </>
  );

  return <GameLayout stage={stage} dock={dock} />;
}
