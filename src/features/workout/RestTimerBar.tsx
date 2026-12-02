import { Timer } from 'lucide-react';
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
      aria-label="Pauza"
      className={`flex items-center gap-3 rounded-xl px-3 py-1.5 ${done ? 'bg-emerald-500/20' : 'bg-zinc-800'}`}
    >
      <Timer aria-hidden className={`size-6 shrink-0 ${done ? 'text-emerald-300' : 'text-zinc-400'}`} />
      <p className="flex-1 leading-tight">
        <span className="block text-xs text-zinc-400">{done ? 'Pauza skončila' : 'Pauza'}</span>
        <span className="text-2xl font-bold text-zinc-50 tabular-nums" data-testid="rest-left">
          {clock(left)}
        </span>
      </p>
      <button type="button" onClick={onExtend} className="min-h-12 rounded-lg border border-zinc-600 px-3 text-sm font-semibold">
        +30 s
      </button>
      <button type="button" onClick={onClear} className="min-h-12 rounded-lg border border-zinc-600 px-3 text-sm font-semibold">
        {done ? 'Zavřít' : 'Přeskočit'}
      </button>
    </div>
  );
}
