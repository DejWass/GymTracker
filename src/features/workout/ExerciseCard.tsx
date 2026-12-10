import { useId, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDot, Clock, CornerDownRight, Ellipsis, Flag, Flame,
  Minus, Plus, Repeat, SkipForward, Target, Undo2,
} from 'lucide-react';
import { formatNumber, parseDecimal, parseInteger } from '../../lib/numbers';
import { NumberInput } from '../../ui/NumberInput';
import { muscleLabel } from '../plans/format';
import type { WeightConvention } from '../plans/types';
import { EquipmentList } from '../equipment/EquipmentList';
import { Sheet } from '../../ui/ConfirmDialog';
import { canComplete, isTimed, isWorkingSet, previousFor, type ChosenEquipment } from './draft';
import { compactSet, formatPreviousSets } from './format';
import { DEFAULT_STEP_KG, goalForSet, goalNote, goalReason, STEP_CHOICES_KG, todaysGoal } from './goal';
import type { CatalogExercise, DraftExercise, DraftSet, PreviousSet } from './types';

const weightHeading: Record<WeightConvention, string> = {
  per_hand: 'kg / ruka',
  total: 'kg celkem',
  machine: 'kg stroj',
  added_load: 'kg',
  assisted_load: 'kg dopomoc',
};

const rirChoices = [0, 1, 2, 3, 4, 5];

const textButton = 'flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-zinc-300 active:bg-zinc-800 disabled:text-zinc-600';
const stepButton =
  'flex size-14 shrink-0 items-center justify-center rounded-xl border border-zinc-700 text-zinc-100 active:bg-zinc-800 disabled:text-zinc-600';
const menuItem =
  'flex min-h-12 w-full items-center gap-3 rounded-lg px-3 text-left text-base text-zinc-100 active:bg-zinc-800 disabled:text-zinc-600';

export interface ExerciseActions {
  updateSet: (setId: string, patch: Partial<Pick<DraftSet, 'weightKg' | 'reps' | 'durationSeconds' | 'rir' | 'rirUnknown'>>) => void;
  toggleSet: (setId: string) => void;
  addSet: (warmup: boolean) => void;
  removeLastSet: () => void;
  removeWarmup: () => void;
  toggleSkipped: () => void;
  postpone: () => void;
  setAssisted: (assisted: boolean) => void;
  setEquipment: (equipment: ChosenEquipment | null) => void;
  /** The member's step of the weight for this exercise, from now on. */
  setStep: (stepKg: number) => void;
  move: (direction: -1 | 1) => void;
  finish: () => void;
  reopen: () => void;
  addDropSet: () => void;
  toggleDropSet: (setId: string) => void;
  openSubstitution: () => void;
  substitute: (exerciseId: string) => void;
}

interface Props {
  exercise: DraftExercise;
  /** Only one exercise is unfolded at a time; the rest are one-line rows. */
  open: boolean;
  onToggle: () => void;
  /** How much the weight moves for this exercise: the member's own step, else the default. */
  stepKg?: number;
  /** The last workouts on this machine brought no progress; see `isStalled`. */
  stalled?: boolean;
  /** Where "next" leads once every set here is done; null when nothing is left. */
  nextName: string | null;
  onNext: () => void;
  pairedWithNext: boolean;
  canPostpone: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Catalog while the substitution picker is open for this exercise, otherwise null. */
  substitution: { catalog: CatalogExercise[] | null; failed: boolean } | null;
  actions: ExerciseActions;
}

const setValues = (set: Pick<DraftSet, 'weightKg' | 'reps' | 'durationSeconds'>) =>
  formatPreviousSets([{ weightKg: set.weightKg, reps: set.reps, durationSeconds: set.durationSeconds, rir: null }]);

const rirText = (set: DraftSet) => (set.rirUnknown === true ? 'RIR ?' : set.rir !== null ? `RIR ${set.rir}` : '');

