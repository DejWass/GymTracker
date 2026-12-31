import { ChevronLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatNumber } from '../../lib/numbers';
import { useAsync } from '../../lib/use-async';
import { ErrorNote } from '../../ui/controls';
import { Screen } from '../../ui/Screen';
import { useUserId } from '../auth/auth-context';
import { OfflineNote } from '../history/HistoryPage';
import { getFullHistory } from '../history/repository';
import type { HistorySet } from '../history/types';
import { conventionLabel, muscleLabel } from '../plans/format';
import { buildSeries, change, lowerIsBetter, measuresOf, periodStart, pointsOf, record, seriesPath, setsWithDrops, type Change, type Measure, type Series, type SeriesSession } from './improvement';
import { LineChart } from './LineChart';

const longDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: '2-digit' });
const round = (value: number) => formatNumber(Math.round(value * 10) / 10);
const signed = (value: number) => `${value > 0 ? '+' : value < 0 ? '−' : ''}${round(Math.abs(value))}`;

const measureLabel = (series: Series, measure: Measure) =>
  measure === 'strength' ? 'Síla' : measure === 'volume' ? 'Objem' : measure === 'duration' ? 'Výdrž' : series.weightConvention === 'assisted_load' ? 'Dopomoc' : 'Váha';

const measureNote = (series: Series, measure: Measure) =>
  measure === 'strength'
    ? 'Odhad 1RM z nejlepší série tréninku v kg. Pro vývoj se počítají všechny série, opakování nad 20 už odhad nezvyšují.'
    : measure === 'volume'
      ? 'Váha × opakování za všechny pracovní série tréninku včetně shazovaček, v kg.'
      : measure === 'duration'
        ? 'Nejdelší výdrž tréninku v sekundách.'
        : series.weightConvention === 'assisted_load'
          ? 'Nejmenší dopomoc tréninku v kg. Méně je lépe.'
          : 'Nejtěžší série tréninku v kg.';

const setText = (set: HistorySet) =>
  set.trackingType === 'duration'
    ? set.weightKg
      ? `${formatNumber(set.weightKg)} kg × ${set.durationSeconds ?? '–'} s`
      : `${set.durationSeconds ?? '–'} s`
    : `${set.weightKg === null ? '–' : formatNumber(set.weightKg)} × ${set.reps ?? '–'}`;

/** "21,25 × 7 → 3/3": the set, then the repetitions of the drop sets after it. */
const workoutText = (session: SeriesSession) =>
  setsWithDrops(session)
    .map(({ set, drops }) => setText(set) + (drops.length > 0 ? ` → ${drops.map((d) => d.reps ?? '–').join('/')}` : ''))
    .join(' · ');

function ChangeTile({ title, result, unit, lower }: { title: string; result: Change | null; unit: string; lower: boolean }) {
  const good = result !== null && result.diff !== 0 && result.diff > 0 !== lower;
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2">
      <dt className="text-xs text-zinc-400">{title}</dt>
      <dd className={`text-lg font-semibold tabular-nums ${good ? 'text-emerald-300' : ''}`}>
        {result === null ? '–' : `${signed(result.diff)} ${unit}`}
        {result?.pct != null && <span className="block text-xs font-normal text-zinc-400">{signed(result.pct * 100)} %</span>}
        {result === null && <span className="block text-xs font-normal text-zinc-400">málo tréninků</span>}
      </dd>
    </div>
  );
}

