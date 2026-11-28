import { useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import type { StreakState } from './core/coinflip';
import { SandboxStoreContext } from './hooks/useSandboxStore';
import { recoverActiveRound } from './store/recoverRound';
import { createSandboxStore } from './store/sandboxStore';
import { createStorage } from './store/storage';

export default function App() {
  const [store] = useState(() => createSandboxStore(createStorage()));
  const [resumeStreak, setResumeStreak] = useState<StreakState | null>(null);

  // Finish or resume a round interrupted by a reload (src/store/recoverRound.ts).
  useEffect(() => {
    let cancelled = false;
    void store
      .ready()
      .then(() => recoverActiveRound(store))
      .then((streak) => {
        if (!cancelled && streak) setResumeStreak(streak);
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  return (
    <SandboxStoreContext.Provider value={store}>
      <AppShell resumeStreak={resumeStreak} />
    </SandboxStoreContext.Provider>
  );
}
