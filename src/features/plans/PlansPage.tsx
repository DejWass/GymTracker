import { Check, ChevronLeft, Pencil, Plus, Trash2, Type } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAsync } from '../../lib/use-async';
import { ConfirmDialog, Sheet } from '../../ui/ConfirmDialog';
import { Button, ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { workingSets } from './format';
import { activatePlan, createPlan, deletePlan, PlanError, renamePlan, type PlanSource } from './plan-writer';
import { planRepository } from './repository';
import type { Plan } from './types';

export const MAX_PLANS = 10;

const failureText: Record<PlanError['reason'], string> = {
  duplicate: 'Plán s tímhle názvem už máš. Zvol jiný.',
  limit: `Víc než ${MAX_PLANS} plánů mít nejde. Nejdřív některý smaž.`,
  last: 'Poslední plán smazat nejde.',
  name: 'Název musí mít 1 až 80 znaků.',
  failed: 'Nepodařilo se to. Práce s plány potřebuje připojení k internetu.',
};

const sources: Array<{ value: PlanSource; label: string; hint: string }> = [
  { value: 'copy', label: 'Kopie aktivního plánu', hint: 'Stejné dny a cviky, upravíš si je.' },
  { value: 'default', label: 'Výchozí A / B / C', hint: 'Plán, se kterým appka začíná.' },
  { value: 'empty', label: 'Prázdný', hint: 'Dny a cviky si poskládáš od nuly.' },
];

const dayWord = (n: number) => (n === 1 ? 'den' : n >= 2 && n <= 4 ? 'dny' : 'dnů');
const summary = (plan: Plan) =>
  plan.days.length === 0
    ? 'zatím bez dnů'
    : `${plan.days.length} ${dayWord(plan.days.length)} · ${plan.days.map((d) => d.label).join(' / ')} · ${plan.days.reduce((sum, d) => sum + workingSets(d), 0)} sérií`;

const rowButton = 'flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm text-zinc-300 active:bg-zinc-800 disabled:text-zinc-600';
const textField = 'min-h-12 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-base text-zinc-100 placeholder:text-zinc-400';

type Asking = { kind: 'none' } | { kind: 'new' } | { kind: 'rename'; plan: Plan } | { kind: 'delete'; plan: Plan };

export function PlansPage() {
  const userId = useUserId();
  const navigate = useNavigate();
  const loaded = useAsync(userId, () => planRepository.getPlans(userId));
  const [asking, setAsking] = useState<Asking>({ kind: 'none' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [source, setSource] = useState<PlanSource>('copy');

  /** Runs a change on the server and shows the list as the server has it afterwards. */
  async function run(action: () => Promise<void>, inDialog = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      setAsking({ kind: 'none' });
      loaded.reload();
    } catch (cause) {
      console.error(cause);
      setError(failureText[cause instanceof PlanError ? cause.reason : 'failed']);
      if (!inDialog) setAsking({ kind: 'none' });
    } finally {
      setBusy(false);
    }
  }

  function ask(next: Asking, startName = '') {
    setError(null);
    setName(startName);
    setSource('copy');
    setAsking(next);
  }

  const close = () => setAsking({ kind: 'none' });

  return (
    <Screen nav>
      <header className="pb-3">
        <Link to="/" className="-ml-2 flex min-h-11 w-fit items-center gap-0.5 pr-2 text-sm text-zinc-300">
          <ChevronLeft aria-hidden className="size-5" />
          Přehled
        </Link>
        <h1 className="text-2xl font-bold">Plány</h1>
        <p className="text-sm text-zinc-400">
          Cvičíš podle aktivního plánu. Po přepnutí se dny střídají od prvního. Historie a progres zůstávají, vedou se po cvicích.
        </p>
      </header>

      {loaded.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Načítám plány…
        </p>
      )}
      {loaded.status === 'error' && (
        <div className="space-y-3 pt-4">
          <ErrorNote>Plány se nepodařilo načíst. Zkontroluj připojení.</ErrorNote>
          <Button variant="ghost" onClick={loaded.reload}>
            Zkusit znovu
          </Button>
        </div>
      )}

      {loaded.status === 'ready' && (
        <div className="space-y-3">
          {asking.kind === 'none' && <ErrorNote>{error}</ErrorNote>}
          <ul aria-label="Plány" className="space-y-2">
            {loaded.data.plans.map((plan) => {
              const active = plan.id === loaded.data.activeId;
              return (
                <li key={plan.id}>
                  <section
                    aria-label={plan.name}
                    className={`rounded-xl border bg-zinc-900 p-3 ${active ? 'border-emerald-400/60' : 'border-zinc-800'}`}
                  >
                    <div className="flex items-start gap-2">
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate font-semibold">{plan.name}</h2>
                        <p className="text-sm text-zinc-400">{summary(plan)}</p>
                      </div>
                      {active && (
                        <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-1 text-xs font-semibold text-emerald-300">
                          <Check aria-hidden className="size-3.5" />
                          Aktivní
                        </span>
                      )}
                    </div>
                    {!active && (
                      <Button className="mt-2" disabled={busy || plan.days.length === 0} onClick={() => void run(() => activatePlan(plan.id))}>
                        {plan.days.length === 0 ? 'Nejdřív přidej dny' : 'Nastavit jako aktivní'}
                      </Button>
                    )}
                    <div className="-mx-1 mt-1 flex flex-wrap items-center">
                      <Link to={`/plan/${plan.id}`} className={rowButton} aria-label={`Upravit plán ${plan.name}`}>
                        <Pencil aria-hidden className="size-4" />
                        Upravit
                      </Link>
                      <button type="button" className={rowButton} disabled={busy} onClick={() => ask({ kind: 'rename', plan }, plan.name)} aria-label={`Přejmenovat plán ${plan.name}`}>
                        <Type aria-hidden className="size-4" />
                        Přejmenovat
                      </button>
                      <button
                        type="button"
                        className={`${rowButton} ml-auto`}
                        disabled={busy || loaded.data.plans.length <= 1}
                        onClick={() => ask({ kind: 'delete', plan })}
                        aria-label={`Smazat plán ${plan.name}`}
                      >
                        <Trash2 aria-hidden className="size-4" />
                        Smazat
                      </button>
                    </div>
                  </section>
                </li>
              );
            })}
          </ul>

          <button
            type="button"
            disabled={busy || loaded.data.plans.length >= MAX_PLANS}
            onClick={() => ask({ kind: 'new' })}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700 font-semibold text-zinc-200 active:bg-zinc-800 disabled:text-zinc-600"
          >
            <Plus aria-hidden className="size-5" />
            Nový plán
          </button>
          {loaded.data.plans.length >= MAX_PLANS && <p className="text-center text-sm text-zinc-400">Víc než {MAX_PLANS} plánů mít nejde.</p>}
        </div>
      )}

      {asking.kind === 'new' && (
        <Sheet tall label="Nový plán" onClose={close}>
          <h2 className="font-semibold">Nový plán</h2>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const id = await createPlan(name, source);
                // An empty plan is of no use until it has days: straight to the editor.
                if (source === 'empty') navigate(`/plan/${id}`);
              }, true);
            }}
          >
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-zinc-300">Název plánu</span>
              <input value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} className={textField} />
            </label>
            <fieldset className="space-y-1">
              <legend className="mb-1 text-sm font-medium text-zinc-300">Z čeho vyjít</legend>
              {sources.map((option) => (
                <label key={option.value} className="flex min-h-12 items-center gap-3 rounded-xl border border-zinc-700 px-3 py-2 has-checked:border-emerald-400 has-checked:bg-emerald-500/10">
                  <input type="radio" name="plan-source" value={option.value} checked={source === option.value} onChange={() => setSource(option.value)} className="size-5 accent-emerald-500" />
                  <span>
                    <span className="block font-medium">{option.label}</span>
                    <span className="block text-xs text-zinc-400">{option.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <ErrorNote>{error}</ErrorNote>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="ghost" onClick={close}>
                Zpět
              </Button>
              <Button type="submit" disabled={busy || name.trim() === ''}>
                {busy ? 'Zakládám…' : 'Založit plán'}
              </Button>
            </div>
          </form>
        </Sheet>
      )}

      {asking.kind === 'rename' && (
        <Sheet tall label="Přejmenovat plán" onClose={close}>
          <h2 className="font-semibold">Přejmenovat plán</h2>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => renamePlan(asking.plan.id, name), true);
            }}
          >
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-zinc-300">Název plánu</span>
              <input value={name} maxLength={80} autoComplete="off" onChange={(e) => setName(e.target.value)} className={textField} />
            </label>
            <ErrorNote>{error}</ErrorNote>
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="ghost" onClick={close}>
                Zpět
              </Button>
              <Button type="submit" disabled={busy || name.trim() === '' || name.trim() === asking.plan.name}>
                Uložit název
              </Button>
            </div>
          </form>
        </Sheet>
      )}

      {asking.kind === 'delete' && (
        <ConfirmDialog label="Smazat plán" onCancel={close}>
          <p>
            Smazat plán {asking.plan.name}? Nejde to vrátit. Zapsané tréninky zůstanou.
            {loaded.status === 'ready' && asking.plan.id === loaded.data.activeId && ' Je to tvůj aktivní plán; aktivním se stane jiný.'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={close}>
              Zpět
            </Button>
            <Button disabled={busy} className="bg-red-500 text-white active:bg-red-400" onClick={() => void run(() => deletePlan(asking.plan.id))}>
              Smazat plán
            </Button>
          </div>
        </ConfirmDialog>
      )}
    </Screen>
  );
}
