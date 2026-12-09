import { ChevronLeft, Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { parseDecimal } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { NumberInput } from '../../ui/NumberInput';
import { ConfirmDialog, Sheet } from '../../ui/ConfirmDialog';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import {
  addDropSet, addExercise, addSet, MAX_EXERCISES, targetFor, canPostpone, clearTimer, completedSetCount, extendTimer, postponeExercise, remainingSetCount, removeSet, setAssisted, setBodyweight, setEquipment, setPrevious, exerciseBlocks, type ChosenEquipment, finishExercise, moveExercise, reopenExercise, toggleDropSet, substituteExercise,
  toggleSetCompleted, toggleSkipped, updateSet,
} from './draft';
import { draftStore } from './draft-store';
import { ExerciseCard } from './ExerciseCard';
import { RestTimerBar } from './RestTimerBar';
import { getHistory } from '../history/repository';
import { defaultEquipment } from '../equipment/order';
import { CatalogPicker } from '../exercises/CatalogPicker';
import { planRepository } from '../plans/repository';
import { rememberedEquipment } from '../equipment/repository';
import { baselineOn } from '../progress/stats';
import { syncEngine } from '../sync/sync';
import { finishWorkout } from './finish-workout';
import { isFreeLabel, workoutTitle } from './labels';
import { sessionRepository } from './session-repository';
import { rememberedMemberSettings, saveWeightStep } from '../settings/member-settings';
import { DEFAULT_STEP_KG, isStalled } from './goal';
import { loadStartingPoint } from './start-workout';
import type { CatalogExercise, DraftExercise, DraftSession } from './types';

export function WorkoutPage() {
  const userId = useUserId();
  const stored = useAsync(userId, () => draftStore.get(userId));

  if (stored.status === 'loading') {
    return (
      <Screen>
        <p role="status" className="pt-16 text-center text-zinc-400">
          Načítám trénink…
        </p>
      </Screen>
    );
  }
  if (stored.status === 'error') {
    return (
      <Screen>
        <div className="space-y-3 pt-8">
          <ErrorNote>Rozdělaný trénink se nepodařilo načíst z telefonu.</ErrorNote>
          <Button variant="ghost" onClick={stored.reload}>
            Zkusit znovu
          </Button>
        </div>
      </Screen>
    );
  }
  if (!stored.data) return <Navigate to="/" replace />;
  return <Workout initial={stored.data} />;
}

const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'long' });

type Panel = 'none' | 'confirmFinish' | 'confirmDiscard';

const hasOpenSets = (e: DraftExercise) => !e.skipped && !e.closed && e.sets.some((s) => !s.completed);

/** The next exercise with work left, looking past `afterKey` first and then from the top. */
function nextWithOpenSets(exercises: readonly DraftExercise[], afterKey: string | null): DraftExercise | null {
  const at = exercises.findIndex((e) => e.key === afterKey);
  const order = [...exercises.slice(at + 1), ...exercises.slice(0, Math.max(at, 0))];
  return order.find(hasOpenSets) ?? null;
}

