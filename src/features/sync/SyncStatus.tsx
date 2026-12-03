import { isFreeLabel } from '../workout/labels';
import { useState } from 'react';
import type { OutboxEntry, SaveFailure } from './types';
import { discardEntry, retryEntry, syncEngine, useOutbox } from './sync';

const failureText: Record<SaveFailure, string> = {
  conflict: 'Na serveru už je jiná verze tohoto tréninku.',
  deleted: 'Tento trénink byl mezitím smazán na jiném zařízení.',
  unknown: 'Server uložení opakovaně odmítl.',
  offline: 'Bez připojení.',
};

const small = 'min-h-11 rounded-lg border border-zinc-600 px-3 text-sm font-semibold';

function exportEntry(entry: OutboxEntry) {
  if (entry.op.kind !== 'save') return;
  const blob = new Blob([JSON.stringify(entry.op.payload, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `trenink-${entry.dayLabel}-${entry.startedAt.slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Says plainly what has not reached the server yet. Renders nothing when everything is synced. */
export function SyncStatus({ userId }: { userId: string }) {
  const entries = useOutbox(userId);
  const [confirming, setConfirming] = useState<string | null>(null);
  const pending = entries.filter((e) => e.status === 'pending');
  const failed = entries.filter((e) => e.status === 'failed');

  if (entries.length === 0) return null;

  return (
    <section aria-label="Synchronizace" className="mb-3 space-y-2">
      {pending.length > 0 && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2">
          <p className="flex-1 text-sm text-amber-100">
            Čeká na odeslání: {pending.length}. Změny jsou uložené v telefonu a odešlou se samy, až bude připojení.
          </p>
          <button type="button" className={small} onClick={() => void syncEngine.flush(userId, { force: true })}>
            Odeslat teď
          </button>
        </div>
      )}

      {failed.map((entry) => (
        <div key={entry.sessionId} role="alert" className="space-y-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2">
          <p className="text-sm text-red-100">
            {isFreeLabel(entry.dayLabel)
              ? entry.op.kind === 'delete' ? 'Smazání volného tréninku' : 'Volný trénink'
              : `${entry.op.kind === 'delete' ? 'Smazání tréninku' : 'Trénink'} ${entry.dayLabel}`}{' '}
            se nepodařilo{' '}
            {entry.op.kind === 'delete' ? 'provést na serveru' : 'uložit na server'}. {failureText[entry.failure ?? 'unknown']}
            {entry.op.kind === 'save' && ' Data zůstávají v telefonu.'}
          </p>
          {confirming === entry.sessionId ? (
            <div className="flex gap-2">
              <button type="button" className={`${small} flex-1`} onClick={() => setConfirming(null)}>
                Zpět
              </button>
              <button type="button" className={`${small} flex-1 border-red-400 text-red-200`} onClick={() => void discardEntry(entry)}>
                Opravdu zahodit
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              {entry.failure === 'unknown' && (
                <button
                  type="button"
                  className={`${small} flex-1`}
                  onClick={() => void retryEntry(entry).then(() => syncEngine.flush(userId, { force: true }))}
                >
                  Zkusit znovu
                </button>
              )}
              {entry.op.kind === 'save' && (
                <button type="button" className={`${small} flex-1`} onClick={() => exportEntry(entry)}>
                  Exportovat
                </button>
              )}
              <button type="button" className={`${small} flex-1`} onClick={() => setConfirming(entry.sessionId)}>
                Zahodit
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
