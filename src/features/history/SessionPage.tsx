import { workoutTitle } from '../workout/labels';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { formatNumber, parseDecimal, parseInteger } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { ChevronLeft } from 'lucide-react';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Button, ErrorNote } from '../../ui/controls';
import { NumberInput } from '../../ui/NumberInput';
import { RirSelect } from '../../ui/RirSelect';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { deleteSession, saveSessionEdit } from './actions';
import { groupByExercise } from './model';
import { getHistory } from './repository';
import type { HistorySession, HistorySet } from './types';

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export function SessionPage() {
  const userId = useUserId();
  const { sessionId = '' } = useParams();
  const history = useAsync(`${userId}:${sessionId}`, () => getHistory(userId));

  if (history.status === 'loading') {
    return (
      <Screen>
        <p role="status" className="pt-16 text-center text-zinc-400">
          Načítám trénink…
        </p>
      </Screen>
    );
  }
  const session = history.status === 'ready' ? history.data.sessions.find((s) => s.id === sessionId) : undefined;
  if (history.status === 'error' || !session) {
    return (
      <Screen>
        <div className="space-y-3 pt-8">
          <ErrorNote>Tento trénink se nepodařilo najít.</ErrorNote>
          <Link to="/historie" className="block text-center font-semibold text-emerald-400 underline">
            Zpět na historii
          </Link>
        </div>
      </Screen>
    );
  }
  return <SessionEditor userId={userId} original={session} others={history.data.sessions.filter((s) => s.id !== sessionId)} />;
}

function SessionEditor({ userId, original, others }: { userId: string; original: HistorySession; others: HistorySession[] }) {
  const navigate = useNavigate();
  const [session, setSession] = useState(original);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirty = JSON.stringify(session) !== JSON.stringify(original);
  // A queued save has to land first: until then the phone does not know the server's revision.
  const locked = original.pending;

  const patch = (setId: string, change: Partial<HistorySet>) =>
    setSession((s) => ({ ...s, sets: s.sets.map((set) => (set.id === setId ? { ...set, ...change } : set)) }));

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      navigate('/historie', { replace: true });
    } catch (cause) {
      console.error(cause);
      setError('Změnu se nepodařilo uložit v telefonu. Zkus to znovu.');
      setBusy(false);
    }
  }

  return (
    <Screen>
      <header className="pb-3">
        <Link to="/historie" className="-ml-2 flex min-h-11 w-fit items-center gap-0.5 pr-2 text-sm text-zinc-300">
          <ChevronLeft aria-hidden className="size-5" />
          Historie
        </Link>
        <h1 className="text-2xl font-bold">{workoutTitle(session.dayLabel)}</h1>
        <p className="text-sm text-zinc-400 first-letter:uppercase">{dateFormat.format(new Date(session.completedAt))}</p>
      </header>

      {locked && (
        <p role="status" className="mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
          Tento trénink čeká na odeslání. Upravit půjde, až bude na serveru.
        </p>
      )}

      <div className="space-y-2">
        {groupByExercise(session).map((sets) => {
          const first = sets[0]!;
          const skipped = first.target.skipped === true;
          let workingNumber = 0;
          return (
            <section key={first.exercisePosition} aria-label={first.exerciseName} className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
              <h2 className="font-semibold">{first.exerciseName}</h2>
              {first.equipment && <p className="text-xs text-zinc-400">{first.equipment}</p>}
              {skipped ? (
                <p className="text-sm text-zinc-400">Přeskočeno.</p>
              ) : (
                <div className="mt-2 grid grid-cols-[1.25rem_1fr_1fr_3.25rem_3rem] items-center gap-x-1.5 gap-y-1.5">
                  <span />
                  <span className="text-center text-xs text-zinc-400">{first.weightConvention === 'assisted_load' || sets.some((s) => (s.weightKg ?? 0) < 0) ? 'kg dopomoc' : 'kg'}</span>
                  <span className="text-center text-xs text-zinc-400">{first.trackingType === 'duration' ? 'sekundy' : 'opak.'}</span>
                  <span className="text-center text-xs text-zinc-400">{first.trackingType === 'duration' ? '' : 'RIR'}</span>
                  <span />
                  {sets.map((set) => {
                    const drop = set.dropSet === true;
                    const name = set.warmup ? 'zahřívací série' : drop ? `shazovačka k sérii ${workingNumber}` : `série ${++workingNumber}`;
                    const sign = (original.sets.find((s) => s.id === set.id)?.weightKg ?? 0) < 0 ? -1 : 1;
                    return (
                      <div key={set.id} className="contents">
                        <span className="text-center text-sm text-zinc-400 tabular-nums">{set.warmup ? 'Z' : drop ? '↓' : workingNumber}</span>
                        <NumberInput
                          label={`Váha, ${name}`}
                          decimal
                          disabled={locked}
                          value={set.weightKg === null ? null : Math.abs(set.weightKg)}
                          parse={parseDecimal}
                          onCommit={(value) => patch(set.id, { weightKg: value === null ? null : sign * value })}
                        />
                        {set.trackingType === 'duration' ? (
                          <>
                            <NumberInput
                              label={`Čas, ${name}`}
                              disabled={locked}
                              value={set.durationSeconds}
                              parse={(text) => {
                                const seconds = parseInteger(text, 999);
                                return seconds !== null && seconds > 0 ? seconds : null;
                              }}
                              onCommit={(durationSeconds) => patch(set.id, { durationSeconds })}
                            />
                            <span />
                          </>
                        ) : (
                          <>
                            <NumberInput
                              label={`Opakování, ${name}`}
                              disabled={locked}
                              value={set.reps}
                              parse={(text) => parseInteger(text, 500)}
                              onCommit={(reps) => patch(set.id, { reps })}
                            />
                            <RirSelect
                              label={`RIR, ${name}`}
                              disabled={locked}
                              rir={set.rir}
                              unknown={set.rirUnknown}
                              onCommit={(value) => patch(set.id, value)}
                            />
                          </>
                        )}
                        <button
                          type="button"
                          aria-label={`Odcvičeno, ${name}`}
                          aria-pressed={set.completed}
                          disabled={locked || (!set.completed && (set.trackingType === 'duration' ? set.durationSeconds === null : set.reps === null))}
                          onClick={() => patch(set.id, { completed: !set.completed })}
                          className="min-h-12 rounded-xl border border-zinc-600 text-xl font-bold text-zinc-400 disabled:opacity-40 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500 aria-pressed:text-zinc-950"
                        >
                          ✓
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <div className="mt-4 space-y-2">
        {session.bodyweightKg !== null && (
          <p className="text-sm text-zinc-400">Tělesná váha: {formatNumber(session.bodyweightKg)} kg</p>
        )}
        <ErrorNote>{error}</ErrorNote>
        <Button disabled={busy || locked || !dirty} onClick={() => void run(() => saveSessionEdit(userId, session))}>
          Uložit změny
        </Button>
        <button type="button" onClick={() => setConfirmDelete(true)} className="min-h-12 w-full text-sm text-red-300 underline">
          Smazat trénink
        </button>
        {confirmDelete && (
          <ConfirmDialog label="Smazat trénink" onCancel={() => setConfirmDelete(false)}>
            <p>Smazat celý trénink? Nejde to vrátit.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                Zpět
              </Button>
              <Button
                disabled={busy}
                onClick={() => void run(() => deleteSession(userId, original, others))}
                className="bg-red-500 text-white active:bg-red-400"
              >
                Smazat
              </Button>
            </div>
          </ConfirmDialog>
        )}
      </div>
    </Screen>
  );
}
