import { useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, Clock, CornerDownRight, Dumbbell, Flame, Flag, Lightbulb, Minus, Plus, Repeat, SkipForward, Undo2 } from 'lucide-react';
import { formatNumber, parseDecimal, parseInteger } from '../../lib/numbers';
import { NumberInput } from '../../ui/NumberInput';
import { RirSelect } from '../../ui/RirSelect';
import { muscleLabel } from '../plans/format';
import type { WeightConvention } from '../plans/types';
import { canComplete, isWorkingSet, previousFor } from './draft';
import { formatPreviousSets } from './format';
import type { CatalogExercise, DraftExercise, DraftSet } from './types';

const weightHeading: Record<WeightConvention, string> = {
  per_hand: 'kg / ruka',
  total: 'kg celkem',
  machine: 'kg stroj',
  added_load: 'kg',
};

const smallButton =
  'flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 px-2 text-sm text-zinc-200 active:bg-zinc-800 disabled:opacity-40';

export interface ExerciseActions {
  updateSet: (setId: string, patch: Partial<Pick<DraftSet, 'weightKg' | 'reps' | 'rir' | 'rirUnknown'>>) => void;
  toggleSet: (setId: string) => void;
  addSet: (warmup: boolean) => void;
  removeLastSet: () => void;
  removeWarmup: () => void;
  toggleSkipped: () => void;
  postpone: () => void;
  setAssisted: (assisted: boolean) => void;
  setEquipment: (equipment: string | null) => void;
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
  pairedWithNext: boolean;
  canPostpone: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Catalog while the substitution picker is open for this exercise, otherwise null. */
  substitution: { catalog: CatalogExercise[] | null; failed: boolean } | null;
  actions: ExerciseActions;
}

