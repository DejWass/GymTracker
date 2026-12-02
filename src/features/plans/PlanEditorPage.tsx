import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronDown, ChevronLeft, Link2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { ConfirmDialog, Sheet } from '../../ui/ConfirmDialog';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { Stepper } from '../../ui/Stepper';
import { useUserId } from '../auth/auth-context';
import { searchKey } from '../equipment/order';
import { NewExerciseForm } from '../exercises/NewExerciseForm';
import { sessionRepository } from '../workout/session-repository';
import type { CatalogExercise } from '../workout/types';
import { muscleLabel, restLabel } from './format';
import {
  addDay, addExercise, fromPlan, MAX_DAYS, MAX_EXERCISES, moveDay, moveExercise, patchExercise, planProblem, removeDay, removeExercise, renameDay,
  REST_CHOICES, toggleLink, toPayload, type EditDay, type EditExercise,
} from './plan-edit';
import { resetPlan, savePlan } from './plan-writer';
import { planRepository } from './repository';

const newKey = () => crypto.randomUUID();
const textButton = 'flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-zinc-300 active:bg-zinc-800 disabled:text-zinc-600';
const iconButton = 'flex size-11 shrink-0 items-center justify-center rounded-lg border border-zinc-700 text-zinc-200 active:bg-zinc-800 disabled:border-zinc-800 disabled:text-zinc-700';

export function PlanEditorPage() {
  const userId = useUserId();
  const loaded = useAsync(userId, async () => {
    const [plan, catalog] = await Promise.all([planRepository.getPlan(userId), sessionRepository.getCatalog()]);
    return { days: fromPlan(plan, newKey), catalog };
  });

  if (loaded.status === 'loading') {
    return (
      <Screen>
        <p role="status" className="pt-16 text-center text-zinc-400">
          Načítám plán…
        </p>
      </Screen>
    );
  }
  if (loaded.status === 'error') {
    return (
      <Screen>
        <div className="space-y-3 pt-8">
          <ErrorNote>Plán se nepodařilo načíst. Úprava plánu potřebuje připojení k internetu.</ErrorNote>
          <Button variant="ghost" onClick={loaded.reload}>
            Zkusit znovu
          </Button>
        </div>
      </Screen>
    );
  }
  return <Editor initial={loaded.data.days} catalog={loaded.data.catalog} />;
}

type Asking = 'none' | 'leave' | 'reset' | 'deleteDay';

