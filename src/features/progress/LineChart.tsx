import { formatNumber } from '../../lib/numbers';

export interface ChartPoint {
  /** Milliseconds since the epoch; the horizontal axis is real time. */
  t: number;
  value: number;
}

const dayMonth = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric' });
const dayMonthYear = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', year: '2-digit' });
const round = (value: number) => formatNumber(Math.round(value * 10) / 10);

/**
 * A line over time. Points sit where their dates are, so a three-week gap looks like one. With fewer
 * than two points there is nothing to draw and the caller says so.
 */
export function LineChart({
  points,
  label,
  format = round,
  unit = '',
  height = 170,
  baseline,
}: {
  points: readonly ChartPoint[];
  /** What the line shows, for screen readers: "Hack Squat, síla". */
  label: string;
  format?: (value: number) => string;
  unit?: string;
  height?: number;
  /** A value drawn as a dashed reference line and always kept in view (zero for a change in percent). */
  baseline?: number;
}) {
  if (points.length < 2) return null;
  const width = 320;
  const left = 8;
  const right = 50;
  const top = 14;
  const bottom = 24;
  const values = points.map((p) => p.value);
  const min = Math.min(...values, baseline ?? Infinity);
  const max = Math.max(...values, baseline ?? -Infinity);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const span = last.t - first.t || 1;
  const x = (t: number) => left + ((t - first.t) / span) * (width - left - right);
  // A flat series sits in the middle instead of on the floor.
  const y = (value: number) => (max === min ? (top + height - bottom) / 2 : top + (1 - (value - min) / (max - min)) * (height - top - bottom));
  const date = new Date(first.t).getFullYear() === new Date(last.t).getFullYear() ? dayMonth : dayMonthYear;
  const withUnit = (value: number) => `${format(value)}${unit && ` ${unit}`}`;
  // The last value is labelled next to its point; the axis labels step aside when they would collide.
  const lastY = y(last.value);
  const apart = (edge: number) => Math.abs(lastY - edge) > 14;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${label}: z ${withUnit(first.value)} (${date.format(first.t)}) na ${withUnit(last.value)} (${date.format(last.t)}), ${points.length} tréninků`}
      className="w-full"
    >
      <line x1={left} x2={width - right} y1={top} y2={top} className="stroke-zinc-800" />
      <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} className="stroke-zinc-800" />
      {baseline !== undefined && max !== min && (
        <line x1={left} x2={width - right} y1={y(baseline)} y2={y(baseline)} strokeDasharray="3 4" className="stroke-zinc-600" />
      )}
      <polyline
        points={points.map((p) => `${x(p.t)},${y(p.value)}`).join(' ')}
        fill="none"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        className="stroke-emerald-400"
      />
      {points.map((p) => (
        <circle key={p.t} cx={x(p.t)} cy={y(p.value)} r={points.length > 30 ? 2 : 3.5} strokeWidth={1.5} className="fill-emerald-400 stroke-zinc-900">
          <title>
            {date.format(p.t)}: {withUnit(p.value)}
          </title>
        </circle>
      ))}
      {max !== min && apart(top) && (
        <text x={width - right + 8} y={top + 4} className="fill-zinc-400 text-[11px] tabular-nums">
          {format(max)}
        </text>
      )}
      {max !== min && apart(height - bottom) && (
        <text x={width - right + 8} y={height - bottom + 4} className="fill-zinc-400 text-[11px] tabular-nums">
          {format(min)}
        </text>
      )}
      <text x={width - right + 8} y={lastY + 4} className="fill-zinc-100 text-[12px] font-semibold tabular-nums">
        {format(last.value)}
      </text>
      <text x={left} y={height - 6} className="fill-zinc-400 text-[11px]">
        {date.format(first.t)}
      </text>
      <text x={width - right} y={height - 6} textAnchor="end" className="fill-zinc-400 text-[11px]">
        {date.format(last.t)}
      </text>
    </svg>
  );
}
