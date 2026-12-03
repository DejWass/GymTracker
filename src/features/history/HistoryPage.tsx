import { dayBadge, workoutTitle } from '../workout/labels';
import { ChevronRight, Download } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { fetchExport, getHistory, HISTORY_LIMIT } from './repository';

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });

const exerciseWord = (n: number) => (n === 1 ? 'cvik' : n >= 2 && n <= 4 ? 'cviky' : 'cviků');

/** Minutes between start and finish, when that looks like a real workout and not an import or a late save. */
function durationMinutes(startedAt: string, completedAt: string): number | null {
  const minutes = Math.round((new Date(completedAt).getTime() - new Date(startedAt).getTime()) / 60_000);
  return minutes >= 5 && minutes <= 300 ? minutes : null;
}

export function OfflineNote() {
  return (
    <p role="status" className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
      Bez připojení: zobrazuji data uložená v telefonu.
    </p>
  );
}

export function HistoryPage() {
  const userId = useUserId();
  const history = useAsync(userId, () => getHistory(userId));
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  async function exportAll() {
    setExporting(true);
    setExportError(null);
    try {
      const data = await fetchExport(userId);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      link.download = `gymtracker-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (error) {
      console.error(error);
      setExportError('Export se nepovedl. Potřebuje připojení k internetu.');
    }
    setExporting(false);
  }

  return (
    <Screen nav>
      <h1 className="pb-3 text-2xl font-bold">Historie</h1>

      {history.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Načítám historii…
        </p>
      )}
      {history.status === 'error' && <ErrorNote>Historii se nepodařilo načíst.</ErrorNote>}

      {history.status === 'ready' && (
        <>
          {history.data.offline && <OfflineNote />}
          {history.data.sessions.length === 0 ? (
            <p className="pt-8 text-center text-zinc-400">Zatím žádný dokončený trénink.</p>
          ) : (
            <ul aria-label="Tréninky" className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
              {history.data.sessions.map((session) => {
                const working = session.sets.filter((s) => !s.warmup && s.dropSet !== true);
                const done = working.filter((s) => s.completed);
                const exercises = new Set(done.map((s) => s.exercisePosition)).size;
                const minutes = durationMinutes(session.startedAt, session.completedAt);
                return (
                  <li key={session.id}>
                    <Link to={`/historie/${session.id}`} className="flex min-h-14 items-center gap-3 py-2 pr-2 pl-3 active:bg-zinc-800">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-lg font-bold" aria-hidden>
                        {dayBadge(session.dayLabel)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">
                          {workoutTitle(session.dayLabel)}
                          <span className="ml-2 text-sm font-normal text-zinc-400">{dateFormat.format(new Date(session.completedAt))}</span>
                        </span>
                        <span className="block truncate text-xs text-zinc-400 tabular-nums">
                          {done.length} z {working.length} sérií · {exercises} {exerciseWord(exercises)}
                          {minutes !== null && ` · ${minutes} min`}
                          {session.pending && <span className="text-amber-300"> · čeká na odeslání</span>}
                        </span>
                      </span>
                      <ChevronRight aria-hidden className="size-5 shrink-0 text-zinc-600" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {history.data.sessions.length >= HISTORY_LIMIT && (
            <p className="mt-2 text-xs text-zinc-400">Zobrazuji posledních {HISTORY_LIMIT} tréninků. Export obsahuje všechny.</p>
          )}

          <div className="mt-6 space-y-2">
            <ErrorNote>{exportError}</ErrorNote>
            <button
              type="button"
              disabled={exporting}
              onClick={() => void exportAll()}
              className="mx-auto flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-zinc-300 active:bg-zinc-800 disabled:text-zinc-600"
            >
              <Download aria-hidden className="size-4" />
              {exporting ? 'Připravuji export…' : 'Exportovat moje data (JSON)'}
            </button>
          </div>
        </>
      )}
    </Screen>
  );
}
