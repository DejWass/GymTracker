import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';

/**
 * Page shell: centred column, safe-area aware, never wider than a phone. `nav` adds the tab bar.
 * Where content starts is `--screen-top` from index.css: just below the safe area, and lower in an
 * app installed on iOS, which softens whatever sits near the status bar.
 */
export function Screen({ children, nav = false }: { children: ReactNode; nav?: boolean }) {
  return (
    <>
      <main
        className={`mx-auto min-h-dvh w-full max-w-md px-4 pt-[var(--screen-top)] ${
          nav ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'
        }`}
      >
        {children}
      </main>
      {nav && <BottomNav />}
    </>
  );
}
