import { formatNumber } from '../../lib/numbers';
import type { PreviousSet } from './types';

const weight = (kg: number | null) => (kg === null ? '–' : formatNumber(Math.abs(kg)));

/**
 * "30 kg × 8 / 7 / 6" when every set used the same weight, otherwise each set on its own:
 * "30 kg × 8 · 32,5 kg × 6". Assistance (negative load) is shown as a positive number and labelled.
 */
export function formatPreviousSets(sets: readonly PreviousSet[]): string {
  if (sets.length === 0) return '';
  const assisted = sets.some((s) => (s.weightKg ?? 0) < 0);
  const suffix = assisted ? ' dopomoc' : '';
  const reps = (s: PreviousSet) => String(s.reps ?? '–');
  const sameWeight = sets.every((s) => s.weightKg === sets[0]!.weightKg);
  if (sameWeight) return `${weight(sets[0]!.weightKg)} kg${suffix} × ${sets.map(reps).join(' / ')}`;
  return sets.map((s) => `${weight(s.weightKg)} kg × ${reps(s)}`).join(' · ') + suffix;
}
