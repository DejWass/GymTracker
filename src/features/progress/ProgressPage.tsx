import { formatNumber } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { OfflineNote } from '../history/HistoryPage';
import { getHistory } from '../history/repository';
import { conventionLabel, muscleLabel } from '../plans/format';
import { exerciseStats, weeklySetsByMuscle, type TrendPoint } from './stats';

const shortDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });
const kg = (value: number | null) => (value === null ? '–' : formatNumber(Math.round(value * 10) / 10));
const setLabel = (p: TrendPoint) => `${kg(p.weightKg)} × ${p.reps ?? '–'}`;
const TREND_ROWS = 6;

export function ProgressPage() {
  const userId = useUserId();
  const history = useAsync(userId, () => getHistory(userId));

  return (
    <Screen nav>
      <h1 className="pb-3 text-xl font-bold">Progres</h1>

      {history.status === 'loading' && (
        <p role="status" className="pt-8 text-center text-zinc-400">
          Počítám…
        </p>
      )}
      {history.status === 'error' && <ErrorNote>Data se nepodařilo načíst.</ErrorNote>}

      {history.status === 'ready' &&
        (() => {
          const { sessions, offline } = history.data;
          if (sessions.length === 0) return <p className="pt-8 text-center text-zinc-400">Zatím žádný dokončený trénink.</p>;
          const volume = weeklySetsByMuscle(sessions, new Date());
          const stats = exerciseStats(sessions);
          return (
            <>
              {offline && <OfflineNote />}
              <section aria-labelledby="volume-heading" className="rounded-2xl bg-zinc-900 p-3">
                <h2 id="volume-heading" className="font-semibold">
                  Série za týden podle partií
                </h2>
                <p className="text-xs text-zinc-400">Jen dokončené pracovní série, počítané na hlavní partii cviku.</p>
                <table className="mt-2 w-full text-sm tabular-nums">
                  <thead>
                    <tr className="text-xs text-zinc-400">
                      <th scope="col" className="py-1 text-left font-normal">
                        Partie
                      </th>
                      {volume.weeks.map((week, index) => (
                        <th key={week.getTime()} scope="col" className="w-12 py-1 text-right font-normal">
                          {index === volume.weeks.length - 1 ? 'teď' : `od ${shortDate.format(week)}`}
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
                          <td key={index} className={`py-1.5 text-right ${index === row.sets.length - 1 ? 'font-semibold' : 'text-zinc-400'}`}>
                            {count}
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
                <ul className="divide-y divide-zinc-800 rounded-2xl bg-zinc-900">
                  {stats.map((exercise) => (
                    <li key={exercise.key}>
                      <details>
                        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2">
                          <span>
                            <span className="font-medium">{exercise.name}</span>
                            <span className="block text-xs text-zinc-400">{conventionLabel(exercise.weightConvention)}</span>
                          </span>
                          <span className="shrink-0 text-right text-sm tabular-nums">
                            <span className="block">nejlepší {setLabel(exercise.best)}</span>
                            <span className="block text-xs text-zinc-400">
                              {exercise.best.e1rm === null ? 'odhad 1RM není' : `odhad 1RM ${kg(exercise.best.e1rm)} kg`}
                            </span>
                          </span>
                        </summary>
                        <table className="mb-2 w-full px-4 text-sm tabular-nums">
                          <caption className="px-4 pb-1 text-left text-xs text-zinc-400">
                            Nejlepší série v posledních trénincích
                            {exercise.weightConvention === 'added_load' && '. Odhad 1RM počítá s tělesnou váhou, bez ní chybí.'}
                          </caption>
                          <tbody>
                            {exercise.trend.slice(-TREND_ROWS).reverse().map((point) => (
                              <tr key={point.sessionId} className="border-t border-zinc-800">
                                <td className="py-1 pl-4 text-zinc-400">{shortDate.format(new Date(point.completedAt))}</td>
                                <td className="py-1 text-right">{setLabel(point)}</td>
                                <td className="py-1 pr-4 text-right text-zinc-400">{point.e1rm === null ? '–' : `1RM ${kg(point.e1rm)}`}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-zinc-400">
                  Odhad 1RM (Epley) jen ze sérií s 1–10 opakováními. Zátěž na strojích není mezi různými stroji srovnatelná.
                </p>
              </section>
            </>
          );
        })()}
    </Screen>
  );
}
