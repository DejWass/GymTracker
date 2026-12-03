import { Check, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useAsync } from '../../lib/use-async';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { Button, ErrorNote } from '../../ui/controls';
import { useUserId } from '../auth/auth-context';
import { hasName, orderEquipment, orderForExercise } from './order';
import { addEquipment, EquipmentError, linkEquipment, listEquipment, removeEquipment, renameEquipment, setFavorite } from './repository';
import type { Equipment } from './types';

const iconButton = 'flex size-11 shrink-0 items-center justify-center rounded-lg text-zinc-400 active:bg-zinc-800 disabled:text-zinc-700';

const failureText = (error: unknown, fallback: string) =>
  error instanceof EquipmentError && error.reason === 'duplicate'
    ? 'Stroj s tímhle názvem už v seznamu je.'
    : error instanceof EquipmentError && error.reason === 'denied'
      ? 'Tenhle stroj přidal někdo jiný, upravit ho může jen on.'
      : fallback;

interface Props {
  /** Picking mode: the machine now chosen (null: none) and what to do with a choice. */
  selectedId?: string | null;
  onSelect?: (equipment: { id: string; name: string } | null) => void;
  /** Management mode: own machines can be renamed and deleted. */
  manage?: boolean;
  /** Picking for this exercise: machines linked to it are offered first, and a machine added here gets linked. */
  exerciseId?: string;
  /** What choosing nothing is called here; "no machine" during a workout. */
  noneLabel?: string;
}

/**
 * The shared machine list: search, favourites on top, add what is missing.
 * Used both as the picker during a workout and as the management screen.
 */
