import { useState, type FormEvent } from 'react';
import { Button, ErrorNote, Field } from '../../ui/controls';
import { useUserId } from '../auth/auth-context';
import { conventionLabel, CONVENTIONS, muscleLabel, MUSCLES } from '../plans/format';
import type { TrackingType, WeightConvention } from '../plans/types';
import type { CatalogExercise } from '../workout/types';
import { addExercise, ExerciseError } from './repository';

const select = 'min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100';

/** Adds an exercise to the shared catalog. How the weight is counted is fixed from then on. */
export function NewExerciseForm({ initialName = '', onCreated }: { initialName?: string; onCreated: (exercise: CatalogExercise) => void }) {
  const userId = useUserId();
  const [name, setName] = useState(initialName);
  const [muscle, setMuscle] = useState<string>('');
  const [convention, setConvention] = useState<WeightConvention>('machine');
  const [tracking, setTracking] = useState<TrackingType>('reps');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await addExercise(userId, { name, primaryMuscle: muscle, weightConvention: convention, trackingType: tracking }));
    } catch (cause) {
      console.error(cause);
      setError(
        cause instanceof ExerciseError && cause.reason === 'duplicate'
          ? 'Cvik s tímhle názvem už v katalogu je.'
          : 'Cvik se nepodařilo přidat. Potřebuje připojení k internetu.',
      );
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <Field id="exercise-name" label="Název cviku" maxLength={80} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      <div>
        <label htmlFor="exercise-muscle" className="mb-1 block text-sm font-medium text-zinc-300">
          Hlavní partie
        </label>
        <select id="exercise-muscle" className={select} value={muscle} onChange={(e) => setMuscle(e.target.value)}>
          <option value="">Vyber partii…</option>
          {MUSCLES.map((key) => (
            <option key={key} value={key}>
              {muscleLabel(key)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="exercise-convention" className="mb-1 block text-sm font-medium text-zinc-300">
          Jak se počítá váha
        </label>
        <select id="exercise-convention" className={select} value={convention} onChange={(e) => setConvention(e.target.value as WeightConvention)}>
          {CONVENTIONS.map((key) => (
            <option key={key} value={key}>
              {conventionLabel(key)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="exercise-tracking" className="mb-1 block text-sm font-medium text-zinc-300">
          Co se u série měří
        </label>
        <select id="exercise-tracking" className={select} value={tracking} onChange={(e) => setTracking(e.target.value as TrackingType)}>
          <option value="reps">opakování</option>
          <option value="duration">čas (výdrž v sekundách)</option>
        </select>
        <p className="mt-1 text-xs text-zinc-400">Způsob počítání váhy ani měření po přidání změnit nejde, zápisy by přestaly být srovnatelné.</p>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" disabled={busy || name.trim() === '' || muscle === ''}>
        {busy ? 'Přidávám…' : 'Přidat cvik'}
      </Button>
    </form>
  );
}