function Workout({ initial }: { initial: DraftSession }) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [panel, setPanel] = useState<Panel>('none');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState(false);
  const [substituting, setSubstituting] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<{ items: CatalogExercise[] | null; failed: boolean }>({ items: null, failed: false });
  const [adding, setAdding] = useState(false);
  const closed = useRef(false);
  // For today's goals: whether an exercise stands still on its machine, and the member's own steps of the weight.
  // Both are only hints, so without them the workout goes on as usual.
  const history = useAsync(initial.userId, () => getHistory(initial.userId));
  const settings = useAsync(initial.userId, () => rememberedMemberSettings(initial.userId));
  // Steps chosen during this workout, on top of the remembered ones; null is back to the default.
  const [chosenSteps, setChosenSteps] = useState<Record<string, number | null>>({});
  const stepFor = (exerciseId: string) =>
    (exerciseId in chosenSteps ? chosenSteps[exerciseId] : settings.status === 'ready' ? settings.data.weightSteps?.[exerciseId] : null) ?? DEFAULT_STEP_KG;

  function chooseStep(exerciseId: string, stepKg: number) {
    const own = stepKg === DEFAULT_STEP_KG ? null : stepKg;
    setChosenSteps((current) => ({ ...current, [exerciseId]: own }));
    // Kept in the phone at once; the server gets it now or when the connection is back.
    saveWeightStep(initial.userId, exerciseId, own).catch((error: unknown) => console.warn('The step of the weight was not saved', error));
  }
  // Which exercise is unfolded. Only a matter of display: nothing about it is stored.
  const [openKey, setOpenKey] = useState<string | null>(() => nextWithOpenSets(initial.exercises, null)?.key ?? null);

  // Every change goes to the phone at once, in the same tick as the tap, not after the next render:
  // the app can be closed a moment later and the set must already be on its way to storage.
  const latest = useRef(initial);

  // True once every change made so far has been written to the phone.
  const [saved, setSaved] = useState(true);
  const writes = useRef(0);

  function persist(next: DraftSession) {
    if (closed.current) return;
    writes.current += 1;
    setSaved(false);
    draftStore
      .put(next)
      .then(
        () => setStorageError(false),
        (error: unknown) => {
          console.error(error);
          setStorageError(true);
        },
      )
      .finally(() => {
        writes.current -= 1;
        if (writes.current === 0) setSaved(true);
      });
  }

  function change(fn: (current: DraftSession) => DraftSession) {
    const next = fn(latest.current);
    if (next === latest.current) return;
    latest.current = next;
    setDraft(next);
    persist(next);
  }

  // After the next paint: the list has just been reordered or a card folded.
  function scrollToExercise(exerciseKey: string) {
    requestAnimationFrame(() => {
      document.getElementById(`exercise-${exerciseKey}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function open(exerciseKey: string | null) {
    setOpenKey(exerciseKey);
    if (exerciseKey) scrollToExercise(exerciseKey);
  }

  /** In a superset the sets alternate, so ticking one off moves on to the partner exercise. */
  function afterSetToggled(block: readonly DraftExercise[], exerciseKey: string, setId: string) {
    if (block.length < 2) return;
    const exercise = latest.current.exercises.find((e) => e.key === exerciseKey);
    const index = exercise?.sets.findIndex((s) => s.id === setId) ?? -1;
    const set = exercise?.sets[index];
    if (!exercise || !set?.completed) return;
    // A drop follows straight away on the same exercise.
    const following = exercise.sets[index + 1];
    if (following?.dropSet === true && !following.completed) return;
    const keys = new Set(block.map((e) => e.key));
    const partner = nextWithOpenSets(latest.current.exercises.filter((e) => keys.has(e.key)), exerciseKey);
    if (partner && partner.key !== exerciseKey) setOpenKey(partner.key);
  }

  function loadCatalog() {
    if (catalog.items) return;
    setCatalog({ items: null, failed: false });
    sessionRepository.getCatalog().then(
      (items) => setCatalog({ items, failed: false }),
      () => setCatalog({ items: null, failed: true }),
    );
  }

  function openSubstitution(exerciseKey: string) {
    setSubstituting((current) => (current === exerciseKey ? null : exerciseKey));
    loadCatalog();
  }

  /**
   * One more exercise for this workout only. It starts like any other: last time's numbers
   * and the machine; the prescription comes from the plan when the exercise is in it.
   */
  async function add(exercise: CatalogExercise) {
    setAdding(false);
    const plan = await planRepository.getPlan(draft.userId).catch(() => null);
    // The machine the plan sets for this exercise applies here too.
    const fromPlan = plan?.days.flatMap((d) => d.exercises).find((e) => e.exerciseId === exercise.id && e.equipment)?.equipment ?? null;
    const start = await loadStartingPoint(
      draft.userId,
      sessionRepository,
      [{ exerciseId: exercise.id, weightConvention: exercise.weightConvention }],
      new Map(fromPlan ? [[exercise.id, fromPlan]] : []),
    );
    const key = crypto.randomUUID();
    change((d) =>
      addExercise(d, {
        key,
        exercise,
        target: targetFor(plan?.days ?? [], exercise),
        previous: start.previous.get(exercise.id) ?? [],
        defaultEquipment: fromPlan ?? start.defaultEquipment.get(exercise.id),
        newId: () => crypto.randomUUID(),
      }),
    );
    open(key);
  }

  async function substitute(exerciseKey: string, exerciseId: string) {
    const replacement = catalog.items?.find((c) => c.id === exerciseId);
    if (!replacement) return;
    setSubstituting(null);
    const start = await loadStartingPoint(draft.userId, sessionRepository, [
      { exerciseId: replacement.id, weightConvention: replacement.weightConvention },
    ]);
    change((d) => substituteExercise(d, exerciseKey, replacement, start.previous.get(replacement.id) ?? [], start.defaultEquipment.get(replacement.id)));
  }

  /**
   * Numbers are only comparable on the same machine, so switching it swaps the previous values
   * for the ones from the last workout on that machine (from the history kept in the phone).
   */
  async function chooseEquipment(exerciseKey: string, equipment: ChosenEquipment | null) {
    change((d) => setEquipment(d, exerciseKey, equipment));
    const exercise = latest.current.exercises.find((e) => e.key === exerciseKey);
    if (!exercise) return;
    const equipmentId = equipment?.id ?? null;
    try {
      const [{ sessions }, machines] = await Promise.all([getHistory(draft.userId), rememberedEquipment(draft.userId)]);
      // The machine the exercise starts on by default keeps the numbers logged before it was filled in.
      const last = baselineOn(sessions, exercise, equipmentId, defaultEquipment(machines, exercise.exerciseId)?.id ?? null);
      change((d) => {
        const now = d.exercises.find((e) => e.key === exerciseKey);
        // The lifter may have switched again, or replaced the exercise, while this was loading.
        const stillWanted = now && now.exerciseId === exercise.exerciseId && (now.equipmentId ?? null) === equipmentId;
        return stillWanted ? setPrevious(d, exerciseKey, last.previous) : d;
      });
    } catch (error) {
      console.warn('Previous values for this machine are unavailable', error);
    }
  }

  // Finishing is local and instant; the queue delivers it and the dashboard shows its state.
  async function finish() {
    setPanel('none');
    setSaving(true);
    setSaveError(null);
    closed.current = true;
    try {
      await finishWorkout(latest.current, new Date());
      void syncEngine.flush(draft.userId, { force: true });
      navigate('/', { replace: true });
    } catch (error) {
      console.error(error);
      closed.current = false;
      setSaveError('Trénink se nepodařilo uložit v telefonu. Nezavírej aplikaci a zkus to znovu.');
      setSaving(false);
    }
  }

  async function discard() {
    closed.current = true;
    try {
      await draftStore.remove(draft.userId);
      navigate('/', { replace: true });
    } catch {
      closed.current = false;
      setStorageError(true);
      setPanel('none');
    }
  }

  const done = completedSetCount(draft);
  const blocks = exerciseBlocks(draft.exercises);
  const remaining = remainingSetCount(draft);

  return (
    <Screen>
      <header className="pb-3">
        <div className="flex items-center justify-between">
          <button type="button" onClick={() => navigate('/')} className="-ml-2 flex min-h-11 items-center gap-0.5 pr-2 text-sm text-zinc-300">
            <ChevronLeft aria-hidden className="size-5" />
            Přehled
          </button>
          <p className="text-sm text-zinc-400 tabular-nums" data-testid="progress" data-saved={saved && !storageError}>
            Hotovo {done} z {done + remaining} sérií
          </p>
        </div>
        <div className="flex items-baseline gap-2">
          <h1 className="text-2xl font-bold">{workoutTitle(draft.dayLabel)}</h1>
          <p className="text-sm text-zinc-400">{weekday.format(new Date(draft.startedAt))}</p>
        </div>
        <div
          role="progressbar"
          aria-label="Postup tréninku"
          aria-valuemin={0}
          aria-valuemax={done + remaining}
          aria-valuenow={done}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800"
        >
          <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-300" style={{ width: `${done + remaining === 0 ? 0 : (done / (done + remaining)) * 100}%` }} />
        </div>
      </header>

      {storageError && (
        <div className="pb-3">
          <ErrorNote>Změny se nedaří ukládat do telefonu. Nezavírej aplikaci a zkus trénink dokončit.</ErrorNote>
        </div>
      )}

      <div className="space-y-1.5 pb-44">
        {blocks.map((block, blockIndex) => {
          const cards = block.map((exercise, index) => (
          <ExerciseCard
            key={exercise.key}
            exercise={exercise}
            open={openKey === exercise.key}
            onToggle={() => open(openKey === exercise.key ? null : exercise.key)}
            stepKg={stepFor(exercise.exerciseId)}
            stalled={history.status === 'ready' && isStalled(history.data.sessions, exercise, exercise.equipmentId ?? null)}
            nextName={nextWithOpenSets(draft.exercises, exercise.key)?.name ?? null}
            onNext={() => open(nextWithOpenSets(latest.current.exercises, exercise.key)?.key ?? null)}
            pairedWithNext={block.length > 1 && index < block.length - 1}
            canPostpone={canPostpone(draft, exercise.key)}
            canMoveUp={blockIndex > 0}
            canMoveDown={blockIndex < blocks.length - 1}
            substitution={substituting === exercise.key ? { catalog: catalog.items, failed: catalog.failed } : null}
            actions={{
              updateSet: (setId, patch) => change((d) => updateSet(d, exercise.key, setId, patch)),
              toggleSet: (setId) => {
                change((d) => toggleSetCompleted(d, exercise.key, setId, Date.now()));
                afterSetToggled(block, exercise.key, setId);
              },
              addSet: (warmup) => change((d) => addSet(d, exercise.key, crypto.randomUUID(), warmup)),
              removeLastSet: () =>
                change((d) => {
                  const last = d.exercises.find((e) => e.key === exercise.key)?.sets.findLast((s) => !s.warmup);
                  return last ? removeSet(d, exercise.key, last.id) : d;
                }),
              removeWarmup: () =>
                change((d) => {
                  const warmup = d.exercises.find((e) => e.key === exercise.key)?.sets.findLast((s) => s.warmup);
                  return warmup ? removeSet(d, exercise.key, warmup.id) : d;
                }),
              toggleSkipped: () => {
                change((d) => toggleSkipped(d, exercise.key));
                const now = latest.current.exercises.find((e) => e.key === exercise.key);
                // Skipped: fold it and move on. Brought back: unfold it.
                open(now?.skipped ? (nextWithOpenSets(latest.current.exercises, exercise.key)?.key ?? null) : exercise.key);
              },
              postpone: () => change((d) => postponeExercise(d, exercise.key)),
              setAssisted: (assisted) => change((d) => setAssisted(d, exercise.key, assisted)),
              setEquipment: (equipment) => void chooseEquipment(exercise.key, equipment),
              setStep: (stepKg) => chooseStep(exercise.exerciseId, stepKg),
              move: (direction) => {
                change((d) => moveExercise(d, exercise.key, direction));
                scrollToExercise(exercise.key);
              },
              finish: () => {
                change((d) => finishExercise(d, exercise.key));
                const all = latest.current.exercises;
                const next = all.slice(all.findIndex((e) => e.key === exercise.key) + 1).find((e) => !e.closed && !e.skipped);
                open(next?.key ?? null);
              },
              reopen: () => {
                change((d) => reopenExercise(d, exercise.key));
                open(exercise.key);
              },
              addDropSet: () => change((d) => addDropSet(d, exercise.key, crypto.randomUUID())),
              toggleDropSet: (setId) => change((d) => toggleDropSet(d, exercise.key, setId)),
              openSubstitution: () => openSubstitution(exercise.key),
              substitute: (exerciseId) => void substitute(exercise.key, exerciseId),
            }}
          />
          ));
          return block.length === 1 ? (
            cards
          ) : (
            <div key={block[0]!.key} role="group" aria-label="Superset" className="space-y-1.5 rounded-2xl border border-sky-500/40 bg-sky-500/5 p-1.5">
              <p className="px-1.5 text-xs font-semibold text-sky-300">Superset · střídej bez pauzy</p>
              {cards}
            </div>
          );
        })}

        {draft.exercises.length === 0 && (
          <p className="px-1 py-3 text-sm text-zinc-400">
            {isFreeLabel(draft.dayLabel) ? 'Volný trénink je zatím prázdný. Přidej první cvik.' : 'V tréninku není žádný cvik.'}
          </p>
        )}

        {draft.exercises.length < MAX_EXERCISES && (
          <button
            type="button"
            onClick={() => {
              setAdding(true);
              loadCatalog();
            }}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 text-sm font-semibold text-zinc-200 active:bg-zinc-800"
          >
            <Plus aria-hidden className="size-4" />
            Přidat cvik
          </button>
        )}

        {adding && (
          <Sheet tall label="Přidat cvik" onClose={() => setAdding(false)}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Přidat cvik do tréninku</h2>
              <button type="button" className="min-h-11 px-2 text-sm text-zinc-300" onClick={() => setAdding(false)}>
                Zavřít
              </button>
            </div>
            {catalog.items ? (
              <CatalogPicker
                catalog={catalog.items}
                onCreated={(exercise) => setCatalog((c) => ({ ...c, items: [...(c.items ?? []), exercise] }))}
                onPick={(exercise) => void add(exercise)}
              />
            ) : catalog.failed ? (
              <ErrorNote>Katalog cviků se nepodařilo načíst. Zkontroluj připojení.</ErrorNote>
            ) : (
              <p role="status" className="py-3 text-sm text-zinc-400">
                Načítám katalog…
              </p>
            )}
          </Sheet>
        )}

        <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900 py-1.5 pr-1.5 pl-3">
          <p className="flex-1 text-sm text-zinc-300">
            Tělesná váha v kg <span className="text-zinc-400">(nepovinné, pro odhad síly u shybů)</span>
          </p>
          <div className="w-24">
            <NumberInput
              label="Tělesná váha v kg"
              decimal
              value={draft.bodyweightKg ?? null}
              parse={(text) => {
                const value = parseDecimal(text, 400);
                return value !== null && value >= 20 ? value : null;
              }}
              onCommit={(value) => change((d) => setBodyweight(d, value))}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPanel('confirmDiscard')}
          className="min-h-12 w-full text-sm text-zinc-400 underline"
        >
          Zahodit trénink
        </button>
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto w-full max-w-md space-y-2 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <ErrorNote>{saveError}</ErrorNote>

          {panel === 'confirmFinish' && (
            <ConfirmDialog label="Dokončit trénink" onCancel={() => setPanel('none')}>
              <p>
                Zbývá {remaining} nedokončených sérií. Uloží se jako neodcvičené.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setPanel('none')}>
                  Zpět
                </Button>
                <Button onClick={() => void finish()}>Přesto dokončit</Button>
              </div>
            </ConfirmDialog>
          )}

          {panel === 'confirmDiscard' && (
            <ConfirmDialog label="Zahodit trénink" onCancel={() => setPanel('none')}>
              <p>Zahodit celý trénink? Zapsané série se smažou a nejde to vrátit.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setPanel('none')}>
                  Zpět
                </Button>
                <Button onClick={() => void discard()} className="bg-red-500 text-white active:bg-red-400">
                  Zahodit
                </Button>
              </div>
            </ConfirmDialog>
          )}

          <div className="flex items-center gap-2">
            {draft.timer ? (
              <RestTimerBar
                timer={draft.timer}
                onExtend={() => change((d) => extendTimer(d, 30, Date.now()))}
                onClear={() => change(clearTimer)}
              />
            ) : (
              <p className="flex-1 pl-1 text-sm text-zinc-400 tabular-nums">
                {done + remaining === 0 ? 'Zatím žádný cvik' : remaining === 0 ? 'Všechny série hotové' : `Zbývá ${remaining} sérií`}
              </p>
            )}
            <button
              type="button"
              aria-label="Dokončit trénink"
              disabled={saving || done === 0}
              onClick={() => (remaining > 0 ? setPanel('confirmFinish') : void finish())}
              className={`min-h-12 shrink-0 rounded-xl px-4 text-base font-semibold disabled:border-zinc-800 disabled:text-zinc-600 ${
                remaining === 0 && done > 0
                  ? 'bg-emerald-500 text-zinc-950 active:bg-emerald-400 disabled:bg-transparent'
                  : 'border border-zinc-600 text-zinc-100 active:bg-zinc-800'
              }`}
            >
              {saving ? 'Ukládám…' : 'Dokončit'}
            </button>
          </div>
        </div>
      </div>
    </Screen>
  );
}
