import { useEffect, useState, type ReactNode } from 'react';
import { coinSideLabel } from '../../core/coinflip';
import { formatDiceValue } from '../../core/dice';
import { formatCoins } from '../../core/math';
import { sha256Hex, type CoinSide } from '../../core/rng';
import { verifyCoinflip, verifyDice } from '../../core/verifier';
import { useSandbox, useStore } from '../../hooks/useSandboxStore';
import type { AuditRecord } from '../../store/sandboxStore';
import { Sheet } from '../ui/Sheet';

type VerifyGame = 'coinflip-classic' | 'coinflip-streak' | 'coinflip-target' | 'dice';

interface VerifyForm {
  game: VerifyGame;
  serverSeed: string;
  clientSeed: string;
  nonce: string;
  flips: string;
}

interface VerifyResult {
  hash: string;
  summary: string;
}

const GAME_OPTIONS: readonly { value: VerifyGame; label: string }[] = [
  { value: 'coinflip-classic', label: 'Coin Flip · Classic' },
  { value: 'coinflip-streak', label: 'Coin Flip · Streak' },
  { value: 'coinflip-target', label: 'Coin Flip · Target' },
  { value: 'dice', label: 'Dice' },
];

const field =
  'numeric-display w-full min-h-11 rounded-xl border border-border-subtle bg-control px-3 text-xs outline-none focus:border-accent-primary';

function sidesText(sides: readonly number[]): string {
  return sides.map((s) => (coinSideLabel(s as CoinSide) === 'Heads' ? 'H' : 'T')).join(' ');
}

export function describeOutcome(record: AuditRecord): string {
  return record.gameId === 'dice' ? formatDiceValue(record.outcome[0] ?? 0) : sidesText(record.outcome);
}

function verifyGameFor(record: AuditRecord): VerifyGame {
  if (record.gameId === 'dice') return 'dice';
  return `coinflip-${String(record.params.mode)}` as VerifyGame;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="mb-3">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-text-muted">{label}</div>
      {children}
    </div>
  );
}

