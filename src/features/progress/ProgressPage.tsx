import { ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { formatNumber } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { OfflineNote } from '../history/HistoryPage';
import { getFullHistory } from '../history/repository';
import { sessionRepository } from '../workout/session-repository';
import { conventionLabel, muscleLabel } from '../plans/format';
import { buildSeries, muscleImprovement, periodStart, seriesPath, type Period, type Series } from './improvement';
import { LineChart } from './LineChart';
import { exerciseStats, INDIRECT_SET_VALUE, weeklySetsByMuscle, type ExerciseStats, type TrendPoint } from './stats';

const shortDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });
const kg = (value: number | null) => (value === null ? '–' : formatNumber(Math.round(value * 10) / 10));
const setLabel = (p: TrendPoint) =>
  p.durationSeconds !== null ? (p.weightKg ? `${kg(p.weightKg)} × ${p.durationSeconds} s` : `${p.durationSeconds} s`) : `${kg(p.weightKg)} × ${p.reps ?? '–'}`;
// Machines by name, exercises without one last.
const machineFirst = (a: ExerciseStats, b: ExerciseStats) =>
  Number(a.equipment === null) - Number(b.equipment === null) || (a.equipment ?? '').localeCompare(b.equipment ?? '', 'cs') || a.name.localeCompare(b.name, 'cs');
const signedPct = (ratio: number) => {
  const pct = Math.round(ratio * 1000) / 10;
  return `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${formatNumber(Math.abs(pct))} %`;
};
const pctClass = (ratio: number) => (Math.round(ratio * 1000) > 0 ? 'text-emerald-300' : Math.round(ratio * 1000) < 0 ? 'text-amber-300' : '');
const PERIODS: Array<{ key: Period; label: string; text: string }> = [
  { key: '4w', label: '4 týdny', text: 'za poslední 4 týdny' },
  { key: '3m', label: '3 měsíce', text: 'za poslední 3 měsíce' },
  { key: 'all', label: 'Vše', text: 'od prvního tréninku' },
];
const toggle =
  'min-h-11 rounded-lg border border-zinc-700 px-3 text-sm font-semibold text-zinc-300 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/15 aria-pressed:text-emerald-200';

