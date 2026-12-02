import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';

/**
 * Page shell: centred column, safe-area aware, never wider than a phone. `nav` adds the tab bar.
 * Content starts well below the status bar, never flush against it: an installed app on iOS softens
 * whatever sits near that edge. The gap grows with the inset, so screens without one lose no space.
 */
export function Screen({ children, nav = false }: { children: ReactNode; nav?: boolean }) {
  return (
    <>
      <main
        className={`mx-auto min-h-dvh w-full max-w-md px-4 pt-[max(1rem,calc(env(safe-area-inset-top)*1.6))] ${
          nav ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'
        }`}
      >
        {children}
      </main>
      {nav && <BottomNav />}
    </>
  );
}
