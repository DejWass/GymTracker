import { ChevronRight, Dumbbell, Layers, Pencil, Play, Shuffle, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { workingSets } from '../plans/format';
import { planRepository } from '../plans/repository';
import type { PlanDay } from '../plans/types';
import { draftStore } from '../workout/draft-store';
import { completedSetCount, remainingSetCount } from '../workout/draft';
import { SyncStatus } from '../sync/SyncStatus';
import { useOutbox } from '../sync/sync';
import { listEquipment } from '../equipment/repository';
import { getMemberSettings } from '../settings/member-settings';
import { getHistory } from '../history/repository';
import { lastSetsByExercise } from '../progress/stats';
import { formatPreviousSets } from '../workout/format';
import { isFreeLabel, workoutName } from '../workout/labels';
import { lastPlannedLabel, nextDayLabel } from '../workout/next-day';
import { sessionRepository } from '../workout/session-repository';
import { startFreeWorkout, startWorkout } from '../workout/start-workout';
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

  async function startFree() {
    setStarting(true);
    setStartError(null);
    try {
      await startFreeWorkout({ userId, store: draftStore });
      navigate('/trenink');
    } catch (error) {
      console.error(error);
      setStartError('Trénink se nepodařilo založit v telefonu. Zkus to znovu.');
      setStarting(false);
    }
  }

  const data = useAsync(userId, async () => {
    // Kept in the phone so a workout started without a connection can still fill in the machines.
    void listEquipment(userId).catch(() => undefined);
    // Same for the bodyweight kept with the account.
    void getMemberSettings(userId).catch(() => undefined);
    const [plans, last, history] = await Promise.all([
      planRepository.getPlans(userId),
      planRepository.getLastCompletedSession(userId),
      // Only decorates the list with last time's numbers; the dashboard works without it.
      getHistory(userId).catch(() => ({ sessions: [], offline: true })),
    ]);
    const plan = plans.plans.find((p) => p.id === plans.activeId) ?? null;
    return { plan, planCount: plans.plans.length, activatedAt: plans.activatedAt, last, sessions: history.sessions, lastSets: lastSetsByExercise(history.sessions) };
  });

  // A workout leaving the queue has just reached the server. What was loaded in between may have
  // missed it on both sides (not yet on the server, no longer in the queue), so load again.
  const queued = useOutbox(userId).length;
  const lastQueued = useRef(queued);
  const reload = data.reload;
  useEffect(() => {
    if (queued < lastQueued.current) reload();
    lastQueued.current = queued;
    // `reload` is a new function on every render; only the queue length matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queued]);

  return (
    <Screen nav>
      <header className="flex items-center gap-1.5 pb-2 text-zinc-400">
        <Dumbbell aria-hidden className="size-4 text-emerald-400" />
        <h1 className="text-sm font-semibold">GymTracker</h1>
        <p className="ml-auto text-sm first-letter:uppercase">{dateFormat.format(new Date())}</p>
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
          const { plan, planCount, activatedAt, last, sessions, lastSets } = data.data;
          const labels = plan.days.map((d) => d.label);
          // A workout outside the plan does not move the rotation, nor does one from before the switch to this plan.
          const next = nextDayLabel(labels, lastPlannedLabel(labels, [...sessions, last], activatedAt));
          const shown = plan.days.find((d) => d.label === (chosenLabel ?? next)) ?? plan.days[0];
          const resuming = draft.status === 'ready' && !!draft.data;

          return (
            <>
              <section aria-labelledby="next-heading" className="pb-3">
                <p id="next-heading" className="text-xs text-zinc-400">
                  Další v pořadí{planCount > 1 && ` · ${plan.name}`}
                </p>
                <p className="text-3xl leading-tight font-bold" data-testid="next-day">
                  {next === null ? 'Plán bez dnů' : `Trénink ${next}`}
                </p>
                <p className="text-sm text-zinc-400">
                  {last?.completedAt
                    ? `Naposledy: ${workoutName(last.dayLabel)}, ${dateFormat.format(new Date(last.completedAt))}`
                    : 'Zatím žádný dokončený trénink.'}
                </p>
              </section>

              {plan.days.length === 0 && (
                <p className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-3 text-sm text-zinc-300">
                  Aktivní plán {plan.name} zatím nemá žádný den. Přidej je v úpravě plánu, nebo přepni na jiný plán.
                </p>
              )}

              {/* With a workout in progress nothing else can be started, so the days are only for looking. */}
              {draft.status === 'ready' && draft.data ? (
                <p className="pb-1 text-xs text-amber-200" data-testid="day-choice">
                  Máš rozdělaný {workoutName(draft.data.dayLabel)}. Jiný půjde začít, až ho dokončíš nebo zahodíš.
                </p>
              ) : (
                plan.days.length > 1 && (
                  <p className="pb-1 text-xs text-zinc-400" data-testid="day-choice">
                    {shown && shown.label !== next ? `Vybráno mimo pořadí: trénink ${shown.label}. Pořadí pak naváže za ním.` : 'Chceš dnes jiný den? Klepni na něj.'}
                  </p>
                )
              )}

              <nav aria-label="Dny plánu" className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-1 rounded-xl bg-zinc-900 p-1">
                {plan.days.map((day) => (
                  <button
                    key={day.id}
                    type="button"
                    aria-pressed={day.id === shown?.id}
                    onClick={() => showDay(day.label)}
                    className="min-h-11 min-w-0 truncate rounded-lg px-1 text-base font-semibold text-zinc-400 aria-pressed:bg-zinc-700 aria-pressed:text-zinc-50"
                  >
                    {day.label}
                    <span className="ml-1.5 text-xs font-normal text-zinc-400">{workingSets(day)} sérií</span>
                  </button>
                ))}
              </nav>

              {optionsOpen && shown && !resuming && (
                <div className="mt-2">
                  <StartOptions key={shown.id} day={shown} catalog={catalog} onChange={setAdjustments} />
                </div>
              )}

              {shown && <DayExercises day={shown} lastSets={lastSets} />}

              <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2">
                <Link to="/plan" className="flex min-h-11 w-fit items-center gap-2 rounded-lg px-3 text-sm text-zinc-300 active:bg-zinc-800">
                  <Pencil aria-hidden className="size-4" />
                  Upravit plán
                </Link>
                <Link to="/plany" className="flex min-h-11 w-fit items-center gap-2 rounded-lg px-3 text-sm text-zinc-300 active:bg-zinc-800">
                  <Layers aria-hidden className="size-4" />
                  Plány
                </Link>
                {!resuming && (
                  <button
                    type="button"
                    disabled={starting || draft.status !== 'ready'}
                    onClick={() => void startFree()}
                    className="flex min-h-11 w-fit items-center gap-2 rounded-lg px-3 text-sm text-zinc-300 active:bg-zinc-800 disabled:opacity-50"
                  >
                    <Shuffle aria-hidden className="size-4" />
                    Volný trénink
                  </button>
                )}
              </div>

              {/* The start button sits above the tab bar, under the thumb, and never scrolls away. */}
              <div className="h-28" />
              <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom)+1px)] z-10 bg-zinc-950/95 backdrop-blur">
                <div className="mx-auto w-full max-w-md space-y-2 px-4 py-2">
                  <ErrorNote>{startError}</ErrorNote>
                  {draft.status === 'ready' && draft.data ? (
                    <Button onClick={() => navigate('/trenink')} className="flex min-h-14 items-center justify-center gap-2">
                      {isFreeLabel(draft.data.dayLabel) ? 'Pokračovat ve volném tréninku' : `Pokračovat v tréninku ${draft.data.dayLabel}`} ({completedSetCount(draft.data)} z{' '}
                      {completedSetCount(draft.data) + remainingSetCount(draft.data)} sérií)
                      <ChevronRight aria-hidden className="size-5 shrink-0" />
                    </Button>
                  ) : (
                    shown && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          aria-expanded={optionsOpen}
                          aria-label={optionsOpen ? 'Nic nevynechávat' : 'Dnes něco vynechat (bolest, únava)'}
                          onClick={toggleOptions}
                          className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-zinc-700 text-zinc-200 active:bg-zinc-800 aria-expanded:border-amber-400 aria-expanded:bg-amber-500/15 aria-expanded:text-amber-200"
                        >
                          <SlidersHorizontal aria-hidden className="size-5" />
                        </button>
                        <Button
                          disabled={starting || draft.status !== 'ready'}
                          onClick={() => void start(shown)}
                          className="flex min-h-14 items-center justify-center gap-2"
                        >
                          <Play aria-hidden className="size-5" />
                          {starting ? 'Připravuji…' : `Začít trénink ${shown.label}`}
                        </Button>
                      </div>
                    )
                  )}
                </div>
              </div>
            </>
          );
        })()}
    </Screen>
  );
}

function DayExercises({ day, lastSets }: { day: PlanDay; lastSets: ReturnType<typeof lastSetsByExercise> }) {
  return (
    <section aria-label={`Cviky, trénink ${day.label}`} className="mt-2">
      <ol className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
        {day.exercises.map((exercise) => {
          const last = lastSets.get(`${exercise.exerciseId}|${exercise.weightConvention}`);
          return (
            <li key={exercise.id} className="flex min-h-11 items-center gap-3 py-1.5 pr-3 pl-2">
              {/* The blue bar ties the exercises of one superset together. */}
              <span aria-hidden className={`w-0.5 self-stretch rounded-full ${exercise.supersetKey !== null ? 'bg-sky-400' : ''}`} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{exercise.name}</p>
                {last && (
                  <p className="truncate text-xs text-emerald-300 tabular-nums" data-testid="last-time">
                    Minule {formatPreviousSets(last)}
                  </p>
                )}
              </div>
              <p className="shrink-0 text-sm text-zinc-400 tabular-nums">
                {exercise.sets} × {exercise.repsMin}–{exercise.repsMax}
                {exercise.trackingType === 'duration' && ' s'}
                {exercise.supersetKey !== null && <span className="sr-only">, superset</span>}
              </p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
