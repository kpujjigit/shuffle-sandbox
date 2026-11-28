import { useEffect, useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { SandboxStoreContext } from './hooks/useSandboxStore';
import { recoverActiveRound, type ResumedRound } from './store/recoverRound';
import { createSandboxStore } from './store/sandboxStore';
import { createStorage } from './store/storage';

export default function App() {
  const [store] = useState(() => createSandboxStore(createStorage()));
  const [resumed, setResumed] = useState<ResumedRound | null>(null);

  // Finish or resume a round interrupted by a reload (src/store/recoverRound.ts).
  useEffect(() => {
    let cancelled = false;
    void store
      .ready()
      .then(() => recoverActiveRound(store))
      .then((round) => {
        if (!cancelled && round) setResumed(round);
      });
    return () => {
      cancelled = true;
    };
  }, [store]);

  return (
    <SandboxStoreContext.Provider value={store}>
      <AppShell resumed={resumed} />
    </SandboxStoreContext.Provider>
  );
}
