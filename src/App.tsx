import { useState } from 'react';
import { AppShell } from './components/layout/AppShell';
import { SandboxStoreContext } from './hooks/useSandboxStore';
import { createSandboxStore } from './store/sandboxStore';
import { createStorage } from './store/storage';

export default function App() {
  const [store] = useState(() => createSandboxStore(createStorage()));
  return (
    <SandboxStoreContext.Provider value={store}>
      <AppShell />
    </SandboxStoreContext.Provider>
  );
}
