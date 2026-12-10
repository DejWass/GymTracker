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
  // A timed set shows the seconds held where a normal one shows repetitions.
  const reps = (s: PreviousSet) => (s.durationSeconds != null ? `${s.durationSeconds} s` : String(s.reps ?? '–'));
  // A hold without any load is just its seconds.
  if (sets.every((s) => s.durationSeconds != null && !s.weightKg)) return sets.map(reps).join(' / ');
  const sameWeight = sets.every((s) => s.weightKg === sets[0]!.weightKg);
  if (sameWeight) return `${weight(sets[0]!.weightKg)} kg${suffix} × ${sets.map(reps).join(' / ')}`;
  return sets.map((s) => `${weight(s.weightKg)} kg × ${reps(s)}`).join(' · ') + suffix;
}

/**
 * One set in the short form of the card, where the unit is on the field right below: "27,5×8",
 * a hold "10×40 s", a hold without load "40 s". Split into its parts so a changed one can be marked.
 */
export function compactSet(set: PreviousSet): { weight: string | null; amount: string } {
  const timed = set.durationSeconds != null;
  return {
    weight: timed && !set.weightKg ? null : set.weightKg === null ? '–' : formatNumber(Math.abs(set.weightKg)),
    amount: timed ? `${set.durationSeconds} s` : String(set.reps ?? '–'),
  };
}
