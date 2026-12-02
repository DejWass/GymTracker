import { ChevronDown, ChevronLeft, Plus, Trash2, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { ConfirmDialog, Sheet } from '../../ui/ConfirmDialog';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { EquipmentList } from '../equipment/EquipmentList';
import { searchKey } from '../equipment/order';
import { linkEquipment, listEquipment, unlinkEquipment } from '../equipment/repository';
import type { Equipment } from '../equipment/types';
import { conventionLabel, muscleLabel, MUSCLES } from '../plans/format';
import { sessionRepository } from '../workout/session-repository';
import type { CatalogExercise } from '../workout/types';
import { NewExerciseForm } from './NewExerciseForm';
import { ExerciseError, removeExercise, updateExercise } from './repository';

const textButton = 'flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-zinc-300 active:bg-zinc-800 disabled:text-zinc-600';

const failureText = (error: unknown, fallback: string) => {
  if (!(error instanceof ExerciseError)) return fallback;
  if (error.reason === 'duplicate') return 'Cvik s tímhle názvem už v katalogu je.';
  if (error.reason === 'used') return 'Cvik je v něčím plánu nebo v zapsaném tréninku, smazat nejde. Přejmenovat ho můžeš.';
  if (error.reason === 'denied') return 'Tenhle cvik upravit nemůžeš.';
  return fallback;
};

/** The whole catalog: built-in exercises to look at, own ones to manage, and the machines each is done on. */
export function ExercisesPage() {
  const userId = useUserId();
  const data = useAsync(userId, async () => {
    const [catalog, machines] = await Promise.all([sessionRepository.getCatalog(), listEquipment(userId)]);
    return { catalog, machines };
  });
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <Screen nav>
      <header className="pb-3">
        <Link to="/nastaveni" className="-ml-2 flex min-h-11 w-fit items-center gap-0.5 pr-2 text-sm text-zinc-300">
          <ChevronLeft aria-hidden className="size-5" />
          Nastavení
        </Link>
        <h1 className="text-2xl font-bold">Cviky</h1>
        <p className="text-sm text-zinc-400">
          Katalog je společný. Vlastní cvik uvidí i ostatní; upravit nebo smazat ho může jen ten, kdo ho přidal.
        </p>
      </header>

      {data.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Načítám cviky…
        </p>
      )}
      {data.status === 'error' && (
        <div className="space-y-3">
          <ErrorNote>Cviky se nepodařilo načíst. Potřebuje připojení k internetu.</ErrorNote>
          <Button variant="ghost" onClick={data.reload}>
            Zkusit znovu
          </Button>
        </div>
      )}

      {data.status === 'ready' &&
        (() => {
          const wanted = searchKey(query);
          const shown = data.data.catalog.filter((c) => wanted === '' || searchKey(`${c.name} ${muscleLabel(c.primaryMuscle)}`).includes(wanted));
          return (
            <div className="space-y-2">
              <div className="flex gap-2">
                <input
                  aria-label="Hledat cvik"
                  placeholder="Hledat cvik nebo partii"
                  autoComplete="off"
                  enterKeyHint="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="min-h-12 w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 placeholder:text-zinc-400"
                />
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 font-semibold text-zinc-950 active:bg-emerald-400"
                >
                  <Plus aria-hidden className="size-5" />
                  Nový cvik
                </button>
              </div>
              {shown.length === 0 && <p className="py-3 text-sm text-zinc-400">Takový cvik v katalogu není.</p>}

              {MUSCLES.filter((muscle) => shown.some((c) => c.primaryMuscle === muscle)).map((muscle) => (
                <section key={muscle} aria-label={muscleLabel(muscle)}>
                  <h2 className="pt-2 pb-1 text-xs font-semibold text-zinc-400 first-letter:uppercase">{muscleLabel(muscle)}</h2>
                  <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
                    {shown
                      .filter((c) => c.primaryMuscle === muscle)
                      .map((exercise) => (
                        <li key={exercise.id}>
                          <ExerciseItem
                            exercise={exercise}
                            mine={exercise.createdBy === userId}
                            machines={data.data.machines}
                            open={openId === exercise.id}
                            onToggle={() => setOpenId(openId === exercise.id ? null : exercise.id)}
                            onChanged={data.reload}
                          />
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          );
        })()}

      {adding && (
        <Sheet tall label="Nový cvik" onClose={() => setAdding(false)}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Nový cvik</h2>
            <button type="button" className={textButton} onClick={() => setAdding(false)}>
              Zavřít
            </button>
          </div>
          <NewExerciseForm
            initialName={query.trim()}
            onCreated={(created) => {
              setAdding(false);
              setQuery('');
              setOpenId(created.id);
              data.reload();
            }}
          />
        </Sheet>
      )}
    </Screen>
  );
}

interface ItemProps {
  exercise: CatalogExercise;
  mine: boolean;
  machines: Equipment[];
  open: boolean;
  onToggle: () => void;
  onChanged: () => void;
}

function ExerciseItem({ exercise, mine, machines, open, onToggle, onChanged }: ItemProps) {
  const userId = useUserId();
  const [name, setName] = useState(exercise.name);
  const [muscle, setMuscle] = useState(exercise.primaryMuscle);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const linked = machines.flatMap((m) => {
    const link = m.links.find((l) => l.exerciseId === exercise.id);
    return link ? [{ machine: m, mine: link.mine }] : [];
  });

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      onChanged();
    } catch (cause) {
      console.error(cause);
      setError(failureText(cause, failure));
    }
    setBusy(false);
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void run(() => updateExercise(exercise.id, { name, primaryMuscle: muscle }), 'Cvik se nepodařilo uložit.');
  }

  return (
    <section aria-label={exercise.name}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center gap-2 px-3 py-1.5 text-left active:bg-zinc-800">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{exercise.name}</span>
          <span className="block truncate text-xs text-zinc-400">
            {conventionLabel(exercise.weightConvention)}
            {exercise.trackingType === 'duration' && ' · na čas'}
            {exercise.createdBy && ' · vlastní'}
            {linked.length > 0 && ` · stroje: ${linked.length}`}
          </span>
        </span>
        <ChevronDown aria-hidden className={`size-5 shrink-0 text-zinc-400 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3 px-3 pb-3">
          <ErrorNote>{error}</ErrorNote>

          {mine ? (
            <form onSubmit={save} className="space-y-2">
              <label className="block">
                <span className="block pb-1 text-xs text-zinc-400">Název</span>
                <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-base" />
              </label>
              <label className="block">
                <span className="block pb-1 text-xs text-zinc-400">Hlavní partie</span>
                <select value={muscle} onChange={(e) => setMuscle(e.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-base">
                  {MUSCLES.map((key) => (
                    <option key={key} value={key}>
                      {muscleLabel(key)}
                    </option>
                  ))}
                </select>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={busy || name.trim() === '' || (name.trim() === exercise.name && muscle === exercise.primaryMuscle)}
                  className="min-h-11 rounded-lg border border-zinc-700 px-4 text-sm font-semibold active:bg-zinc-800 disabled:border-zinc-800 disabled:text-zinc-600"
                >
                  Uložit změny
                </button>
                <button type="button" className={`${textButton} ml-auto text-red-300`} onClick={() => setDeleting(true)}>
                  <Trash2 aria-hidden className="size-4" />
                  Smazat cvik
                </button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-zinc-400">
              {exercise.createdBy ? 'Tenhle cvik přidal jiný člen, upravit ho může jen on.' : 'Vestavěný cvik, nejde upravit ani smazat.'}
            </p>
          )}

          <div>
            <p className="pb-1 text-xs text-zinc-400">Stroje pro tento cvik (ve výběru při tréninku se nabídnou první)</p>
            {linked.length === 0 && <p className="text-sm text-zinc-400">Zatím žádné.</p>}
            <ul aria-label={`Stroje pro ${exercise.name}`} className="divide-y divide-zinc-800">
              {linked.map(({ machine, mine: ownLink }) => (
                <li key={machine.id} className="flex min-h-11 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{machine.name}</span>
                  {ownLink && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Odebrat stroj ${machine.name} od cviku ${exercise.name}`}
                      onClick={() => void run(() => unlinkEquipment(exercise.id, machine.id), 'Stroj se nepodařilo odebrat.')}
                      className="flex size-11 items-center justify-center rounded-lg text-zinc-400 active:bg-zinc-800"
                    >
                      <X aria-hidden className="size-5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            <button type="button" className={`${textButton} -ml-2`} onClick={() => setLinking(true)}>
              <Plus aria-hidden className="size-4" />
              Přidat stroj
            </button>
          </div>
        </div>
      )}

      {linking && (
        <Sheet tall label={`Stroj pro ${exercise.name}`} onClose={() => setLinking(false)}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Stroj pro {exercise.name}</h2>
            <button type="button" className={textButton} onClick={() => setLinking(false)}>
              Zavřít
            </button>
          </div>
          <EquipmentList
            onSelect={(chosen) => {
              setLinking(false);
              if (chosen) void run(() => linkEquipment(userId, exercise.id, chosen.id), 'Stroj se nepodařilo přidat k cviku.');
            }}
          />
        </Sheet>
      )}
      {deleting && (
        <ConfirmDialog label="Smazat cvik" onCancel={() => setDeleting(false)}>
          <p>Smazat cvik „{exercise.name}“ z katalogu pro všechny? Jde to jen u cviku, který není v žádném plánu ani v zapsaném tréninku.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setDeleting(false)}>
              Zpět
            </Button>
            <Button
              disabled={busy}
              className="bg-red-500 text-white active:bg-red-400"
              onClick={() => {
                setDeleting(false);
                void run(() => removeExercise(exercise.id), 'Cvik se nepodařilo smazat.');
              }}
            >
              Smazat
            </Button>
          </div>
        </ConfirmDialog>
      )}
    </section>
  );
}
