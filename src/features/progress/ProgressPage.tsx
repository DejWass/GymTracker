import { formatNumber } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { OfflineNote } from '../history/HistoryPage';
import { getHistory } from '../history/repository';
import { sessionRepository } from '../workout/session-repository';
import { conventionLabel, muscleLabel } from '../plans/format';
import { exerciseStats, INDIRECT_SET_VALUE, weeklySetsByMuscle, type TrendPoint } from './stats';

const shortDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });
const kg = (value: number | null) => (value === null ? '–' : formatNumber(Math.round(value * 10) / 10));
const setLabel = (p: TrendPoint) =>
  p.durationSeconds !== null ? (p.weightKg ? `${kg(p.weightKg)} × ${p.durationSeconds} s` : `${p.durationSeconds} s`) : `${kg(p.weightKg)} × ${p.reps ?? '–'}`;
const TREND_ROWS = 6;
const CHART_POINTS = 12;

/**
 * Best set per workout as a line. Plots the 1RM estimate when every workout has one, otherwise the
 * weight of the best set, so the line never mixes two measures.
 */
function TrendChart({ name, trend, assisted, timed }: { name: string; trend: readonly TrendPoint[]; assisted: boolean; timed: boolean }) {
  const recent = trend.slice(-CHART_POINTS);
  const estimate = recent.every((p) => p.e1rm !== null);
  // Holds are compared by time at the same load; once the load changes, the load is what moved.
  const holdTime = timed && recent.every((p) => (p.weightKg ?? 0) === (recent[0]!.weightKg ?? 0));
  const points = recent.flatMap((p) => {
    const value = estimate ? p.e1rm : holdTime ? p.durationSeconds : p.weightKg;
    return value === null ? [] : [{ value, date: shortDate.format(new Date(p.completedAt)) }];
  });
  if (points.length < 2) return null;

  const width = 320;
  const height = 104;
  const left = 8;
  const right = 52;
  const top = 12;
  const bottom = 22;
  const values = points.map((p) => p.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (index: number) => left + (index * (width - left - right)) / (points.length - 1);
  // A flat series sits in the middle instead of on the floor.
  const y = (value: number) => (max === min ? (top + height - bottom) / 2 : top + (1 - (value - min) / span) * (height - top - bottom));
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const measure = estimate ? 'odhad 1RM' : holdTime ? 'nejdelší výdrž' : assisted ? 'dopomoc v nejlepší sérii' : 'váha nejlepší série';
  const unit = holdTime ? 's' : 'kg';

  return (
    <figure className="px-3 pb-1">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`${name}, ${measure}: z ${kg(first.value)} ${unit} (${first.date}) na ${kg(last.value)} ${unit} (${last.date})`}
        className="w-full"
      >
        <line x1={left} x2={width - right} y1={top} y2={top} className="stroke-zinc-800" />
        <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} className="stroke-zinc-800" />
        <polyline
          points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')}
          fill="none"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          className="stroke-emerald-400"
        />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.value)} r={4} strokeWidth={2} className="fill-emerald-400 stroke-zinc-900">
            <title>
              {p.date}: {kg(p.value)} {unit}
            </title>
          </circle>
        ))}
        <text x={x(points.length - 1) + 8} y={y(last.value) + 4} className="fill-zinc-100 text-[12px] font-semibold tabular-nums">
          {kg(last.value)}
        </text>
        <text x={left} y={height - 6} className="fill-zinc-400 text-[11px]">
          {first.date}
        </text>
        <text x={width - right} y={height - 6} textAnchor="end" className="fill-zinc-400 text-[11px]">
          {last.date}
        </text>
      </svg>
      <figcaption className="text-xs text-zinc-400">
        {estimate ? 'Odhad 1RM v kg' : holdTime ? 'Nejdelší výdrž v sekundách' : assisted ? 'Dopomoc v kg (méně je lépe)' : 'Váha nejlepší série v kg'}, posledních{' '}
        {points.length} tréninků
      </figcaption>
    </figure>
  );
}

export function ProgressPage() {
  const userId = useUserId();
  const history = useAsync(userId, async () => {
    const [loaded, catalog] = await Promise.all([
      getHistory(userId),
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
              <section aria-labelledby="volume-heading" className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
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
                <h2 id="exercises-heading" className="pb-2 font-semibold">
                  Cviky
                </h2>
                <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
                  {stats.map((exercise) => (
                    <li key={exercise.key}>
                      <details>
                        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 active:bg-zinc-800 [&::-webkit-details-marker]:hidden">
                          <span>
                            <span className="font-medium">{exercise.name}</span>
                            <span className="block text-xs text-zinc-400">
                              {conventionLabel(exercise.weightConvention)}
                              {exercise.equipment && ` · ${exercise.equipment}`}
                            </span>
                          </span>
                          <span className="shrink-0 text-right text-sm tabular-nums">
                            <span className="block">nejlepší {setLabel(exercise.best)}</span>
                            <span className="block text-xs text-zinc-400">
                              {exercise.timed ? 'cvik na čas' : exercise.best.e1rm === null ? 'bez odhadu 1RM' : `odhad 1RM ${kg(exercise.best.e1rm)} kg`}
                            </span>
                          </span>
                        </summary>
                        <TrendChart name={exercise.name} trend={exercise.trend} assisted={exercise.weightConvention === 'assisted_load'} timed={exercise.timed} />
                        <table className="mb-2 w-full px-4 text-sm tabular-nums">
                          <caption className="px-3 pb-1 text-left text-xs text-zinc-400">
                            Nejlepší série v posledních trénincích
                            {exercise.weightConvention === 'added_load' && '. Odhad 1RM počítá s tělesnou váhou, bez ní chybí.'}
                            {exercise.weightConvention === 'assisted_load' && '. Váha je dopomoc: méně je lépe, odhad 1RM se nepočítá.'}
                          </caption>
                          <tbody>
                            {exercise.trend.slice(-TREND_ROWS).reverse().map((point) => (
                              <tr key={point.sessionId} className="border-t border-zinc-800">
                                <td className="py-1 pl-3 text-zinc-400">{shortDate.format(new Date(point.completedAt))}</td>
                                <td className="py-1 text-right">{setLabel(point)}</td>
                                <td className="py-1 pr-3 text-right text-zinc-400">{point.e1rm === null ? '–' : `1RM ${kg(point.e1rm)}`}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-zinc-400">
                  Odhad 1RM (Epley) jen ze sérií s 1–10 opakováními. Každý stroj má u cviku vlastní řadu, protože zátěž na různých strojích není srovnatelná.
                </p>
              </section>
            </>
          );
        })()}
    </Screen>
  );
}
