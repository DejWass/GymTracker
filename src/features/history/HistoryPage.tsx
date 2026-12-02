import { useState } from 'react';
import { Link } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { fetchExport, getHistory, HISTORY_LIMIT } from './repository';

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' });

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
      link.download = `full-body-club-${new Date().toISOString().slice(0, 10)}.json`;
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
      <h1 className="pb-3 text-xl font-bold">Historie</h1>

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
            <ul aria-label="Tréninky" className="divide-y divide-zinc-800 rounded-2xl bg-zinc-900">
              {history.data.sessions.map((session) => {
                const working = session.sets.filter((s) => !s.warmup && s.dropSet !== true);
                return (
                  <li key={session.id}>
                    <Link to={`/historie/${session.id}`} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2">
                      <span>
                        <span className="font-semibold">Trénink {session.dayLabel}</span>
                        <span className="block text-xs text-zinc-400">{dateFormat.format(new Date(session.completedAt))}</span>
                      </span>
                      <span className="text-right text-sm text-zinc-300 tabular-nums">
                        {working.filter((s) => s.completed).length} z {working.length} sérií
                        {session.pending && <span className="block text-xs text-amber-300">čeká na odeslání</span>}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {history.data.sessions.length >= HISTORY_LIMIT && (
            <p className="mt-2 text-xs text-zinc-500">Zobrazuji posledních {HISTORY_LIMIT} tréninků. Export obsahuje všechny.</p>
          )}

          <div className="mt-6 space-y-2">
            <ErrorNote>{exportError}</ErrorNote>
            <Button variant="ghost" disabled={exporting} onClick={() => void exportAll()}>
              {exporting ? 'Připravuji export…' : 'Exportovat moje data (JSON)'}
            </Button>
          </div>
        </>
      )}
    </Screen>
  );
}
