import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { INBOX } from '../demo/data.js';
import { STORAGE_KEY, createDemoDesk, resetDemo } from '../demo/desk.js';
import type { Desk } from '../engine/desk.js';

let desk: Desk | null = null;
let reading: Promise<void> | null = null;

export interface DeskHandle { desk: Desk; busy: boolean; progress: number; /** Run an action, then redraw. Returns the refusal message, if any. */ act: (f: () => unknown) => Promise<string | null>; reset: () => void }
export const DeskContext = createContext<DeskHandle>(null as never);
export const useDesk = () => useContext(DeskContext);

export function useDeskHandle(): DeskHandle {
  desk ??= createDemoDesk();
  const [, redraw] = useState(0);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(!desk.processedAt);

  const read = useCallback(() => {
    setBusy(true); setProgress(0);
    reading ??= desk!.readInbox(() => setProgress((n) => Math.min(n + 1, INBOX.length))).finally(() => { reading = null; });
    reading.then(() => setBusy(false));
  }, []);

  useEffect(() => { if (!desk!.processedAt) read(); }, [read]);
  // Another tab changed the demo: load its state, so two tabs never overwrite each other.
  useEffect(() => {
    const f = (e: StorageEvent) => { if (e.key === STORAGE_KEY && e.newValue) { desk = createDemoDesk(); redraw((n) => n + 1); } };
    addEventListener('storage', f); return () => removeEventListener('storage', f);
  }, []);

  const act = useCallback(async (f: () => unknown) => {
    try { await f(); return null; } catch (e) { return e instanceof Error ? e.message : String(e); } finally { redraw((n) => n + 1); }
  }, []);
  const reset = useCallback(() => { resetDemo(); desk = createDemoDesk(); read(); }, [read]);
  return { desk, busy, progress, act, reset };
}
