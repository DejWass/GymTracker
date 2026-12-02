import { Ban, ChevronRight, Dumbbell, Play } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { conventionLabel, muscleLabel, restLabel, targetLabel, workingSets } from '../plans/format';
import { planRepository } from '../plans/repository';
import type { PlanDay } from '../plans/types';
import { draftStore } from '../workout/draft-store';
import { completedSetCount, remainingSetCount } from '../workout/draft';
import { SyncStatus } from '../sync/SyncStatus';
import { getHistory } from '../history/repository';
import { lastSetsByExercise } from '../progress/stats';
import { formatPreviousSets } from '../workout/format';
import { nextDayLabel } from '../workout/next-day';
import { sessionRepository } from '../workout/session-repository';
import { startWorkout } from '../workout/start-workout';
import { StartOptions } from '../workout/StartOptions';
import type { StartAdjustment } from '../workout/draft';
import type { CatalogExercise } from '../workout/types';

const dateFormat = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long', day: 'numeric', month: 'numeric' });

export function DashboardPage() {
  const userId = useUserId();
  const [chosenLabel, setChosenLabel] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const navigate = useNavigate();
  const draft = useAsync(userId, () => draftStore.get(userId));

  const [optionsOpen, setOptionsOpen] = useState(false);
  const [adjustments, setAdjustments] = useState<Map<string, StartAdjustment>>(new Map());
  const [catalog, setCatalog] = useState<CatalogExercise[] | null>(null);

  function toggleOptions() {
    setOptionsOpen((open) => !open);
    setAdjustments(new Map());
    if (!catalog) sessionRepository.getCatalog().then(setCatalog, (error: unknown) => console.warn(error));
  }

  function showDay(label: string) {
    setChosenLabel(label);
    // Adjustments belong to one day's exercises.
    setOptionsOpen(false);
    setAdjustments(new Map());
  }

  async function start(day: PlanDay) {
    setStarting(true);
    setStartError(null);
    try {
      await startWorkout({ userId, day, adjustments, repository: sessionRepository, store: draftStore });
      navigate('/trenink');
    } catch (error) {
      console.error(error);
      setStartError('Trénink se nepodařilo založit v telefonu. Zkus to znovu.');
      setStarting(false);
    }
  }

  const data = useAsync(userId, async () => {
    const [plan, last, history] = await Promise.all([
      planRepository.getPlan(userId),
      planRepository.getLastCompletedSession(userId),
      // Only decorates the list with last time's numbers; the dashboard works without it.
      getHistory(userId).catch(() => ({ sessions: [], offline: true })),
    ]);
    return { plan, last, lastSets: lastSetsByExercise(history.sessions) };
  });

  return (
    <Screen nav>
      <header className="flex items-center gap-2 pb-3">
        <Dumbbell aria-hidden className="size-6 text-emerald-400" />
        <h1 className="text-xl font-bold">Full Body Club</h1>
      </header>

      <SyncStatus userId={userId} />

      {data.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Načítám plán…
        </p>
      )}

      {data.status === 'error' && (
        <div className="space-y-3 pt-4">
          <ErrorNote>Plán se nepodařilo načíst. Zkontroluj připojení.</ErrorNote>
          <Button variant="ghost" onClick={data.reload}>
            Zkusit znovu
          </Button>
        </div>
      )}

      {data.status === 'ready' && !data.data.plan && (
        <p className="pt-8 text-center text-zinc-400">Zatím nemáš žádný plán.</p>
      )}

      {data.status === 'ready' &&
        data.data.plan &&
        (() => {
          const { plan, last, lastSets } = data.data;
          const next = nextDayLabel(plan.days.map((d) => d.label), last?.dayLabel ?? null);
          const shown = plan.days.find((d) => d.label === (chosenLabel ?? next)) ?? plan.days[0];

          return (
            <>
              <section aria-labelledby="next-heading" className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
                <p id="next-heading" className="text-sm text-zinc-400">
                  Další trénink
                </p>
                <p className="text-3xl font-bold" data-testid="next-day">
                  Trénink {next}
                </p>
                <p className="mt-1 text-sm text-zinc-400">
                  {last?.completedAt
                    ? `Naposledy: trénink ${last.dayLabel}, ${dateFormat.format(new Date(last.completedAt))}`
                    : 'Zatím žádný dokončený trénink.'}
                </p>
              </section>

              <nav aria-label="Dny plánu" className="mt-4 grid grid-cols-3 gap-2">
                {plan.days.map((day) => (
                  <button
                    key={day.id}
                    type="button"
                    aria-pressed={day.id === shown?.id}
                    onClick={() => showDay(day.label)}
                    className="min-h-12 rounded-xl border border-zinc-700 text-base font-semibold aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/15 aria-pressed:text-emerald-300"
                  >
                    {day.label}
                    <span className="ml-1 text-xs font-normal text-zinc-400">{workingSets(day)} sérií</span>
                  </button>
                ))}
              </nav>

              <div className="mt-3 space-y-2">
                <ErrorNote>{startError}</ErrorNote>
                {draft.status === 'ready' && draft.data ? (
                  <Button onClick={() => navigate('/trenink')} className="flex items-center justify-center gap-2">
                    <ChevronRight aria-hidden className="size-5" />
                    Pokračovat v tréninku {draft.data.dayLabel} ({completedSetCount(draft.data)} z{' '}
                    {completedSetCount(draft.data) + remainingSetCount(draft.data)} sérií)
                  </Button>
                ) : (
                  shown && (
                    <>
                      <Button variant="ghost" aria-expanded={optionsOpen} onClick={toggleOptions} className="flex items-center justify-center gap-2">
                        <Ban aria-hidden className="size-4" />
                        {optionsOpen ? 'Nic nevynechávat' : 'Dnes něco vynechat (bolest, únava)'}
                      </Button>
                      {optionsOpen && (
                        <StartOptions key={shown.id} day={shown} catalog={catalog} onChange={setAdjustments} />
                      )}
                      <Button
                        disabled={starting || draft.status !== 'ready'}
                        onClick={() => void start(shown)}
                        className="flex items-center justify-center gap-2"
                      >
                        <Play aria-hidden className="size-5" />
                        {starting ? 'Připravuji…' : `Začít trénink ${shown.label}`}
                      </Button>
                    </>
                  )
                )}
              </div>

              {shown && <DayExercises day={shown} lastSets={lastSets} />}
            </>
          );
        })()}
    </Screen>
  );
}

function DayExercises({ day, lastSets }: { day: PlanDay; lastSets: ReturnType<typeof lastSetsByExercise> }) {
  return (
    <section aria-label={`Cviky, trénink ${day.label}`} className="mt-3">
      <ol className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900">
        {day.exercises.map((exercise, index) => {
          const pairedWithNext =
            exercise.supersetKey !== null && day.exercises[index + 1]?.supersetKey === exercise.supersetKey;
          const last = lastSets.get(`${exercise.exerciseId}|${exercise.weightConvention}`);
          return (
            <li key={exercise.id} className="px-4 py-2.5">
              <div className="flex items-baseline justify-between gap-3">
                <p className="font-medium">{exercise.name}</p>
                <p className="shrink-0 text-sm text-zinc-300 tabular-nums">{targetLabel(exercise)}</p>
              </div>
              <p className="text-xs text-zinc-400">
                {muscleLabel(exercise.primaryMuscle)} · {conventionLabel(exercise.weightConvention)} ·{' '}
                {pairedWithNext ? 'superset s dalším cvikem' : restLabel(exercise.restSeconds)}
              </p>
              {last && (
                <p className="text-xs text-emerald-300/90 tabular-nums" data-testid="last-time">
                  Minule {formatPreviousSets(last)}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
