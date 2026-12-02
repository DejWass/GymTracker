import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';

/**
 * Page shell: centred column, safe-area aware, never wider than a phone. `nav` adds the tab bar.
 * Content starts a full step below the status bar, never flush against it: an installed app on iOS
 * softens whatever sits right at that edge.
 */
export function Screen({ children, nav = false }: { children: ReactNode; nav?: boolean }) {
  return (
    <>
      <main
        className={`mx-auto min-h-dvh w-full max-w-md px-4 pt-[calc(env(safe-area-inset-top)+1rem)] ${
          nav ? 'pb-[calc(5rem+env(safe-area-inset-bottom))]' : 'pb-[max(1.5rem,env(safe-area-inset-bottom))]'
        }`}
      >
        {children}
      </main>
      {nav && <BottomNav />}
    </>
  );
}