function Editor({ initial, catalog: loadedCatalog }: { initial: EditDay[]; catalog: CatalogExercise[] }) {
  const navigate = useNavigate();
  // Exercises created from here are usable at once, without loading the catalog again.
  const [created, setCreated] = useState<CatalogExercise[]>([]);
  const catalog = [...loadedCatalog, ...created];
  const [days, setDays] = useState(initial);
  const [dayKey, setDayKey] = useState(initial[0]?.key ?? null);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState<Asking>('none');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const day = days.find((d) => d.key === dayKey) ?? days[0] ?? null;
  const dayIndex = day ? days.indexOf(day) : -1;
  const dirty = JSON.stringify(toPayload(days)) !== JSON.stringify(toPayload(initial));
  const problem = planProblem(days);

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      navigate('/', { replace: true });
    } catch (cause) {
      console.error(cause);
      setError(failure);
      setBusy(false);
    }
  }

  return (
    <Screen>
      <header className="pb-3">
        <button
          type="button"
          onClick={() => (dirty ? setAsking('leave') : navigate('/'))}
          className="-ml-2 flex min-h-11 items-center gap-0.5 pr-2 text-sm text-zinc-300"
        >
          <ChevronLeft aria-hidden className="size-5" />
          Přehled
        </button>
        <h1 className="text-2xl font-bold">Můj plán</h1>
        <p className="text-sm text-zinc-400">Dny se střídají v tomhle pořadí. Změny platí od dalšího tréninku, historie se nemění.</p>
      </header>

      <div className="space-y-2 pb-32">
        <nav aria-label="Dny plánu" className="flex flex-wrap gap-1">
          {days.map((d) => (
            <button
              key={d.key}
              type="button"
              aria-pressed={d.key === day?.key}
              onClick={() => {
                setDayKey(d.key);
                setOpenKey(null);
              }}
              className="min-h-11 max-w-40 min-w-11 truncate rounded-lg border border-zinc-700 px-3 font-semibold text-zinc-300 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/15 aria-pressed:text-emerald-200"
            >
              {d.label.trim() || '?'}
            </button>
          ))}
          <button
            type="button"
            disabled={days.length >= MAX_DAYS}
            onClick={() => {
              const key = newKey();
              setDays((current) => addDay(current, key));
              setDayKey(key);
              setOpenKey(null);
            }}
            className={`${textButton} border border-dashed border-zinc-700 px-3`}
          >
            <Plus aria-hidden className="size-4" />
            Den
          </button>
        </nav>

        {day && (
          <>
            <div className="flex items-end gap-1 rounded-xl border border-zinc-800 bg-zinc-900 p-2">
              <label className="min-w-0 flex-1">
                <span className="block pb-1 text-xs text-zinc-400">Název dne</span>
                <input
                  value={day.label}
                  maxLength={40}
                  onChange={(e) => setDays((current) => renameDay(current, day.key, e.target.value))}
                  className="min-h-11 w-full min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-base"
                />
              </label>
              <button type="button" className={iconButton} disabled={dayIndex === 0} aria-label="Posunout den dřív" onClick={() => setDays((current) => moveDay(current, day.key, -1))}>
                <ArrowLeft aria-hidden className="size-5" />
              </button>
              <button
                type="button"
                className={iconButton}
                disabled={dayIndex === days.length - 1}
                aria-label="Posunout den později"
                onClick={() => setDays((current) => moveDay(current, day.key, 1))}
              >
                <ArrowRight aria-hidden className="size-5" />
              </button>
              <button type="button" className={iconButton} disabled={days.length <= 1} aria-label={`Smazat den ${day.label}`} onClick={() => setAsking('deleteDay')}>
                <Trash2 aria-hidden className="size-5" />
              </button>
            </div>

            <ol aria-label={`Cviky, den ${day.label}`} className="space-y-1.5">
              {day.exercises.map((exercise, index) => (
                <li key={exercise.key}>
                  <ExerciseRow
                    exercise={exercise}
                    open={openKey === exercise.key}
                    first={index === 0}
                    last={index === day.exercises.length - 1}
                    linkedToPrevious={index > 0 && day.exercises[index - 1]!.linkNext}
                    onToggle={() => setOpenKey(openKey === exercise.key ? null : exercise.key)}
                    onPatch={(patch) => setDays((current) => patchExercise(current, day.key, exercise.key, patch))}
                    onMove={(direction) => setDays((current) => moveExercise(current, day.key, exercise.key, direction))}
                    onLink={() => setDays((current) => toggleLink(current, day.key, exercise.key))}
                    onRemove={() => setDays((current) => removeExercise(current, day.key, exercise.key))}
                  />
                </li>
              ))}
            </ol>

            <button
              type="button"
              disabled={day.exercises.length >= MAX_EXERCISES}
              onClick={() => setAdding(true)}
              className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 text-zinc-200 active:bg-zinc-800 disabled:text-zinc-600"
            >
              <Plus aria-hidden className="size-5" />
              Přidat cvik
            </button>
          </>
        )}

        <button type="button" onClick={() => setAsking('reset')} className="min-h-12 w-full text-sm text-zinc-400 underline">
          Vrátit výchozí plán
        </button>
      </div>

      <div className="fixed inset-x-0 bottom-0 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto w-full max-w-md space-y-2 px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          <ErrorNote>{error}</ErrorNote>
          {problem && <p className="text-sm text-amber-200">{problem}</p>}
          <Button
            disabled={busy || !dirty || problem !== null}
            onClick={() => void run(() => savePlan(toPayload(days)), 'Plán se nepodařilo uložit. Potřebuje připojení k internetu.')}
          >
            {busy ? 'Ukládám…' : dirty ? 'Uložit plán' : 'Žádné změny'}
          </Button>
        </div>
      </div>

      {adding && day && (
        <Sheet tall label="Přidat cvik" onClose={() => setAdding(false)}>
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Přidat cvik do dne {day.label}</h2>
            <button type="button" className={textButton} onClick={() => setAdding(false)}>
              Zavřít
            </button>
          </div>
          <CatalogPicker
            catalog={catalog}
            onCreated={(exercise) => setCreated((list) => [...list, exercise])}
            onPick={(exercise) => {
              const key = newKey();
              setDays((current) => addExercise(current, day.key, exercise, key));
              setOpenKey(key);
              setAdding(false);
            }}
          />
        </Sheet>
      )}

      {asking === 'leave' && (
        <ConfirmDialog label="Zahodit úpravy" onCancel={() => setAsking('none')}>
          <p>Odejít bez uložení? Úpravy plánu se ztratí.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setAsking('none')}>
              Zpět k úpravám
            </Button>
            <Button onClick={() => navigate('/')} className="bg-red-500 text-white active:bg-red-400">
              Zahodit úpravy
            </Button>
          </div>
        </ConfirmDialog>
      )}
      {asking === 'deleteDay' && day && (
        <ConfirmDialog label="Smazat den" onCancel={() => setAsking('none')}>
          <p>
            Smazat den {day.label} i s jeho {day.exercises.length} cviky? Platí to až po uložení plánu.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setAsking('none')}>
              Zpět
            </Button>
            <Button
              className="bg-red-500 text-white active:bg-red-400"
              onClick={() => {
                const remaining = removeDay(days, day.key);
                setDays(remaining);
                setDayKey(remaining[Math.max(0, dayIndex - 1)]?.key ?? null);
                setAsking('none');
              }}
            >
              Smazat den
            </Button>
          </div>
        </ConfirmDialog>
      )}
      {asking === 'reset' && (
        <ConfirmDialog label="Vrátit výchozí plán" onCancel={() => setAsking('none')}>
          <p>Nahradit celý plán výchozím A / B / C? Tvoje úpravy plánu zmizí. Zapsané tréninky zůstanou.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setAsking('none')}>
              Zpět
            </Button>
            <Button
              disabled={busy}
              className="bg-red-500 text-white active:bg-red-400"
              onClick={() => {
                setAsking('none');
                void run(resetPlan, 'Výchozí plán se nepodařilo vrátit. Potřebuje připojení k internetu.');
              }}
            >
              Vrátit výchozí
            </Button>
          </div>
        </ConfirmDialog>
      )}
    </Screen>
  );
}