/** SPEC.md §4.1: commitment hash, client seed, nonce, rotation, and the re-calculator. */
export function ProvablyFairDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useStore();
  const { sandbox, serverSeedHash, revealed, history, roundActive } = useSandbox();
  const [clientDraft, setClientDraft] = useState(sandbox.clientSeed);
  const [form, setForm] = useState<VerifyForm>({
    game: 'coinflip-classic',
    serverSeed: '',
    clientSeed: '',
    nonce: '0',
    flips: '10',
  });
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [error, setError] = useState('');

  useEffect(() => setClientDraft(sandbox.clientSeed), [sandbox.clientSeed, open]);

  const update = (patch: Partial<VerifyForm>) => {
    setForm((f) => ({ ...f, ...patch }));
    setResult(null);
    setError('');
  };

  const prefill = (record: AuditRecord) => {
    const seed = revealed.find((r) => r.serverSeedHash === record.serverSeedHash);
    update({
      game: verifyGameFor(record),
      serverSeed: seed?.serverSeed ?? '',
      clientSeed: record.clientSeed,
      nonce: String(record.nonce),
      flips: String(record.params.flips ?? form.flips),
    });
  };

  const runVerify = async () => {
    const nonce = Number(form.nonce);
    if (!form.serverSeed || !form.clientSeed || !Number.isSafeInteger(nonce) || nonce < 0) {
      setError('Enter a server seed, client seed and a whole-number nonce.');
      return;
    }
    try {
      const seeds = { serverSeed: form.serverSeed.trim(), clientSeed: form.clientSeed.trim(), nonce };
      const hash = await sha256Hex(seeds.serverSeed);
      let summary: string;
      if (form.game === 'dice') {
        summary = `Roll ${formatDiceValue(await verifyDice(seeds))}`;
      } else {
        const mode = form.game.replace('coinflip-', '') as 'classic' | 'streak' | 'target';
        const flips = Math.min(20, Math.max(1, Math.round(Number(form.flips)) || 1));
        summary = sidesText(await verifyCoinflip(seeds, mode, flips));
      }
      setResult({ hash, summary });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verification failed.');
    }
  };

  const rotating = roundActive || serverSeedHash === '';

  return (
    <Sheet open={open} title="Provably Fair" onClose={onClose}>
      <Row label="Active server seed (SHA-256)">
        <p className="numeric-display break-all rounded-xl bg-control px-3 py-2 text-[10px] text-text-secondary">
          {serverSeedHash || 'Hashing…'}
        </p>
      </Row>

      <Row label="Client seed">
        <div className="flex gap-2">
          <input
            className={field}
            value={clientDraft}
            maxLength={64}
            onChange={(e) => setClientDraft(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
            aria-label="Client seed"
            disabled={roundActive}
          />
          <button
            type="button"
            disabled={roundActive || clientDraft === sandbox.clientSeed}
            onClick={() => {
              const saved = store.setClientSeed(clientDraft);
              if (saved) setClientDraft(saved);
            }}
            className="min-h-11 rounded-xl bg-control px-4 text-xs font-semibold text-text-primary disabled:opacity-50"
          >
            Save
          </button>
        </div>
      </Row>

      <div className="mb-3 flex items-end gap-3">
        <Row label="Nonce">
          <p className="numeric-display text-sm font-medium">{sandbox.nonce}</p>
        </Row>
        <button
          type="button"
          disabled={rotating}
          onClick={() => void store.rotateServerSeed()}
          className="mb-3 ml-auto min-h-11 rounded-xl bg-accent-secondary px-4 text-xs font-semibold text-text-primary disabled:opacity-50"
        >
          Rotate server seed
        </button>
      </div>
      {roundActive && <p className="-mt-2 mb-3 text-[10px] text-text-muted">Finish the current round to change seeds.</p>}

      {revealed.length > 0 && (
        <Row label="Revealed seeds">
          <ul className="space-y-2">
            {revealed.map((r) => (
              <li key={r.serverSeedHash} className="rounded-xl bg-control p-3">
                <p className="numeric-display break-all text-[10px] text-text-primary">{r.serverSeed}</p>
                <p className="numeric-display mt-1 break-all text-[10px] text-text-muted">hash {r.serverSeedHash}</p>
                <div className="mt-1 flex items-center justify-between text-[10px] text-text-secondary">
                  <span>
                    client {r.clientSeed} · {r.rounds} rounds
                  </span>
                  <button
                    type="button"
                    className="min-h-11 px-2 font-semibold text-accent-primary"
                    onClick={() => update({ serverSeed: r.serverSeed, clientSeed: r.clientSeed, nonce: '0' })}
                  >
                    Verify
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Row>
      )}

      <Row label="Recent rounds">
        {history.length === 0 ? (
          <p className="text-xs text-text-muted">No rounds yet this session.</p>
        ) : (
          <ul className="max-h-40 divide-y divide-border-subtle overflow-y-auto rounded-xl bg-control">
            {history.slice(0, 25).map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => prefill(r)}
                  className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-[10px]"
                >
                  <span className="w-14 text-text-muted">#{r.nonce}</span>
                  <span className="w-16 text-text-secondary">{r.gameId === 'dice' ? 'Dice' : `Flip · ${String(r.params.mode)}`}</span>
                  <span className="numeric-display min-w-0 flex-1 truncate">{describeOutcome(r)}</span>
                  <span className={`numeric-display ${r.win ? 'text-accent-primary' : 'text-text-muted'}`}>
                    {r.win ? `+${formatCoins(r.payout)}` : '0.00'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Row>

      <div className="mt-4 rounded-2xl border border-border-subtle p-3">
        <h3 className="mb-3 text-sm font-semibold">Verify a round</h3>
        <Row label="Game">
          <select
            className={field}
            value={form.game}
            onChange={(e) => update({ game: e.target.value as VerifyGame })}
            aria-label="Game to verify"
          >
            {GAME_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Server seed (revealed)">
          <input className={field} value={form.serverSeed} onChange={(e) => update({ serverSeed: e.target.value })} aria-label="Server seed" />
        </Row>
        <div className="flex gap-2">
          <div className="flex-1">
            <Row label="Client seed">
              <input className={field} value={form.clientSeed} onChange={(e) => update({ clientSeed: e.target.value })} aria-label="Verify client seed" />
            </Row>
          </div>
          <div className="w-20">
            <Row label="Nonce">
              <input className={field} inputMode="numeric" value={form.nonce} onChange={(e) => update({ nonce: e.target.value.replace(/\D/g, '') })} aria-label="Nonce" />
            </Row>
          </div>
          {form.game === 'coinflip-target' && (
            <div className="w-16">
              <Row label="Flips">
                <input className={field} inputMode="numeric" value={form.flips} onChange={(e) => update({ flips: e.target.value.replace(/\D/g, '') })} aria-label="Flips" />
              </Row>
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void runVerify()}
          className="min-h-11 w-full rounded-xl bg-accent-primary text-xs font-semibold text-canvas"
        >
          Calculate
        </button>
        {error && <p className="mt-2 text-xs text-danger">{error}</p>}
        {result && (
          <div className="mt-3 space-y-1 text-[10px]">
            <p className="numeric-display break-all text-text-muted">SHA-256 {result.hash}</p>
            <p className="numeric-display text-sm font-medium text-text-primary">{result.summary}</p>
            {form.game === 'coinflip-streak' && <p className="text-text-muted">All 20 pre-drawn flips. Step k used flip k.</p>}
          </div>
        )}
      </div>
    </Sheet>
  );
}
