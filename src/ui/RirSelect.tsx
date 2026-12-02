interface Props {
  label: string;
  rir: number | null;
  /** True when the lifter cannot tell how many reps were left. */
  unknown: boolean;
  disabled?: boolean;
  onCommit: (value: { rir: number | null; rirUnknown: boolean }) => void;
}

const UNKNOWN = '?';
const values = Array.from({ length: 11 }, (_, n) => n);

/** Reps in reserve: empty, 0–10, or "?" for "I do not know". */
export function RirSelect({ label, rir, unknown, disabled, onCommit }: Props) {
  return (
    <select
      aria-label={label}
      disabled={disabled}
      value={unknown ? UNKNOWN : rir === null ? '' : String(rir)}
      onChange={(e) => {
        const text = e.target.value;
        if (text === UNKNOWN) onCommit({ rir: null, rirUnknown: true });
        else onCommit({ rir: text === '' ? null : Number(text), rirUnknown: false });
      }}
      className="min-h-12 w-full min-w-0 appearance-none rounded-xl border border-zinc-700 bg-zinc-950 px-1 text-center text-lg tabular-nums text-zinc-100 [text-align-last:center] disabled:opacity-50"
    >
      <option value="">–</option>
      {values.map((n) => (
        <option key={n} value={n}>
          {n}
        </option>
      ))}
      <option value={UNKNOWN}>?</option>
    </select>
  );
}
