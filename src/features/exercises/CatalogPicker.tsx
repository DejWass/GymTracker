import { Plus } from 'lucide-react';
import { useState } from 'react';
import { searchKey } from '../equipment/order';
import { muscleLabel } from '../plans/format';
import type { CatalogExercise } from '../workout/types';
import { NewExerciseForm } from './NewExerciseForm';

interface PickerProps {
  catalog: CatalogExercise[];
  onPick: (exercise: CatalogExercise) => void;
  onCreated: (exercise: CatalogExercise) => void;
}

/** The shared catalog by body area, with search and a way to add an own exercise on the spot. */
export function CatalogPicker({ catalog, onPick, onCreated }: PickerProps) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const wanted = searchKey(query);
  const shown = catalog.filter((c) => wanted === '' || searchKey(`${c.name} ${muscleLabel(c.primaryMuscle)}`).includes(wanted));
  const muscles = [...new Set(shown.map((c) => c.primaryMuscle))].sort((a, b) => muscleLabel(a).localeCompare(muscleLabel(b), 'cs'));

  if (creating) {
    return (
      <NewExerciseForm
        initialName={query.trim()}
        onCreated={(exercise) => {
          onCreated(exercise);
          onPick(exercise);
        }}
      />
    );
  }

  return (
    <div className="space-y-2">
      <input
        aria-label="Hledat cvik"
        placeholder="Hledat cvik nebo partii"
        autoComplete="off"
        enterKeyHint="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className="min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 placeholder:text-zinc-400"
      />
      {shown.length === 0 && <p className="py-3 text-sm text-zinc-400">Takový cvik v katalogu není.</p>}
      <button type="button" onClick={() => setCreating(true)} className="flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm text-emerald-300 active:bg-zinc-800">
        <Plus aria-hidden className="size-4" />
        Nový vlastní cvik
      </button>
      {muscles.map((muscle) => (
        <section key={muscle} aria-label={muscleLabel(muscle)}>
          <h3 className="pt-2 pb-1 text-xs font-semibold text-zinc-400 first-letter:uppercase">{muscleLabel(muscle)}</h3>
          <ul className="divide-y divide-zinc-800">
            {shown
              .filter((c) => c.primaryMuscle === muscle)
              .map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onPick(c)} className="flex min-h-12 w-full items-center rounded-lg px-1 text-left active:bg-zinc-800">
                    {c.name}
                  </button>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
