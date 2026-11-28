import { useCallback, useEffect, useState } from 'react';
import type { StreakState } from '../../core/coinflip';
import { clampBet } from '../../core/math';
import { useSandbox } from '../../hooks/useSandboxStore';
import { CoinflipGame } from '../games/CoinflipGame';
import { DiceGame } from '../games/DiceGame';
import { BankrollHeader } from './BankrollHeader';
import { GameNav, type GameTab } from './GameNav';
import { ProvablyFairDrawer } from './ProvablyFairDrawer';
import { SessionBar } from './SessionBar';
import { SettingsDrawer } from './SettingsDrawer';

const DEFAULT_AMOUNT = 10;

/** Main structural frame: top bar, game switcher, session strip, game stage + dock, drawers. */
export function AppShell({ resumeStreak = null }: { resumeStreak?: StreakState | null }) {
  const { sandbox, roundActive } = useSandbox();
  const [tab, setTab] = useState<GameTab>('coinflip');
  const [amount, setAmount] = useState(DEFAULT_AMOUNT);
  const [drawer, setDrawer] = useState<'fair' | 'settings' | null>(null);
  const close = useCallback(() => setDrawer(null), []);

  useEffect(() => {
    if (resumeStreak) setTab('coinflip');
  }, [resumeStreak]);

  // Keep the shown amount valid as the balance moves; 0 means the balance can't cover a round.
  const effectiveAmount = roundActive ? amount : clampBet(amount, sandbox.balance) || amount;
  const game = { amount: effectiveAmount, onAmountChange: setAmount };

  return (
    <div className="app-root bg-canvas">
      <BankrollHeader onOpenFairness={() => setDrawer('fair')} onOpenSettings={() => setDrawer('settings')} />
      <GameNav value={tab} onChange={setTab} locked={roundActive} />
      <SessionBar />
      {tab === 'dice' ? <DiceGame {...game} /> : <CoinflipGame {...game} resumeStreak={resumeStreak} />}
      <ProvablyFairDrawer open={drawer === 'fair'} onClose={close} />
      <SettingsDrawer open={drawer === 'settings'} onClose={close} />
    </div>
  );
}