export function SeriesPage() {
  const userId = useUserId();
  const key = useParams().key ?? '';
  const history = useAsync(userId, () => getFullHistory(userId));
  const [chosen, setChosen] = useState<Measure | null>(null);

  const back = (
    <Link to="/progres" className="-ml-2 flex min-h-11 w-fit items-center gap-0.5 pr-2 text-sm text-zinc-300">
      <ChevronLeft aria-hidden className="size-5" />
      Progres
    </Link>
  );

  if (history.status !== 'ready') {
    return (
      <Screen nav>
        {back}
        {history.status === 'loading' ? (
          <p role="status" className="pt-8 text-center text-zinc-400">
            Počítám…
          </p>
        ) : (
          <ErrorNote>Data se nepodařilo načíst.</ErrorNote>
        )}
      </Screen>
    );
  }

  const all = buildSeries(history.data.sessions);
  const series = all.find((s) => s.key === key);
  if (!series) {
    return (
      <Screen nav>
        {back}
        <p className="pt-8 text-center text-zinc-400">K tomuhle cviku tu nejsou žádné dokončené série.</p>
      </Screen>
    );
  }

  // Other machines (or another way of counting the weight) of the same exercise.
  const siblings = all.filter((s) => s.exerciseId === series.exerciseId).sort((a, b) => (a.equipment ?? '').localeCompare(b.equipment ?? '', 'cs'));
  const measures = measuresOf(series);
  const measure = chosen !== null && measures.includes(chosen) ? chosen : measures[0];
  const points = measure ? pointsOf(series, measure) : [];
  const lower = measure ? lowerIsBetter(series, measure) : false;
  const unit = measure === 'duration' ? 's' : 'kg';
  const top = record(points, lower);
  const now = new Date();

  return (
    <Screen nav>
      <header className="pb-3">
        {back}
        <h1 className="text-2xl font-bold">{series.name}</h1>
        <p className="text-sm text-zinc-400">
          {muscleLabel(series.primaryMuscle)} · {conventionLabel(series.weightConvention)} · {series.equipment ?? 'bez stroje'}
        </p>
      </header>

      {history.data.offline && <OfflineNote />}

      {siblings.length > 1 && (
        <nav aria-label="Stroj" className="mb-3 flex gap-2 overflow-x-auto pb-1">
          {siblings.map((s) => (
            <Link
              key={s.key}
              to={seriesPath(s.key)}
              replace
              aria-current={s.key === series.key ? 'page' : undefined}
              className="flex min-h-11 shrink-0 items-center rounded-lg border border-zinc-700 px-3 text-sm font-semibold text-zinc-300 aria-[current=page]:border-emerald-400 aria-[current=page]:bg-emerald-500/15 aria-[current=page]:text-emerald-200"
            >
              {s.equipment ?? 'Bez stroje'}
              {s.weightConvention !== series.weightConvention && ` (${conventionLabel(s.weightConvention)})`}
            </Link>
          ))}
        </nav>
      )}

      {measure && (
        <section aria-labelledby="trend-heading" className="rounded-xl border border-zinc-800 bg-zinc-900 p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 id="trend-heading" className="font-semibold">
              Vývoj
            </h2>
            {measures.length > 1 && (
              <div role="group" aria-label="Co graf ukazuje" className="flex gap-1">
                {measures.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={m === measure}
                    onClick={() => setChosen(m)}
                    className="min-h-11 rounded-lg border border-zinc-700 px-3 text-sm font-semibold text-zinc-300 aria-pressed:border-emerald-400 aria-pressed:bg-emerald-500/15 aria-pressed:text-emerald-200"
                  >
                    {measureLabel(series, m)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {points.length >= 2 ? (
            <div className="pt-2">
              <LineChart points={points} label={`${series.name}, ${measureLabel(series, measure).toLowerCase()}`} unit={unit} />
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-zinc-400">Graf se ukáže po druhém tréninku tohoto cviku{series.equipment ? ' na tomto stroji' : ''}.</p>
          )}
          <p className="text-xs text-zinc-400">{measureNote(series, measure)}</p>
        </section>
      )}

      {measure && (
        <dl className="mt-3 grid grid-cols-3 gap-2">
          <ChangeTile title="Od začátku" result={change(points, null)} unit={unit} lower={lower} />
          <ChangeTile title="Poslední 4 týdny" result={change(points, periodStart('4w', now))} unit={unit} lower={lower} />
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2">
            <dt className="text-xs text-zinc-400">{lower ? 'Nejméně' : 'Rekord'}</dt>
            <dd className="text-lg font-semibold tabular-nums">
              {top ? `${round(top.value)} ${unit}` : '–'}
              {top && <span className="block text-xs font-normal text-zinc-400">{longDate.format(top.t)}</span>}
            </dd>
          </div>
        </dl>
      )}

      <section aria-labelledby="workouts-heading" className="mt-4">
        <h2 id="workouts-heading" className="pb-2 font-semibold">
          Tréninky ({series.sessions.length})
        </h2>
        <ul aria-label="Tréninky cviku" className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900">
          {[...series.sessions].reverse().map((s) => (
            <li key={s.sessionId}>
              <Link to={`/historie/${s.sessionId}`} className="flex min-h-12 items-baseline gap-3 px-3 py-2 active:bg-zinc-800">
                <span className="w-[4.5rem] shrink-0 text-sm whitespace-nowrap text-zinc-400 tabular-nums">{longDate.format(new Date(s.completedAt))}</span>
                <span className="text-sm tabular-nums">
                  {workoutText(s)}
                  {s.dropVolumeKg !== null && s.volumeKg !== null && (
                    <span className="block text-xs text-zinc-400">
                      objem {round(s.volumeKg)} kg, z toho shazovačky {round(s.dropVolumeKg)} kg
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-zinc-400">Dokončené pracovní série, za šipkou opakování shazovaček. Shazovačky se počítají jen do objemu, zahřívací série nikam.</p>
      </section>
    </Screen>
  );
}
