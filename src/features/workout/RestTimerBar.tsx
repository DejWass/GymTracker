import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { remainingSeconds } from './draft';
import type { RestTimer } from './types';

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

/**
 * Counts down from an absolute end time, so a reload or a backgrounded tab cannot drift it.
 * No alarm is promised: the phone may suspend the page while it is in the background.
 */
export function RestTimerBar({ timer, onExtend, onClear }: { timer: RestTimer; onExtend: () => void; onClear: () => void }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = () => setNow(Date.now());
    const interval = window.setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const left = remainingSeconds(timer, now);
  const done = left === 0;

  return (
    <div
      role="timer"
      aria-label={done ? 'Pauza skončila' : 'Pauza'}
      className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-xl py-1 pr-1 pl-3 ${done ? 'bg-emerald-500/20' : 'bg-zinc-800'}`}
    >
      <p className="flex-1 leading-none">
        <span className={`block text-[11px] ${done ? 'text-emerald-200' : 'text-zinc-400'}`}>{done ? 'Pauza skončila' : 'Pauza'}</span>
        <span className="text-2xl font-bold text-zinc-50 tabular-nums" data-testid="rest-left">
          {clock(left)}
        </span>
      </p>
      <button type="button" onClick={onExtend} className="min-h-11 rounded-lg border border-zinc-600 px-2.5 text-sm font-semibold active:bg-zinc-700">
        +30 s
      </button>
      <button
        type="button"
        onClick={onClear}
        aria-label={done ? 'Zavřít pauzu' : 'Přeskočit pauzu'}
        className="flex size-11 items-center justify-center rounded-lg border border-zinc-600 active:bg-zinc-700"
      >
        <X aria-hidden className="size-5" />
      </button>
    </div>
  );
}
