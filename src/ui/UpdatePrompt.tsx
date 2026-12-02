import { liveQuery } from 'dexie';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { localDb } from '../lib/local-db';

/**
 * Offers a new version of the app. Updating reloads the page, so the offer is hidden while a
 * workout is in progress (on the workout screen or with an unfinished draft on the phone).
 */
export function UpdatePrompt({ userId }: { userId: string | null }) {
  const { needRefresh, updateServiceWorker } = useRegisterSW();
  const { pathname } = useLocation();
  const [hasDraft, setHasDraft] = useState(false);

  useEffect(() => {
    if (!userId) return;
    const subscription = liveQuery(() => localDb.drafts.get(userId)).subscribe({
      next: (draft) => setHasDraft(draft !== undefined),
      error: (error: unknown) => console.error(error),
    });
    return () => subscription.unsubscribe();
  }, [userId]);

  if (!needRefresh[0] || pathname === '/trenink' || (userId !== null && hasDraft)) return null;

  return (
    <div role="status" className="fixed inset-x-0 top-0 z-10 bg-emerald-600 text-zinc-950">
      <div className="mx-auto flex w-full max-w-md items-center gap-3 px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2">
        <p className="flex-1 text-sm font-medium">Je k dispozici nová verze aplikace.</p>
        <button
          type="button"
          onClick={() => void updateServiceWorker(true)}
          className="min-h-11 rounded-lg bg-zinc-950 px-3 text-sm font-semibold text-zinc-50"
        >
          Aktualizovat
        </button>
      </div>
    </div>
  );
}