export function ExerciseCard({
  exercise, open, onToggle, stepKg = DEFAULT_STEP_KG, stalled = false, nextName, onNext, pairedWithNext, canPostpone, canMoveUp, canMoveDown, substitution, actions,
}: Props) {
  const { target } = exercise;
  const menuId = useId();
  const menu = useRef<HTMLDivElement>(null);
  // The set being edited. Null follows the workout: the first set that is not done yet.
  const [chosenSetId, setChosenSetId] = useState<string | null>(null);
  const [pickingEquipment, setPickingEquipment] = useState(false);

  const working = exercise.sets.filter(isWorkingSet);
  const doneWorking = working.filter((s) => s.completed);
  const warmups = exercise.sets.filter((s) => s.warmup).length;
  const allDone = !exercise.skipped && working.length > 0 && doneWorking.length === working.length;
  const equipment = exercise.equipment ?? null;
  const timed = isTimed(exercise);
  const targetText = `${target.sets} × ${target.repsMin}–${target.repsMax}${timed ? ' s' : ''}`;
  const goal = exercise.skipped
    ? null
    : todaysGoal({ previous: exercise.previous, target, weightConvention: exercise.weightConvention, trackingType: exercise.trackingType, stepKg, stalled });

  if (exercise.closed) {
    return (
      <section id={`exercise-${exercise.key}`} aria-label={exercise.name} className="scroll-mt-2 rounded-xl border border-zinc-800 bg-zinc-900/60">
        <div className="flex items-center gap-2.5 py-1 pr-1 pl-3">
          {exercise.skipped ? (
            <SkipForward aria-hidden className="size-5 shrink-0 text-zinc-400" />
          ) : (
            <CircleCheck aria-hidden className="size-5 shrink-0 text-emerald-400" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-medium text-zinc-300">{exercise.name}</h2>
            <p className="truncate text-xs text-zinc-400 tabular-nums" data-testid="closed-summary">
              {exercise.skipped ? 'Přeskočeno' : `Ukončeno · ${formatPreviousSets(doneWorking)}`}
            </p>
          </div>
          <button type="button" className={`${textButton} shrink-0`} onClick={actions.reopen} aria-label={`Otevřít cvik ${exercise.name}`}>
            Otevřít
            <ChevronDown aria-hidden className="size-4" />
          </button>
        </div>
      </section>
    );
  }

  if (!open) {
    const summary = exercise.skipped ? 'Přeskočeno' : doneWorking.length > 0 ? formatPreviousSets(doneWorking) : targetText;
    return (
      <section id={`exercise-${exercise.key}`} aria-label={exercise.name} className="scroll-mt-2 rounded-xl border border-zinc-800 bg-zinc-900">
        <button
          type="button"
          data-testid="exercise-toggle"
          aria-expanded={false}
          onClick={onToggle}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-xl px-3 py-1.5 text-left active:bg-zinc-800"
        >
          {exercise.skipped ? (
            <SkipForward aria-hidden className="size-5 shrink-0 text-zinc-400" />
          ) : allDone ? (
            <CircleCheck aria-hidden className="size-5 shrink-0 text-emerald-400" />
          ) : doneWorking.length > 0 ? (
            <CircleDot aria-hidden className="size-5 shrink-0 text-emerald-400" />
          ) : (
            <Circle aria-hidden className="size-5 shrink-0 text-zinc-600" />
          )}
          <span className={`min-w-0 flex-1 truncate font-medium ${exercise.skipped || allDone ? 'text-zinc-400' : ''}`}>
            {exercise.name}
            {exercise.substitutedFrom && <span className="ml-1.5 text-xs font-normal text-zinc-400">náhrada</span>}
          </span>
          <span className="max-w-[50%] shrink-0 truncate text-sm text-zinc-400 tabular-nums">{summary}</span>
        </button>
      </section>
    );
  }

  let workingNumber = 0;
  let dropNumber = 0;
  const rows = exercise.sets.map((set, index) => {
    const drop = set.dropSet === true;
    const name = set.warmup ? 'zahřívací série' : drop ? `shazovačka ${++dropNumber}` : `série ${++workingNumber}`;
    return {
      set,
      drop,
      name,
      number: workingNumber,
      // A drop continues a working set, so the first working set cannot become one.
      // Not offered for holds; a drop that already exists can still be turned back.
      canDrop: !set.warmup && (drop || (!timed && exercise.sets.slice(0, index).some(isWorkingSet))),
      previous: previousFor(exercise, set.id),
      // The goal is for the prescribed work: not for warm-ups or drops.
      goal: goal && !set.warmup && !drop ? goalForSet(goal, workingNumber - 1) : null,
    };
  });
  const activeId = (exercise.sets.find((s) => s.id === chosenSetId) ?? exercise.sets.find((s) => !s.completed))?.id ?? null;

  const closeMenu = (action: () => void) => () => {
    menu.current?.hidePopover();
    action();
  };

  return (
    <section
      id={`exercise-${exercise.key}`}
      aria-label={exercise.name}
      className={`scroll-mt-2 rounded-xl border bg-zinc-900 ${allDone ? 'border-emerald-500/50' : 'border-zinc-600'}`}
    >
      <div className="flex items-start gap-1 py-1 pr-1 pl-3">
        <button type="button" data-testid="exercise-toggle" aria-expanded onClick={onToggle} className="min-w-0 flex-1 py-1.5 text-left">
          <h2 className="text-lg leading-snug font-semibold">{exercise.name}</h2>
          <span className="flex items-baseline gap-2 text-sm text-zinc-400">
            <span className="min-w-0 flex-1">
              {targetText}
              {!timed && ` · RIR ${target.rirMin}–${target.rirMax}`} · {muscleLabel(exercise.primaryMuscle)}
              {pairedWithNext && ' · superset s dalším'}
              {exercise.substitutedFrom && ' · náhrada'}
            </span>
            {!exercise.skipped && (
              <span className="shrink-0 tabular-nums" data-testid="exercise-progress">
                {doneWorking.length}/{working.length} sérií
              </span>
            )}
          </span>
        </button>
        <button
          type="button"
          popoverTarget={menuId}
          aria-label={`Další akce, ${exercise.name}`}
          className="flex size-11 shrink-0 items-center justify-center rounded-lg text-zinc-300 active:bg-zinc-800"
        >
          <Ellipsis aria-hidden className="size-6" />
        </button>
      </div>

      <div
        ref={menu}
        id={menuId}
        popover="auto"
        aria-label={`Akce pro ${exercise.name}`}
        className="fixed inset-x-0 top-auto bottom-0 m-0 mx-auto w-full max-w-md translate-y-full rounded-t-2xl border border-b-0 border-zinc-700 bg-zinc-900 p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-zinc-100 transition-[translate,display,overlay] transition-discrete duration-200 backdrop:bg-black/60 open:translate-y-0 motion-reduce:transition-none starting:open:translate-y-full"
      >
        <p className="truncate px-3 pt-1 pb-2 text-sm text-zinc-400">{exercise.name}</p>
        <button type="button" className={menuItem} disabled={!canPostpone} onClick={closeMenu(actions.postpone)} aria-label={`Odložit cvik ${exercise.name} na později`}>
          <Clock aria-hidden className="size-5 text-zinc-400" />
          Později (stroj je obsazený)
        </button>
        <button type="button" className={menuItem} onClick={closeMenu(actions.openSubstitution)} aria-label={`Nahradit cvik ${exercise.name}`}>
          <Repeat aria-hidden className="size-5 text-zinc-400" />
          Nahradit jiným cvikem
        </button>
        <button
          type="button"
          className={menuItem}
          onClick={closeMenu(actions.toggleSkipped)}
          aria-pressed={exercise.skipped}
          aria-label={`Přeskočit cvik ${exercise.name}`}
        >
          {exercise.skipped ? <Undo2 aria-hidden className="size-5 text-zinc-400" /> : <SkipForward aria-hidden className="size-5 text-zinc-400" />}
          {exercise.skipped ? 'Vrátit do tréninku' : 'Přeskočit'}
        </button>
        <div className="grid grid-cols-2 gap-1">
          <button type="button" className={menuItem} disabled={!canMoveUp} onClick={closeMenu(() => actions.move(-1))} aria-label={`Posunout cvik ${exercise.name} nahoru`}>
            <ArrowUp aria-hidden className="size-5 text-zinc-400" />
            Nahoru
          </button>
          <button type="button" className={menuItem} disabled={!canMoveDown} onClick={closeMenu(() => actions.move(1))} aria-label={`Posunout cvik ${exercise.name} dolů`}>
            <ArrowDown aria-hidden className="size-5 text-zinc-400" />
            Dolů
          </button>
        </div>
        {!exercise.skipped && (
          <>
            <hr className="my-1 border-zinc-800" />
            <button type="button" className={menuItem} onClick={closeMenu(() => actions.addSet(true))} aria-label={`Přidat zahřívací sérii, ${exercise.name}`}>
              <Flame aria-hidden className="size-5 text-amber-400" />
              Přidat zahřívací sérii
            </button>
            <button
              type="button"
              className={menuItem}
              disabled={warmups === 0}
              onClick={closeMenu(actions.removeWarmup)}
              aria-label={`Odebrat zahřívací sérii, ${exercise.name}`}
            >
              <Minus aria-hidden className="size-5 text-zinc-400" />
              Odebrat zahřívací sérii
            </button>
            <button
              type="button"
              className={menuItem}
              disabled={exercise.sets.filter((s) => !s.warmup).length <= 1}
              onClick={closeMenu(actions.removeLastSet)}
              aria-label={`Odebrat poslední sérii, ${exercise.name}`}
            >
              <Minus aria-hidden className="size-5 text-zinc-400" />
              Odebrat poslední sérii
            </button>
            <hr className="my-1 border-zinc-800" />
            <div role="group" aria-label={`Krok váhy, ${exercise.name}`} className="px-3 py-1">
              <p className="pb-1.5 text-sm text-zinc-400">Krok váhy u tohohle cviku (kg)</p>
              <div className="grid grid-cols-7 gap-1">
                {STEP_CHOICES_KG.map((kg) => (
                  <button
                    key={kg}
                    type="button"
                    aria-pressed={stepKg === kg}
                    aria-label={`${formatNumber(kg)} kg`}
                    onClick={() => actions.setStep(kg)}
                    className="min-h-11 rounded-lg border border-zinc-700 text-sm text-zinc-200 tabular-nums active:bg-zinc-800 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/10 aria-pressed:text-emerald-300"
                  >
                    {formatNumber(kg)}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}
        <p className="px-3 pt-2 text-xs text-zinc-400">RIR „?“ znamená: nevím, kolik by ještě šlo.</p>
      </div>

      <div className="space-y-2 px-3 pb-3">
        {substitution && (
          <div>
            {substitution.failed ? (
              <p role="alert" className="text-sm text-red-300">
                Seznam cviků se nepodařilo načíst. Náhrada potřebuje připojení.
              </p>
            ) : substitution.catalog === null ? (
              <p role="status" className="text-sm text-zinc-400">
                Načítám cviky…
              </p>
            ) : (
              <select
                aria-label={`Náhrada za ${exercise.name}`}
                className="min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-2 text-base"
                value=""
                onChange={(e) => e.target.value && actions.substitute(e.target.value)}
              >
                <option value="">Vyber náhradní cvik…</option>
                <optgroup label={`Stejná partie (${muscleLabel(exercise.primaryMuscle)})`}>
                  {substitution.catalog
                    .filter((c) => c.primaryMuscle === exercise.primaryMuscle && c.id !== exercise.exerciseId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </optgroup>
                <optgroup label="Ostatní">
                  {substitution.catalog
                    .filter((c) => c.primaryMuscle !== exercise.primaryMuscle)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </optgroup>
              </select>
            )}
          </div>
        )}

        {exercise.skipped ? (
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-zinc-400">Přeskočeno. Série se nezapočítají.</p>
            <button type="button" className={`${textButton} border border-zinc-700 px-3`} onClick={actions.toggleSkipped}>
              <Undo2 aria-hidden className="size-4" />
              Vrátit cvik
            </button>
          </div>
        ) : (
          <>
            {(exercise.previous.length > 0 || goal) && (
              <div className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5 text-sm">
                {exercise.previous.length > 0 && (
                  <>
                    <p className="text-xs text-zinc-400">Minule</p>
                    <p className="font-semibold tabular-nums" data-testid="previous">
                      <SetsLine sets={exercise.previous} />
                    </p>
                  </>
                )}
                {goal && (
                  <>
                    <p className="flex items-center gap-1 self-center text-xs text-emerald-300">
                      <Target aria-hidden className="size-3.5 shrink-0" />
                      Cíl
                    </p>
                    <p className="font-semibold text-emerald-200 tabular-nums" data-testid="goal">
                      <SetsLine sets={goal.sets} changedFrom={exercise.previous} />
                      {goalNote(goal, target) && <span className="ml-2 text-xs font-normal whitespace-nowrap">{goalNote(goal, target)}</span>}
                      <span className="sr-only"> {goalReason(goal, target)}</span>
                    </p>
                  </>
                )}
              </div>
            )}

            <button
              type="button"
              aria-label={`Stroj: ${equipment ?? 'neuvedeno'}`}
              onClick={() => setPickingEquipment(true)}
              className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-left active:bg-zinc-800"
            >
              <span className="shrink-0 text-xs text-zinc-400">Stroj</span>
              <span className={`min-w-0 flex-1 truncate ${equipment ? '' : 'text-zinc-400'}`}>{equipment ?? 'Neuvedeno'}</span>
              <ChevronDown aria-hidden className="size-4 shrink-0 text-zinc-400" />
            </button>
            {exercise.equipmentId && exercise.previous.length === 0 && exercise.switchedFromHistory === true && (
              <p className="text-xs text-zinc-400" data-testid="first-time">
                Na tomhle stroji poprvé: minulé hodnoty z jiného stroje se nepočítají.
              </p>
            )}
            {pickingEquipment && (
              <Sheet tall label={`Stroj pro ${exercise.name}`} onClose={() => setPickingEquipment(false)}>
                <div className="flex items-center justify-between gap-3">
                  <h3 className="font-semibold">Stroj pro {exercise.name}</h3>
                  <button type="button" className={textButton} onClick={() => setPickingEquipment(false)}>
                    Zavřít
                  </button>
                </div>
                <EquipmentList
                  exerciseId={exercise.exerciseId}
                  selectedId={exercise.equipmentId ?? null}
                  onSelect={(chosen) => {
                    actions.setEquipment(chosen);
                    setPickingEquipment(false);
                  }}
                />
              </Sheet>
            )}

            {exercise.weightConvention === 'added_load' && !timed && (
              <div role="group" aria-label="Typ zátěže" className="grid grid-cols-2 gap-1">
                {[
                  { assisted: false, text: 'Přidaná zátěž' },
                  { assisted: true, text: 'Dopomoc' },
                ].map((option) => (
                  <button
                    key={option.text}
                    type="button"
                    aria-pressed={exercise.assisted === option.assisted}
                    onClick={() => actions.setAssisted(option.assisted)}
                    className="min-h-11 rounded-lg border border-zinc-700 text-sm text-zinc-200 active:bg-zinc-800 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/10 aria-pressed:text-emerald-300"
                  >
                    {option.text}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1">
              {rows.map(({ set, drop, name, number, canDrop, previous, goal: setGoal }) =>
                set.id === activeId ? (
                  <ActiveSet
                    key={set.id}
                    exercise={exercise}
                    set={set}
                    name={name}
                    drop={drop}
                    canDrop={canDrop}
                    previous={previous}
                    goal={setGoal}
                    stepKg={stepKg}
                    actions={actions}
                    onDone={() => setChosenSetId(null)}
                  />
                ) : (
                  <button
                    key={set.id}
                    type="button"
                    data-testid="set-row"
                    data-completed={set.completed}
                    onClick={() => setChosenSetId(set.id)}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left active:bg-zinc-800"
                  >
                    <span className="sr-only">Upravit, {name}:</span>
                    <span aria-hidden className="flex w-6 shrink-0 justify-center text-sm text-zinc-400 tabular-nums">
                      {set.warmup ? <Flame className="size-4 text-amber-400" /> : drop ? <CornerDownRight className="size-4 text-sky-300" /> : number}
                    </span>
                    {set.weightKg !== null || set.reps !== null || set.durationSeconds != null ? (
                      <span className="flex-1 font-medium tabular-nums">{setValues(set)}</span>
                    ) : (
                      <span className="flex-1 text-sm text-zinc-400 tabular-nums">{previous ? `minule ${setValues(previous)}` : 'nevyplněno'}</span>
                    )}
                    <span className="text-sm text-zinc-400 tabular-nums">{rirText(set)}</span>
                    {set.completed ? (
                      <Check aria-label="hotovo" className="size-5 shrink-0 text-emerald-400" strokeWidth={3} />
                    ) : (
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-zinc-600" />
                    )}
                  </button>
                ),
              )}
            </div>

            {allDone && activeId === null && nextName && (
              <button
                type="button"
                onClick={onNext}
                className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 text-base font-semibold text-zinc-950 active:bg-emerald-400"
              >
                <span className="truncate">Další: {nextName}</span>
                <ChevronRight aria-hidden className="size-5 shrink-0" />
              </button>
            )}

            <div className="-mx-1 flex items-center">
              <button type="button" className={textButton} onClick={() => actions.addSet(false)}>
                <Plus aria-hidden className="size-4" />
                Série
              </button>
              {!timed && (
                <button type="button" className={textButton} onClick={actions.addDropSet} aria-label={`Přidat shazovačku, ${exercise.name}`}>
                  <CornerDownRight aria-hidden className="size-4" />
                  Shazovačka
                </button>
              )}
              <button type="button" className={`${textButton} ml-auto`} onClick={actions.finish} aria-label={`Ukončit cvik ${exercise.name}`}>
                <Flag aria-hidden className="size-4" />
                Ukončit
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

const changedMark = 'rounded bg-emerald-500/25 px-1';

/**
 * Sets in the short form, "25×8 · 27,5×8": the unit is on the weight field right below. With
 * `changedFrom`, the numbers that differ from the set at the same place there are marked.
 */
function SetsLine({ sets, changedFrom }: { sets: readonly PreviousSet[]; changedFrom?: readonly PreviousSet[] }) {
  const assisted = sets.some((s) => (s.weightKg ?? 0) < 0);
  return (
    <>
      {sets.map((set, index) => {
        const now = compactSet(set);
        const before = changedFrom?.[index] ? compactSet(changedFrom[index]) : null;
        return (
          <span key={index} className="whitespace-nowrap">
            {index > 0 && ' · '}
            {now.weight !== null && (
              <>
                <span className={before && before.weight !== now.weight ? changedMark : undefined}>{now.weight}</span>×
              </>
            )}
            <span className={before && before.amount !== now.amount ? changedMark : undefined}>{now.amount}</span>
          </span>
        );
      })}
      {assisted && ' dopomoc'}
    </>
  );
}

interface ActiveSetProps {
  exercise: DraftExercise;
  set: DraftSet;
  name: string;
  drop: boolean;
  canDrop: boolean;
  previous: PreviousSet | null;
  /** What to aim for in this set today; null for a warm-up, a drop, or without numbers from last time. */
  goal: PreviousSet | null;
  stepKg: number;
  actions: ExerciseActions;
  /** The set was ticked off or its edit closed: hand the focus back to the next open set. */
  onDone: () => void;
}

/** The one set being logged: thumb-sized steppers, RIR on one tap, one big button to tick it off. */
function ActiveSet({ exercise, set, name, drop, canDrop, previous, goal, stepKg: step, actions, onDone }: ActiveSetProps) {
  // The stepper moves by the same step the goal adds; any other value can be typed.
  const completable = canComplete(exercise, set);
  const timed = isTimed(exercise);

  function bumpSeconds(direction: -1 | 1) {
    const base = set.durationSeconds ?? previous?.durationSeconds ?? exercise.target.repsMin - direction * 5;
    actions.updateSet(set.id, { durationSeconds: Math.min(999, Math.max(1, base + direction * 5)) });
  }

  // Stepping from an empty field starts at last time's value, so one tap means "a bit more than last time".
  function bumpWeight(direction: -1 | 1) {
    const base = set.weightKg ?? previous?.weightKg ?? 0;
    const next = Math.min(999, Math.max(0, Math.round((base + direction * step) * 100) / 100));
    actions.updateSet(set.id, { weightKg: next });
  }

  function bumpReps(direction: -1 | 1) {
    const base = set.reps ?? previous?.reps ?? exercise.target.repsMin - direction;
    actions.updateSet(set.id, { reps: Math.min(500, Math.max(0, base + direction)) });
  }

  return (
    <div data-testid="set-row" data-completed={set.completed} className="space-y-2 rounded-xl border border-zinc-700 bg-zinc-950/60 p-2">
      <div className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
        <p className="font-semibold whitespace-nowrap first-letter:uppercase">{name}</p>
        {goal && !set.completed && (
          <button
            type="button"
            aria-label={`Vyplnit cíl, ${name}`}
            onClick={() =>
              actions.updateSet(set.id, {
                ...(goal.weightKg !== null && { weightKg: Math.abs(goal.weightKg) }),
                ...(timed ? { durationSeconds: goal.durationSeconds ?? null } : { reps: goal.reps }),
              })
            }
            className="flex min-h-11 items-center gap-1 rounded-full border border-emerald-500/40 px-2.5 text-xs whitespace-nowrap text-emerald-200 tabular-nums active:bg-emerald-500/10"
          >
            <Target aria-hidden className="size-3.5" />
            Cíl {setValues(goal)}
          </button>
        )}
        {canDrop && (
          <button
            type="button"
            aria-label={`Shazovačka, ${name}`}
            aria-pressed={drop}
            onClick={() => {
              actions.toggleDropSet(set.id);
              onDone();
            }}
            className="ml-auto flex min-h-11 items-center gap-1 rounded-full border border-zinc-700 px-2.5 text-xs whitespace-nowrap text-zinc-300 aria-pressed:border-sky-400 aria-pressed:bg-sky-500/10 aria-pressed:text-sky-200"
          >
            <CornerDownRight aria-hidden className="size-3.5" />
            {drop ? 'Zrušit shazovačku' : 'Jako shazovačka'}
          </button>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button type="button" className={stepButton} onClick={() => bumpWeight(-1)} aria-label={`Ubrat váhu (${name})`}>
          <Minus aria-hidden className="size-6" />
        </button>
        <div className="relative min-w-0 flex-1">
          <NumberInput
            label={`Váha, ${name}`}
            decimal
            large
            value={set.weightKg}
            parse={parseDecimal}
            placeholder={formatNumber(previous?.weightKg ?? null)}
            onCommit={(weightKg) => actions.updateSet(set.id, { weightKg })}
          />
          <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0.5 text-center text-[11px] text-zinc-400">
            {exercise.assisted ? 'kg dopomoc' : weightHeading[exercise.weightConvention]}
          </span>
        </div>
        <button type="button" className={stepButton} onClick={() => bumpWeight(1)} aria-label={`Přidat váhu (${name})`}>
          <Plus aria-hidden className="size-6" />
        </button>
      </div>

      {timed ? (
        <>
          <div className="flex items-center gap-2">
            <button type="button" className={stepButton} onClick={() => bumpSeconds(-1)} aria-label={`Ubrat čas (${name})`}>
              <Minus aria-hidden className="size-6" />
            </button>
            <div className="relative min-w-0 flex-1">
              <NumberInput
                label={`Čas, ${name}`}
                large
                value={set.durationSeconds ?? null}
                parse={(text) => {
                  const seconds = parseInteger(text, 999);
                  return seconds !== null && seconds > 0 ? seconds : null;
                }}
                placeholder={formatNumber(previous?.durationSeconds ?? null)}
                onCommit={(durationSeconds) => actions.updateSet(set.id, { durationSeconds })}
              />
              <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0.5 text-center text-[11px] text-zinc-400">
                sekundy
              </span>
            </div>
            <button type="button" className={stepButton} onClick={() => bumpSeconds(1)} aria-label={`Přidat čas (${name})`}>
              <Plus aria-hidden className="size-6" />
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-2">
          <button type="button" className={stepButton} onClick={() => bumpReps(-1)} aria-label={`Ubrat opakování (${name})`}>
            <Minus aria-hidden className="size-6" />
          </button>
          <div className="relative min-w-0 flex-1">
            <NumberInput
              label={`Opakování, ${name}`}
              large
              value={set.reps}
              parse={(text) => parseInteger(text, 500)}
              placeholder={formatNumber(previous?.reps ?? null)}
              onCommit={(reps) => actions.updateSet(set.id, { reps })}
            />
            <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0.5 text-center text-[11px] text-zinc-400">
              opakování
            </span>
          </div>
          <button type="button" className={stepButton} onClick={() => bumpReps(1)} aria-label={`Přidat opakování (${name})`}>
            <Plus aria-hidden className="size-6" />
          </button>
        </div>
      )}

      {!timed && (
        <div role="group" aria-label={`RIR, ${name}`} className="flex items-center gap-1">
          <span aria-hidden className="w-8 shrink-0 text-xs text-zinc-400">
            RIR
          </span>
          {[...rirChoices, null].map((value) => {
            const pressed = value === null ? set.rirUnknown === true : set.rir === value && set.rirUnknown !== true;
            return (
              <button
                key={value ?? '?'}
                type="button"
                aria-pressed={pressed}
                title={value === null ? 'Nevím, kolik by ještě šlo' : undefined}
                onClick={() =>
                  actions.updateSet(set.id, pressed ? { rir: null, rirUnknown: false } : { rir: value, rirUnknown: value === null })
                }
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-700 text-base tabular-nums text-zinc-200 active:bg-zinc-800 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/15 aria-pressed:text-emerald-200"
              >
                {value ?? '?'}
              </button>
            );
          })}
        </div>
      )}
      {set.rir !== null && set.rir > 5 && <p className="text-xs text-zinc-400">Zapsáno RIR {set.rir}.</p>}

      <div className="flex gap-2">
        <button
          type="button"
          aria-label={`Hotovo, ${name}`}
          aria-pressed={set.completed}
          disabled={!set.completed && !completable}
          onClick={() => {
            actions.toggleSet(set.id);
            onDone();
          }}
          className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 text-base font-semibold text-zinc-950 active:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-400 aria-pressed:border aria-pressed:border-zinc-700 aria-pressed:bg-transparent aria-pressed:text-zinc-200"
        >
          {set.completed ? (
            <>
              <Undo2 aria-hidden className="size-5" />
              Vrátit jako nehotovou
            </>
          ) : completable ? (
            <>
              <Check aria-hidden className="size-6" strokeWidth={3} />
              Hotovo
            </>
          ) : (
            timed ? 'Vyplň čas' : 'Vyplň váhu a opakování'
          )}
        </button>
        {set.completed && (
          <button
            type="button"
            onClick={onDone}
            className="flex min-h-14 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-3 text-base font-semibold text-zinc-950 active:bg-emerald-400"
          >
            <Check aria-hidden className="size-6" strokeWidth={3} />
            Uložit úpravu
          </button>
        )}
      </div>
    </div>
  );
}