export function EquipmentList({ selectedId, onSelect, manage = false, exerciseId, noneLabel = 'Bez stroje' }: Props) {
  const userId = useUserId();
  const list = useAsync(userId, () => listEquipment(userId));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<Equipment | null>(null);
  // Shown at once; the server's answer replaces it after the reload.
  const [starred, setStarred] = useState<Record<string, boolean>>({});
  // Picking for an exercise starts with its own machines only; the rest of the gym is one tap or a search away.
  const [showAll, setShowAll] = useState(false);

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      list.reload();
    } catch (cause) {
      console.error(cause);
      setError(failureText(cause, failure));
    }
    setBusy(false);
  }

  function add(event: FormEvent) {
    event.preventDefault();
    const name = query.trim();
    if (name === '') return;
    void run(async () => {
      const created = await addEquipment(userId, name);
      // Added while picking for an exercise: that is what the machine is for.
      if (exerciseId) await linkEquipment(userId, exerciseId, created.id).catch((cause: unknown) => console.warn(cause));
      setQuery('');
      onSelect?.({ id: created.id, name: created.name });
    }, 'Stroj se nepodařilo přidat. Potřebuje připojení k internetu.');
  }

  function toggleFavorite(machine: Equipment, favorite: boolean) {
    setStarred((s) => ({ ...s, [machine.id]: favorite }));
    void run(async () => {
      try {
        await setFavorite(userId, machine.id, favorite);
      } catch (cause) {
        setStarred((s) => ({ ...s, [machine.id]: machine.favorite }));
        throw cause;
      }
    }, 'Oblíbené se nepodařilo uložit. Potřebuje připojení k internetu.');
  }

  if (list.status === 'loading') {
    return (
      <p role="status" className="py-6 text-center text-zinc-400">
        Načítám stroje…
      </p>
    );
  }
  if (list.status === 'error') {
    return (
      <div className="space-y-3">
        <ErrorNote>Seznam strojů se nepodařilo načíst. Potřebuje připojení k internetu.</ErrorNote>
        <Button variant="ghost" onClick={list.reload}>
          Zkusit znovu
        </Button>
      </div>
    );
  }

  const all = list.data.map((m) => ({ ...m, favorite: starred[m.id] ?? m.favorite }));
  const forExercise = exerciseId ? orderForExercise(all, exerciseId, query) : null;
  const linkedIds = new Set(forExercise?.linked.map((m) => m.id));
  const narrowed = forExercise !== null && forExercise.linked.length > 0 && query.trim() === '' && !showAll;
  // The machine chosen now stays in sight even when it is not one of the exercise's own.
  const hidden = narrowed ? forExercise.other.filter((m) => m.id !== selectedId) : [];
  const shown = forExercise ? [...forExercise.linked, ...forExercise.other.filter((m) => !hidden.includes(m))] : orderEquipment(all, query);
  const canAdd = query.trim() !== '' && !hasName(all, query);

  return (
    <div className="space-y-2">
      <form onSubmit={add} className="flex gap-2">
        <input
          aria-label="Hledat nebo přidat stroj"
          placeholder="Hledat nebo přidat stroj"
          maxLength={80}
          autoComplete="off"
          enterKeyHint="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setError(null);
          }}
          className="min-h-12 w-full min-w-0 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 placeholder:text-zinc-400"
        />
        {canAdd && (
          <button
            type="submit"
            disabled={busy}
            aria-label={`Přidat stroj ${query.trim()}`}
            className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 font-semibold text-zinc-950 active:bg-emerald-400 disabled:bg-zinc-700 disabled:text-zinc-400"
          >
            <Plus aria-hidden className="size-5" />
            Přidat
          </button>
        )}
      </form>
      <ErrorNote>{error}</ErrorNote>

      {all.length === 0 && !canAdd && (
        <p className="py-3 text-sm text-zinc-400">
          Seznam je zatím prázdný. Napiš název stroje a přidej ho. Uvidí ho i ostatní.
        </p>
      )}
      {all.length > 0 && shown.length === 0 && <p className="py-3 text-sm text-zinc-400">Nic takového v seznamu není.</p>}

      <ul aria-label="Stroje" className="divide-y divide-zinc-800">
        {onSelect && query.trim() === '' && (
          <li>
            <button
              type="button"
              aria-pressed={selectedId === null}
              onClick={() => onSelect(null)}
              className="flex min-h-12 w-full items-center gap-2 rounded-lg px-1 text-left text-zinc-300 active:bg-zinc-800"
            >
              <span className="flex-1">{noneLabel}</span>
              {selectedId === null && <Check aria-hidden className="size-5 text-emerald-400" strokeWidth={3} />}
            </button>
          </li>
        )}
        {shown.map((machine) => (
          <li key={machine.id} className="flex items-center gap-1">
            {renaming?.id === machine.id ? (
              <form
                className="flex min-w-0 flex-1 gap-2 py-1"
                onSubmit={(event) => {
                  event.preventDefault();
                  const name = renaming.name.trim();
                  if (name === '') return;
                  void run(async () => {
                    await renameEquipment(machine.id, name);
                    setRenaming(null);
                  }, 'Stroj se nepodařilo přejmenovat.');
                }}
              >
                <input
                  aria-label={`Nový název, ${machine.name}`}
                  autoFocus
                  maxLength={80}
                  value={renaming.name}
                  onChange={(e) => setRenaming({ id: machine.id, name: e.target.value })}
                  className="min-h-11 w-full min-w-0 rounded-lg border border-zinc-700 bg-zinc-950 px-2 text-base"
                />
                <button type="submit" disabled={busy} className="min-h-11 shrink-0 rounded-lg border border-zinc-700 px-3 text-sm font-semibold active:bg-zinc-800">
                  Uložit
                </button>
              </form>
            ) : (
              <button
                type="button"
                disabled={!onSelect}
                aria-pressed={onSelect ? machine.id === selectedId : undefined}
                onClick={() => onSelect?.({ id: machine.id, name: machine.name })}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-lg px-1 text-left enabled:active:bg-zinc-800"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{machine.name}</span>
                  {(machine.manufacturer || machine.note) && (
                    <span className="block truncate text-xs text-zinc-400">{[machine.manufacturer, machine.note].filter(Boolean).join(' · ')}</span>
                  )}
                  {linkedIds.has(machine.id) && <span className="block truncate text-xs text-emerald-300">k tomuto cviku</span>}
                </span>
                {onSelect && machine.id === selectedId && <Check aria-hidden className="size-5 shrink-0 text-emerald-400" strokeWidth={3} />}
              </button>
            )}
            {manage && machine.mine && renaming?.id !== machine.id && (
              <>
                <button type="button" className={iconButton} aria-label={`Přejmenovat ${machine.name}`} onClick={() => setRenaming({ id: machine.id, name: machine.name })}>
                  <Pencil aria-hidden className="size-5" />
                </button>
                <button type="button" className={iconButton} aria-label={`Smazat ${machine.name}`} onClick={() => setDeleting(machine)}>
                  <Trash2 aria-hidden className="size-5" />
                </button>
              </>
            )}
            <button
              type="button"
              className={iconButton}
              disabled={busy}
              aria-pressed={machine.favorite}
              aria-label={`Oblíbený, ${machine.name}`}
              onClick={() => toggleFavorite(machine, !machine.favorite)}
            >
              <Star aria-hidden className={`size-5 ${machine.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>
          </li>
        ))}
      </ul>

      {hidden.length > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="flex min-h-12 w-full items-center justify-center rounded-xl border border-dashed border-zinc-700 text-sm font-semibold text-zinc-200 active:bg-zinc-800"
        >
          Zobrazit všechny stroje ({all.length})
        </button>
      )}

      {deleting && (
        <ConfirmDialog label="Smazat stroj" onCancel={() => setDeleting(null)}>
          <p>
            Smazat „{deleting.name}“ ze společného seznamu pro všechny? V zapsaných trénincích název zůstane, ale minulé
            hodnoty a progres se k němu už nebudou vázat.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Zpět
            </Button>
            <Button
              disabled={busy}
              className="bg-red-500 text-white active:bg-red-400"
              onClick={() => {
                const id = deleting.id;
                setDeleting(null);
                void run(() => removeEquipment(id), 'Stroj se nepodařilo smazat.');
              }}
            >
              Smazat
            </Button>
          </div>
        </ConfirmDialog>
      )}
    </div>
  );
}
