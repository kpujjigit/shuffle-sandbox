import { createContext, useContext, useSyncExternalStore } from 'react';
import type { SandboxStore, StoreSnapshot } from '../store/sandboxStore';

export const SandboxStoreContext = createContext<SandboxStore | null>(null);

export function useStore(): SandboxStore {
  const store = useContext(SandboxStoreContext);
  if (!store) throw new Error('SandboxStoreContext is missing');
  return store;
}

/** Subscribes to the whole snapshot. The store replaces it immutably on every change. */
export function useSandbox(): StoreSnapshot {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