/** Average change of strength per muscle: every exercise on every machine against its own start. */
function ImprovementSection({ series }: { series: readonly Series[] }) {
  const [period, setPeriod] = useState<Period>('3m');
  const result = muscleImprovement(series, periodStart(period, new Date()));
  const chosen = PERIODS.find((p) => p.key === period)!;
  const pctPoints = (line: ReadonlyArray<{ t: number; pct: number }>) => line.map((p) => ({ t: p.t, value: p.pct * 100 }));

  return (
    <section aria-labelledby="improvement-heading" className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
      <h2 id="improvement-heading" className="font-semibold">
        Zlepšení podle partií
      </h2>
      <p className="text-xs text-zinc-400">
        O kolik procent stoupla síla (odhad 1RM) u cviků partie, v průměru přes všechny cviky a stroje. Každý cvik na stroji se srovnává
        sám se sebou: první trénink v období proti poslednímu.
      </p>
      <div role="group" aria-label="Období" className="mt-2 flex gap-1">
        {PERIODS.map((p) => (
          <button key={p.key} type="button" aria-pressed={p.key === period} onClick={() => setPeriod(p.key)} className={toggle}>
            {p.label}
          </button>
        ))}
      </div>

      {result.overall === null ? (
        <p data-testid="improvement-empty" className="py-4 text-sm text-zinc-400">
          Zatím málo dat: zlepšení se ukáže, až bude mít některý cvik na stejném stroji v tomhle období aspoň dva tréninky.
        </p>
      ) : (
        <>
          <p data-testid="improvement-overall" className="mt-3 flex items-baseline justify-between gap-3">
            <span className="text-sm text-zinc-300">
              Celkem {chosen.text}
              <span className="block text-xs text-zinc-400">
                průměr {result.counted} {result.counted === 1 ? 'řady' : 'řad'} cvik + stroj
              </span>
            </span>
            <span className={`text-2xl font-bold tabular-nums ${pctClass(result.overall)}`}>{signedPct(result.overall)}</span>
          </p>
          {result.line.length >= 2 && <LineChart points={pctPoints(result.line)} label="Průměrné zlepšení všech cviků" unit="%" height={110} baseline={0} />}
          <ul aria-label="Zlepšení partií" className="mt-1 divide-y divide-zinc-800 border-t border-zinc-800">
            {result.muscles.map((muscle) => (
              <li key={muscle.muscle}>
                <details>
                  <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-2 active:bg-zinc-800 [&::-webkit-details-marker]:hidden">
                    <span>
                      <span className="first-letter:uppercase inline-block">{muscleLabel(muscle.muscle)}</span>
                      <span className="block text-xs text-zinc-400">
                        {muscle.changes.length} {muscle.changes.length === 1 ? 'cvik' : muscle.changes.length < 5 ? 'cviky' : 'cviků'}
                      </span>
                    </span>
                    <span className={`shrink-0 font-semibold tabular-nums ${pctClass(muscle.pct)}`}>{signedPct(muscle.pct)}</span>
                  </summary>
                  {muscle.line.length >= 2 && (
                    <LineChart points={pctPoints(muscle.line)} label={`${muscleLabel(muscle.muscle)}, průměrné zlepšení`} unit="%" height={110} baseline={0} />
                  )}
                  <ul className="pb-2">
                    {muscle.changes.map((c) => (
                      <li key={c.series.key}>
                        <Link to={seriesPath(c.series.key)} className="flex min-h-11 items-center justify-between gap-3 py-1 text-sm active:bg-zinc-800">
                          <span>
                            {c.series.name}
                            <span className="block text-xs text-zinc-400">{c.series.equipment ?? 'bez stroje'}</span>
                          </span>
                          <span className={`shrink-0 tabular-nums ${pctClass(c.pct)}`}>{signedPct(c.pct)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
      {result.waiting > 0 && result.overall !== null && (
        <p className="mt-2 text-xs text-zinc-400">
          Nezapočteno: {result.waiting} {result.waiting === 1 ? 'cvik má' : result.waiting < 5 ? 'cviky mají' : 'cviků má'} v období jen jeden trénink.
        </p>
      )}
      <p className="mt-2 text-xs text-zinc-400">Výdrže na čas a cviky s dopomocí se nepočítají, stejně jako série nad 12 opakování a shyby bez zapsané tělesné váhy.</p>
    </section>
  );
}

export function ProgressPage() {
  const userId = useUserId();
  const [byMachine, setByMachine] = useState(false);
  const history = useAsync(userId, async () => {
    const [loaded, catalog] = await Promise.all([
      getFullHistory(userId),
      // Only adds the indirect sets; without the catalog the volume is direct only.
      sessionRepository.getCatalog().catch(() => []),
    ]);
    return { ...loaded, secondary: new Map(catalog.map((c) => [c.id, c.secondaryMuscles ?? []])) };
  });

  return (
    <Screen nav>
      <h1 className="pb-3 text-2xl font-bold">Progres</h1>

      {history.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Počítám…
        </p>
      )}
      {history.status === 'error' && <ErrorNote>Data se nepodařilo načíst.</ErrorNote>}

      {history.status === 'ready' &&
        (() => {
          const { sessions, offline, secondary } = history.data;
          if (sessions.length === 0) return <p className="pt-8 text-center text-zinc-400">Zatím žádný dokončený trénink.</p>;
          const volume = weeklySetsByMuscle(sessions, new Date(), 4, secondary);
          const hasIndirect = volume.rows.some((row) => row.indirect.some((n) => n > 0));
          const stats = exerciseStats(sessions);
          return (
            <>
              {offline && <OfflineNote />}
              <ImprovementSection series={buildSeries(sessions)} />

              <section aria-labelledby="volume-heading" className="mt-4 rounded-xl border border-zinc-800 bg-zinc-900 p-3">
                <h2 id="volume-heading" className="font-semibold">
                  Série za týden podle partií
                </h2>
                <p className="text-xs text-zinc-400">
                  Dokončené pracovní série na hlavní partii cviku. Sloupce jsou týdny podle pondělí.
                  {hasIndirect && ' Číslo za plusem jsou nepřímé série: cviky, kde partie pracuje jako vedlejší, se počítají za půl série.'}
                </p>
                <table className="mt-2 w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-xs text-zinc-400">
                      <th scope="col" className="py-1 text-left font-normal">
                        Partie
                      </th>
                      {volume.weeks.map((week, index) => (
                        <th key={week.getTime()} scope="col" className="w-14 py-1 text-right font-normal whitespace-nowrap">
                          {index === volume.weeks.length - 1 ? 'tento' : shortDate.format(week)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {volume.rows.map((row) => (
                      <tr key={row.muscle} className="border-t border-zinc-800">
                        <th scope="row" className="py-1.5 text-left font-normal">
                          {muscleLabel(row.muscle)}
                        </th>
                        {row.sets.map((count, index) => (
                          <td key={index} className={`py-1.5 text-right whitespace-nowrap ${index === row.sets.length - 1 ? 'font-semibold' : 'text-zinc-400'}`}>
                            {(count > 0 || row.indirect[index] === 0) && count}
                            {row.indirect[index]! > 0 && (
                              <span className="font-normal text-zinc-400">
                                <span aria-hidden>+</span>
                                <span className="sr-only"> nepřímo </span>
                                {formatNumber(row.indirect[index]! * INDIRECT_SET_VALUE)}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>

              <section aria-labelledby="exercises-heading" className="mt-4">
                <div className="flex items-center justify-between gap-2 pb-2">
                  <h2 id="exercises-heading" className="font-semibold">
                    Cviky
                  </h2>
                  <div role="group" aria-label="Řazení" className="flex gap-1">
                    <button type="button" aria-pressed={!byMachine} onClick={() => setByMachine(false)} className={toggle}>
                      Podle cviků
                    </button>
                    <button type="button" aria-pressed={byMachine} onClick={() => setByMachine(true)} className={toggle}>
                      Podle strojů
                    </button>
                  </div>
                </div>
                <ul aria-label="Cviky" className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
                  {(byMachine ? [...stats].sort(machineFirst) : stats).map((exercise) => (
                    <li key={exercise.key}>
                      <Link to={seriesPath(exercise.key)} className="flex min-h-14 items-center justify-between gap-2 py-2 pr-1 pl-3 active:bg-zinc-800">
                        <span>
                          <span className="font-medium">{byMachine ? (exercise.equipment ?? 'Bez stroje') : exercise.name}</span>
                          <span className="block text-xs text-zinc-400">
                            {byMachine ? exercise.name : conventionLabel(exercise.weightConvention)}
                            {byMachine ? ` · ${conventionLabel(exercise.weightConvention)}` : exercise.equipment && ` · ${exercise.equipment}`}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="text-right text-sm tabular-nums">
                            <span className="block">nejlepší {setLabel(exercise.best)}</span>
                            <span className="block text-xs text-zinc-400">
                              {exercise.timed ? 'cvik na čas' : exercise.best.e1rm === null ? 'bez odhadu 1RM' : `odhad 1RM ${kg(exercise.best.e1rm)} kg`}
                            </span>
                          </span>
                          <ChevronRight aria-hidden className="size-5 text-zinc-500" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-zinc-400">
                  Klepnutím na cvik se otevře jeho vývoj v čase. Odhad 1RM (Epley) jen ze sérií s 1–10 opakováními. Každý stroj má u cviku
                  vlastní řadu, protože zátěž na různých strojích není srovnatelná.
                </p>
              </section>
            </>
          );
        })()}
    </Screen>
  );
}
