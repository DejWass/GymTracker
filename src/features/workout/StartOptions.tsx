import { useState } from 'react';
import { AREAS, areaOf, type AreaKey } from '../plans/areas';
import type { PlanDay } from '../plans/types';
import type { StartAdjustment } from './draft';
import type { CatalogExercise } from './types';

interface Props {
  day: PlanDay;
  /** null while loading or when unavailable (offline without a cached catalog): only skipping is offered. */
  catalog: CatalogExercise[] | null;
  onChange: (adjustments: Map<string, StartAdjustment>) => void;
}

const SKIP = '';

/**
 * "My legs hurt today": pick body areas to leave out. Every affected exercise is skipped by
 * default, or replaced with an exercise for another area that is not in today's workout.
 */
export function StartOptions({ day, catalog, onChange }: Props) {
  const [excluded, setExcluded] = useState<ReadonlySet<AreaKey>>(new Set());
  const [choices, setChoices] = useState<Readonly<Record<string, string>>>({});

  const isExcluded = (muscle: string, areas: ReadonlySet<AreaKey>) => {
    const area = areaOf(muscle);
    return area !== null && areas.has(area);
  };
  const presentAreas = AREAS.filter((area) => day.exercises.some((e) => areaOf(e.primaryMuscle) === area.key));
  const affected = day.exercises.filter((e) => isExcluded(e.primaryMuscle, excluded));
  const inDay = new Set(day.exercises.map((e) => e.exerciseId));
  const replacements = (catalog ?? []).filter((c) => !inDay.has(c.id) && !isExcluded(c.primaryMuscle, excluded));

  function publish(areas: ReadonlySet<AreaKey>, picked: Readonly<Record<string, string>>) {
    const adjustments = new Map<string, StartAdjustment>();
    for (const exercise of day.exercises) {
      if (!isExcluded(exercise.primaryMuscle, areas)) continue;
      const replacement = (catalog ?? []).find((c) => c.id === picked[exercise.id] && !isExcluded(c.primaryMuscle, areas));
      adjustments.set(exercise.id, replacement ? { kind: 'replace', exercise: replacement } : { kind: 'skip' });
    }
    onChange(adjustments);
  }

  function toggleArea(key: AreaKey) {
    const next = new Set(excluded);
    if (!next.delete(key)) next.add(key);
    setExcluded(next);
    publish(next, choices);
  }

  function choose(planExerciseId: string, value: string) {
    const next = { ...choices, [planExerciseId]: value };
    setChoices(next);
    publish(excluded, next);
  }

  return (
    <div className="space-y-2 rounded-2xl bg-zinc-900 p-3">
      <p className="text-sm text-zinc-300">Co chceš dnes vynechat?</p>
      <div role="group" aria-label="Vynechat partie" className="grid grid-cols-3 gap-1">
        {presentAreas.map((area) => (
          <button
            key={area.key}
            type="button"
            aria-pressed={excluded.has(area.key)}
            onClick={() => toggleArea(area.key)}
            className="min-h-11 rounded-lg border border-zinc-700 text-sm aria-pressed:border-amber-400 aria-pressed:bg-amber-500/15 aria-pressed:text-amber-200"
          >
            {area.label}
          </button>
        ))}
      </div>

      {affected.length > 0 && (
        <ul className="space-y-2 pt-1">
          {affected.map((exercise) => (
            <li key={exercise.id}>
              <label htmlFor={`instead-${exercise.id}`} className="block text-sm font-medium">
                {exercise.name}
              </label>
              <select
                id={`instead-${exercise.id}`}
                className="mt-1 min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-2 text-base"
                value={replacements.some((r) => r.id === choices[exercise.id]) ? choices[exercise.id] : SKIP}
                onChange={(e) => choose(exercise.id, e.target.value)}
              >
                <option value={SKIP}>Přeskočit</option>
                {replacements.map((r) => (
                  <option key={r.id} value={r.id}>
                    Místo toho: {r.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
          {catalog === null && (
            <li className="text-xs text-zinc-400">Náhradní cviky se nepodařilo načíst, jde jen přeskočit.</li>
          )}
        </ul>
      )}
    </div>
  );
}
