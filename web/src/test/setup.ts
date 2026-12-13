import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
import { resetDb } from '@/mock/db';

// Node 26 exposes an unusable global localStorage (undefined without
// --localstorage-file). Vitest only copies jsdom globals that are missing from
// the global object, so the browser implementation never reaches the tests.
// Supply a minimal in-memory Storage when that happens.
if (typeof localStorage === 'undefined') {
  const store = new Map<string, string>();
  const storage = {
    get length() { return store.size; },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => [...store.keys()][index] ?? null,
    removeItem: (key: string) => { store.delete(key); },
    setItem: (key: string, value: string) => { store.set(key, String(value)); },
  } as Storage;
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
}

afterEach(() => {
  if (typeof localStorage === 'undefined') return;   // node-environment tests
  cleanup(); localStorage.clear(); resetDb();
});
