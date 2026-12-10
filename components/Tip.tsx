'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type TipState = { content: ReactNode; x: number; y: number } | null;
type TipApi = { show: (content: ReactNode, x: number, y: number) => void; hide: () => void };

const Ctx = createContext<TipApi>({ show() {}, hide() {} });
export const useTip = () => useContext(Ctx);

export function TipProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<TipState>(null);
  const show = useCallback((content: ReactNode, x: number, y: number) => setT({ content, x, y }), []);
  const hide = useCallback(() => setT(null), []);
  const api = useMemo(() => ({ show, hide }), [show, hide]);

  let left = 0;
  let top = 0;
  if (t) {
    left = t.x + 14;
    top = t.y + 14;
    if (left + 240 > window.innerWidth - 8) left = t.x - 240 - 14;
    if (top + 80 > window.innerHeight - 8) top = t.y - 80 - 14;
    left = Math.max(8, left);
    top = Math.max(8, top);
  }

  return (
    <Ctx.Provider value={api}>
      {children}
      {t && (
        <div className="tip" role="tooltip" style={{ left, top }}>
          {t.content}
        </div>
      )}
    </Ctx.Provider>
  );
}