interface RowProps {
  exercise: EditExercise;
  open: boolean;
  first: boolean;
  last: boolean;
  linkedToPrevious: boolean;
  onToggle: () => void;
  onPatch: (patch: Partial<EditExercise>) => void;
  onMove: (direction: -1 | 1) => void;
  onLink: () => void;
  onRemove: () => void;
}

function ExerciseRow({ exercise, open, first, last, linkedToPrevious, onToggle, onPatch, onMove, onLink, onRemove }: RowProps) {
  const linked = exercise.linkNext && !last;
  const timed = exercise.trackingType === 'duration';
  const summary = timed
    ? `${exercise.sets} × ${exercise.repsMin}–${exercise.repsMax} s`
    : `${exercise.sets} × ${exercise.repsMin}–${exercise.repsMax} · RIR ${exercise.rirMin}–${exercise.rirMax}`;
  const restIndex = REST_CHOICES.findIndex((seconds) => seconds >= exercise.restSeconds);
  const stepRest = (direction: -1 | 1) => {
    const at = restIndex === -1 ? REST_CHOICES.length - 1 : restIndex;
    onPatch({ restSeconds: REST_CHOICES[Math.min(REST_CHOICES.length - 1, Math.max(0, at + direction))]! });
  };

  return (
    <section
      aria-label={exercise.name}
      className={`rounded-xl border bg-zinc-900 ${open ? 'border-zinc-600' : 'border-zinc-800'} ${linked || linkedToPrevious ? 'border-l-2 border-l-sky-400' : ''}`}
    >
      <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left active:bg-zinc-800">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{exercise.name}</span>
          <span className="block truncate text-xs text-zinc-400 tabular-nums">
            {summary} · {linked ? 'superset s dalším' : restLabel(exercise.restSeconds)}
          </span>
        </span>
        <ChevronDown aria-hidden className={`size-5 shrink-0 text-zinc-400 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="space-y-3 px-3 pb-3">
          <p className="text-xs text-zinc-400">
            {muscleLabel(exercise.primaryMuscle)}
            {timed && ' · cvik na čas'}
          </p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-3">
            <Stepper label="Série" value={exercise.sets} onChange={(sets) => onPatch({ sets })} />
            {linked ? (
              <div>
                <p className="pb-1 text-xs text-zinc-400">Pauza</p>
                <p className="flex min-h-11 items-center text-sm text-zinc-300">až po dalším cviku</p>
              </div>
            ) : (
              <Stepper
                label="Pauza"
                value={exercise.restSeconds}
                display={exercise.restSeconds === 0 ? 'žádná' : exercise.restSeconds % 60 === 0 ? `${exercise.restSeconds / 60} min` : `${exercise.restSeconds} s`}
                onChange={(next) => stepRest(next > exercise.restSeconds ? 1 : -1)}
              />
            )}
            {timed ? (
              <>
                <Stepper label="Čas od" step={5} value={exercise.repsMin} display={`${exercise.repsMin} s`} onChange={(repsMin) => onPatch({ repsMin })} />
                <Stepper label="Čas do" step={5} value={exercise.repsMax} display={`${exercise.repsMax} s`} onChange={(repsMax) => onPatch({ repsMax })} />
              </>
            ) : (
              <>
                <Stepper label="Opakování od" value={exercise.repsMin} onChange={(repsMin) => onPatch({ repsMin })} />
                <Stepper label="Opakování do" value={exercise.repsMax} onChange={(repsMax) => onPatch({ repsMax })} />
                <Stepper label="RIR od" value={exercise.rirMin} onChange={(rirMin) => onPatch({ rirMin })} />
                <Stepper label="RIR do" value={exercise.rirMax} onChange={(rirMax) => onPatch({ rirMax })} />
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1">
            <button type="button" className={iconButton} disabled={first} aria-label={`Posunout ${exercise.name} nahoru`} onClick={() => onMove(-1)}>
              <ArrowUp aria-hidden className="size-5" />
            </button>
            <button type="button" className={iconButton} disabled={last} aria-label={`Posunout ${exercise.name} dolů`} onClick={() => onMove(1)}>
              <ArrowDown aria-hidden className="size-5" />
            </button>
            <button
              type="button"
              disabled={last}
              aria-pressed={linked}
              onClick={onLink}
              className="flex min-h-11 items-center gap-1.5 rounded-lg border border-zinc-700 px-3 text-sm text-zinc-200 active:bg-zinc-800 disabled:border-zinc-800 disabled:text-zinc-700 aria-pressed:border-sky-400 aria-pressed:bg-sky-500/10 aria-pressed:text-sky-200"
            >
              <Link2 aria-hidden className="size-4" />
              Superset s dalším
            </button>
            <button type="button" className={`${iconButton} ml-auto text-red-300`} aria-label={`Odebrat ${exercise.name}`} onClick={onRemove}>
              <Trash2 aria-hidden className="size-5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

interface PickerProps {
  catalog: CatalogExercise[];
  onPick: (exercise: CatalogExercise) => void;
  onCreated: (exercise: CatalogExercise) => void;
}

function CatalogPicker({ catalog, onPick, onCreated }: PickerProps) {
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