export function ExerciseCard({ exercise, pairedWithNext, canPostpone, canMoveUp, canMoveDown, substitution, actions }: Props) {
  const { target } = exercise;
  const previousLine = formatPreviousSets(exercise.previous);
  const working = exercise.sets.filter(isWorkingSet);
  const warmups = exercise.sets.filter((s) => s.warmup).length;
  const doneCount = working.filter((s) => s.completed).length;
  const allDone = !exercise.skipped && working.length > 0 && doneCount === working.length;
  let workingNumber = 0;
  let dropNumber = 0;
  const previousEquipment = exercise.previous.find((p) => p.equipment)?.equipment ?? null;
  const equipment = exercise.equipment ?? null;
  // What was used before stays on offer even when the catalog does not list it.
  const equipmentOptions = [...new Set([...(exercise.equipmentOptions ?? []), previousEquipment, equipment].filter((o): o is string => !!o))];
  const [customEquipment, setCustomEquipment] = useState(false);

  if (exercise.closed) {
    const doneSets = exercise.sets.filter((s) => s.completed && isWorkingSet(s));
    return (
      <section
        id={`exercise-${exercise.key}`}
        aria-label={exercise.name}
        className="scroll-mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="leading-snug font-semibold text-zinc-300">{exercise.name}</h2>
            <p className="text-sm text-zinc-400 tabular-nums" data-testid="closed-summary">
              {exercise.skipped ? 'Přeskočeno' : `Ukončeno · ${formatPreviousSets(doneSets)}`}
            </p>
          </div>
          <button type="button" className={`${smallButton} shrink-0 px-3`} onClick={actions.reopen} aria-label={`Otevřít cvik ${exercise.name}`}>
            <ChevronDown aria-hidden className="size-4" />
            Otevřít
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      id={`exercise-${exercise.key}`}
      aria-label={exercise.name}
      className={`scroll-mt-4 rounded-2xl border bg-zinc-900 p-3 ${allDone ? 'border-emerald-500/40' : 'border-zinc-800'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg leading-snug font-semibold">{exercise.name}</h2>
          <p className="text-sm text-zinc-400">
            {target.sets} série · {target.repsMin}–{target.repsMax} opakování · {target.rirMin}–{target.rirMax} RIR
          </p>
          <p className="text-xs text-zinc-500">
            {muscleLabel(exercise.primaryMuscle)}
            {pairedWithNext && ' · superset s dalším'}
            {exercise.substitutedFrom && ' · náhrada'}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <Dumbbell aria-hidden className={`size-6 ${allDone ? 'text-emerald-400' : 'text-zinc-500'}`} />
          {!exercise.skipped && (
            <p className="text-xs text-zinc-400 tabular-nums" data-testid="exercise-progress">
              {doneCount}/{working.length} sérií
            </p>
          )}
        </div>
      </div>

      {previousLine && !exercise.skipped && (
        <div className="mt-2 rounded-xl bg-zinc-800/60 px-3 py-2" data-testid="previous">
          <p className="text-xs text-zinc-400">Minulý trénink{previousEquipment ? ` · ${previousEquipment}` : ''}</p>
          <p className="font-semibold tabular-nums">{previousLine}</p>
        </div>
      )}
      {exercise.suggestion && !exercise.skipped && (
        <p className="mt-2 flex items-start gap-2 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200" data-testid="suggestion">
          <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0" />
          <span>
            Minule všechny série na horní hranici.{' '}
            {exercise.suggestion.kind === 'increase'
              ? `Zkus přidat ${formatNumber(exercise.suggestion.byKg)} kg.`
              : `Zkus ubrat ${formatNumber(exercise.suggestion.byKg)} kg dopomoci.`}
          </span>
        </p>
      )}

      <div className="mt-2 grid grid-cols-3 gap-1">
        <button
          type="button"
          className={smallButton}
          disabled={!canPostpone}
          onClick={actions.postpone}
          aria-label={`Odložit cvik ${exercise.name} na později`}
        >
          <Clock aria-hidden className="size-4" />
          Později
        </button>
        <button type="button" className={smallButton} onClick={actions.openSubstitution} aria-label={`Nahradit cvik ${exercise.name}`}>
          <Repeat aria-hidden className="size-4" />
          Nahradit
        </button>
        <button type="button" className={smallButton} onClick={actions.toggleSkipped} aria-pressed={exercise.skipped} aria-label={`Přeskočit cvik ${exercise.name}`}>
          {exercise.skipped ? <Undo2 aria-hidden className="size-4" /> : <SkipForward aria-hidden className="size-4" />}
          {exercise.skipped ? 'Vrátit' : 'Přeskočit'}
        </button>
        <button type="button" className={smallButton} disabled={!canMoveUp} onClick={() => actions.move(-1)} aria-label={`Posunout cvik ${exercise.name} nahoru`}>
          <ArrowUp aria-hidden className="size-4" />
          Nahoru
        </button>
        <button type="button" className={smallButton} disabled={!canMoveDown} onClick={() => actions.move(1)} aria-label={`Posunout cvik ${exercise.name} dolů`}>
          <ArrowDown aria-hidden className="size-4" />
          Dolů
        </button>
        <button type="button" className={smallButton} onClick={actions.finish} aria-label={`Ukončit cvik ${exercise.name}`}>
          <Flag aria-hidden className="size-4" />
          Ukončit
        </button>
      </div>

      {substitution && (
        <div className="mt-2">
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
        <p className="mt-2 text-sm text-zinc-400">Přeskočeno. Série se nezapočítají.</p>
      ) : (
        <>
          {exercise.weightConvention === 'added_load' && (
            <div role="group" aria-label="Typ zátěže" className="mt-2 grid grid-cols-2 gap-1">
              {[
                { assisted: false, text: 'Přidaná zátěž' },
                { assisted: true, text: 'Dopomoc' },
              ].map((option) => (
                <button
                  key={option.text}
                  type="button"
                  aria-pressed={exercise.assisted === option.assisted}
                  onClick={() => actions.setAssisted(option.assisted)}
                  className={`${smallButton} aria-pressed:border-emerald-400 aria-pressed:text-emerald-300`}
                >
                  {option.text}
                </button>
              ))}
            </div>
          )}

          <div className="mt-2 flex items-center gap-2">
            <label htmlFor={`equipment-${exercise.key}`} className="shrink-0 text-xs text-zinc-400">
              Stroj
            </label>
            {customEquipment ? (
              <input
                id={`equipment-${exercise.key}`}
                type="text"
                maxLength={80}
                autoFocus
                enterKeyHint="done"
                placeholder="Název stroje"
                defaultValue={equipment ?? ''}
                onBlur={(e) => {
                  actions.setEquipment(e.target.value);
                  setCustomEquipment(false);
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="min-h-11 w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 px-2 text-base"
              />
            ) : (
              <select
                id={`equipment-${exercise.key}`}
                value={equipment ?? ''}
                onChange={(e) => {
                  if (e.target.value === '__custom') setCustomEquipment(true);
                  else actions.setEquipment(e.target.value || null);
                }}
                className="min-h-11 w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 px-2 text-base"
              >
                <option value="">Neuvedeno</option>
                {equipmentOptions.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
                <option value="__custom">Jiný…</option>
              </select>
            )}
          </div>

          <div className="mt-3 grid grid-cols-[1.75rem_1fr_1fr_3.25rem_3rem] items-center gap-x-1.5 gap-y-1.5">
            <span className="text-xs text-zinc-500">Série</span>
            <span className="text-center text-xs text-zinc-500">
              {exercise.assisted ? 'kg dopomoc' : weightHeading[exercise.weightConvention]}
            </span>
            <span className="text-center text-xs text-zinc-500">Opak.</span>
            <span className="text-center text-xs text-zinc-500">RIR</span>
            <span className="text-center text-xs text-zinc-500">Hotovo</span>

            {exercise.sets.map((set, index) => {
              const drop = set.dropSet === true;
              const name = set.warmup ? 'zahřívací série' : drop ? `shazovačka ${++dropNumber}` : `série ${++workingNumber}`;
              // A drop continues a working set, so the first working set cannot become one.
              const canDrop = !set.warmup && (drop || exercise.sets.slice(0, index).some(isWorkingSet));
              const previous = previousFor(exercise, set.id);
              return (
                <div key={set.id} className="contents" data-testid="set-row">
                  {canDrop ? (
                    <button
                      type="button"
                      aria-label={`Shazovačka, ${name}`}
                      aria-pressed={drop}
                      onClick={() => actions.toggleDropSet(set.id)}
                      className="flex min-h-12 items-center justify-center rounded-lg text-sm text-zinc-400 tabular-nums underline decoration-dotted underline-offset-4 aria-pressed:text-sky-300 aria-pressed:no-underline"
                    >
                      {drop ? <CornerDownRight aria-hidden className="size-4" /> : workingNumber}
                    </button>
                  ) : (
                    <span className="flex justify-center text-sm text-zinc-400 tabular-nums">
                      {set.warmup ? <Flame aria-label="Zahřívací" className="size-4 text-amber-400" /> : workingNumber}
                    </span>
                  )}
                  <NumberInput
                    label={`Váha, ${name}`}
                    decimal
                    value={set.weightKg}
                    parse={parseDecimal}
                    placeholder={formatNumber(previous?.weightKg ?? null)}
                    onCommit={(weightKg) => actions.updateSet(set.id, { weightKg })}
                  />
                  <NumberInput
                    label={`Opakování, ${name}`}
                    value={set.reps}
                    parse={(text) => parseInteger(text, 500)}
                    placeholder={formatNumber(previous?.reps ?? null)}
                    onCommit={(reps) => actions.updateSet(set.id, { reps })}
                  />
                  <RirSelect
                    label={`RIR, ${name}`}
                    rir={set.rir}
                    unknown={set.rirUnknown === true}
                    onCommit={(value) => actions.updateSet(set.id, value)}
                  />
                  <button
                    type="button"
                    aria-label={`Hotovo, ${name}`}
                    aria-pressed={set.completed}
                    disabled={!set.completed && !canComplete(exercise, set)}
                    onClick={() => actions.toggleSet(set.id)}
                    className="mx-auto flex size-12 items-center justify-center rounded-full border-2 border-zinc-600 text-transparent disabled:opacity-40 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500 aria-pressed:text-zinc-950"
                  >
                    <Check aria-hidden className="size-6" strokeWidth={3} />
                  </button>
                </div>
              );
            })}
          </div>

          <p className="mt-1.5 text-xs text-zinc-500">
            RIR „?“ = nevím, kolik by ještě šlo. Klepnutím na číslo série z ní uděláš shazovačku.
          </p>

          <div className="mt-3 grid grid-cols-2 gap-1">
            <button type="button" className={smallButton} onClick={() => actions.addSet(false)}>
              <Plus aria-hidden className="size-4" />
              Série
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={exercise.sets.filter((s) => !s.warmup).length <= 1}
              onClick={actions.removeLastSet}
              aria-label={`Odebrat poslední sérii, ${exercise.name}`}
            >
              <Minus aria-hidden className="size-4" />
              Série
            </button>
            <button type="button" className={smallButton} onClick={() => actions.addSet(true)} aria-label={`Přidat zahřívací sérii, ${exercise.name}`}>
              <Plus aria-hidden className="size-4" />
              Zahřívací
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={warmups === 0}
              onClick={actions.removeWarmup}
              aria-label={`Odebrat zahřívací sérii, ${exercise.name}`}
            >
              <Minus aria-hidden className="size-4" />
              Zahřívací
            </button>
            <button type="button" className={`${smallButton} col-span-2`} onClick={actions.addDropSet} aria-label={`Přidat shazovačku, ${exercise.name}`}>
              <CornerDownRight aria-hidden className="size-4" />
              Shazovačka
            </button>
          </div>
        </>
      )}
    </section>
  );
}
