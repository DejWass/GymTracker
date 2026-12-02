import { Minus, Plus } from 'lucide-react';

interface Props {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  /** Shown instead of the bare number, e.g. "3 min". */
  display?: string;
}

const button = 'flex size-11 shrink-0 items-center justify-center rounded-lg border border-zinc-700 text-zinc-100 active:bg-zinc-800';

/** A number changed by two thumb-sized buttons; the caller keeps it in range. */
export function Stepper({ label, value, onChange, step = 1, display }: Props) {
  return (
    <div role="group" aria-label={label}>
      <p aria-hidden className="pb-1 text-xs text-zinc-400">
        {label}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" className={button} aria-label={`Méně: ${label}`} onClick={() => onChange(value - step)}>
          <Minus aria-hidden className="size-5" />
        </button>
        <output className="min-w-0 flex-1 text-center text-lg font-semibold tabular-nums">{display ?? value}</output>
        <button type="button" className={button} aria-label={`Více: ${label}`} onClick={() => onChange(value + step)}>
          <Plus aria-hidden className="size-5" />
        </button>
      </div>
    </div>
  );
}
