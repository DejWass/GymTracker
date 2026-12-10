import { formatNumber } from '../../lib/numbers';
import type { HistorySession } from '../history/types';
import type { TrackingType, WeightConvention } from '../plans/types';
import type { PreviousSet, SetTarget } from './types';

/** Step of the weight when the member has not set their own for the exercise. */
export const DEFAULT_STEP_KG = 2.5;
/** Steps offered for an exercise: small plates, dumbbell racks, machine stacks. */
export const STEP_CHOICES_KG = [0.5, 1, 1.25, 2, 2.5, 5, 10] as const;
export const STEP_MIN_KG = 0.25;
export const STEP_MAX_KG = 25;

/** This many workouts in a row on the same weight without more repetitions count as standing still. */
export const STALL_SESSIONS = 3;
const DELOAD_FACTOR = 0.9;
const HOLD_STEP_SECONDS = 5;

export type GoalKind = 'addWeight' | 'lessAssistance' | 'addReps' | 'holdLonger' | 'keepReserve' | 'allSets' | 'levelUp' | 'deload';

/** What to aim for today, set by set. A hint only: it never fills in or changes logged values by itself. */
export interface Goal {
  kind: GoalKind;
  /** One entry per prescribed working set. Weights keep the sign of last time (negative: assistance). */
  sets: PreviousSet[];
  /** How much the weight moves, for `addWeight` and `lessAssistance`. */
  byKg?: number;
}

export interface GoalInput {
  /** Completed working sets of the last workout with this exercise on this machine. */
  previous: readonly PreviousSet[];
  target: Pick<SetTarget, 'sets' | 'repsMin' | 'repsMax' | 'rirMin'>;
  weightConvention: WeightConvention;
  trackingType?: TrackingType;
  stepKg: number;
  /** See `isStalled`. */
  stalled?: boolean;
}

const round = (kg: number) => Math.round(kg * 100) / 100;

/** A valid step, or null: a positive number of kilograms within what plates and stacks come in. */
export function toStep(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = round(value);
  return rounded >= STEP_MIN_KG && rounded <= STEP_MAX_KG ? rounded : null;
}

/** About a tenth lighter, on the grid of the step, and always lighter than `kg`. Null when nothing lighter is left. */
function lighter(kg: number, stepKg: number): number | null {
  let next = round(Math.round((kg * DELOAD_FACTOR) / stepKg) * stepKg);
  if (next >= kg) next = round(kg - stepKg);
  return next > 0 ? next : null;
}

/**
 * Double progression from last time's sets: more repetitions on the same weight until every
 * prescribed set is at the top of the range, then more weight and back to the bottom of it.
 *
 * - RIR decides only where it was logged: a set without it is judged by its repetitions alone.
 * - At the top but with less in reserve than prescribed: the same again, with the reserve.
 * - Standing still (`stalled`): about a tenth off and up again. Not for assistance or holds.
 * - The load went up during last time's workout and never back down (25, 27.5, 27.5): every set
 *   aims at the hardest load, building on the sets done with it; the others aim at the fewest
 *   repetitions reached there. Loads that went down (a back-off set) are kept set by set.
 * - Null when last time gives nothing to build on.
 */
export function todaysGoal(input: GoalInput): Goal | null {
  const { previous, target, stepKg } = input;
  const count = Math.max(1, target.sets);
  const last = previous[previous.length - 1];
  if (!last) return null;
  const timed = input.trackingType === 'duration';
  const amount = (s: PreviousSet) => (timed ? (s.durationSeconds ?? null) : s.reps);
  // Less assistance is the harder set; a negative added load is assistance too, and there more is harder as well.
  const harder = (a: number, b: number) => (input.weightConvention === 'assisted_load' ? a < b : a > b);
  const loads = previous.map((s) => s.weightKg);
  const climbed =
    loads.every((kg) => kg !== null) && loads.some((kg) => kg !== loads[0]) && loads.every((kg, i) => i === 0 || !harder(loads[i - 1]!, kg!));
  // After a climb only the sets on the hardest load (the last one's) are built on.
  const done = climbed ? previous.filter((s) => s.weightKg === last.weightKg) : previous;
  // A set missing last time is aimed at what the last done one reached; after a climb, at the fewest reached on that load.
  const filler = climbed ? done.reduce((a, b) => ((amount(b) ?? 0) < (amount(a) ?? 0) ? b : a)) : last;
  const base = Array.from({ length: count }, (_, i) => done[i] ?? filler);
  if (base.some((s) => amount(s) === null || (!timed && s.weightKg === null))) return null;

  const withAmount = (weightKg: number | null, value: number): PreviousSet => ({
    weightKg,
    reps: timed ? null : value,
    durationSeconds: timed ? value : null,
    rir: null,
  });
  const complete = done.length >= count;
  const atTop = complete && base.every((s) => amount(s)! >= target.repsMax);
  const assisted = input.weightConvention === 'assisted_load' || base.some((s) => (s.weightKg ?? 0) < 0);

  if (atTop) {
    const reserveKept = timed || base.every((s) => s.rir === null || s.rir >= target.rirMin);
    if (!reserveKept) return { kind: 'keepReserve', sets: base.map((s) => withAmount(s.weightKg, amount(s)!)) };
    // A hold without load has no weight to add, and assistance that is already gone has nothing to take off.
    if (base.some((s) => s.weightKg === null)) return null;
    if (assisted && base.every((s) => s.weightKg === 0)) return null;
    const next = (kg: number) => (assisted ? Math.sign(kg) * Math.max(0, round(Math.abs(kg) - stepKg)) : round(kg + stepKg));
    return {
      kind: assisted ? 'lessAssistance' : 'addWeight',
      sets: base.map((s) => withAmount(next(s.weightKg!), target.repsMin)),
      byKg: stepKg,
    };
  }

  if (input.stalled === true && !assisted && !timed) {
    const lighterSets = base.map((s) => lighter(s.weightKg!, stepKg));
    if (lighterSets.every((kg) => kg !== null)) {
      return { kind: 'deload', sets: lighterSets.map((kg) => withAmount(kg, target.repsMax)) };
    }
  }

  let raised = false;
  const sets = base.map((s, i) => {
    const value = amount(s)!;
    if (i >= done.length || value >= target.repsMax) return withAmount(s.weightKg, value);
    raised = true;
    return withAmount(s.weightKg, timed ? Math.min(target.repsMax, value + HOLD_STEP_SECONDS) : value + 1);
  });
  return { kind: climbed && !complete ? 'levelUp' : raised ? (timed ? 'holdLonger' : 'addReps') : 'allSets', sets };
}

/** The goal for the working set at `index` (0-based); sets beyond the prescription aim at the last one. */
export const goalForSet = (goal: Goal, index: number): PreviousSet | null => goal.sets[index] ?? goal.sets[goal.sets.length - 1] ?? null;

/**
 * True when the last `STALL_SESSIONS` workouts of the exercise on this machine (null: without one)
 * used the same top weight and neither of the later ones gave more repetitions than the first.
 * Assistance and holds are left out: less help or a longer hold is progress the weight does not show.
 */
export function isStalled(
  sessions: readonly HistorySession[],
  exercise: { exerciseId: string; weightConvention: WeightConvention },
  equipmentId: string | null,
): boolean {
  if (exercise.weightConvention === 'assisted_load') return false;
  const newestFirst = [...sessions].sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt));
  const recent: Array<{ topKg: number; reps: number }> = [];
  for (const session of newestFirst) {
    const sets = session.sets.filter(
      (s) =>
        s.exerciseId === exercise.exerciseId &&
        s.weightConvention === exercise.weightConvention &&
        (s.equipmentId ?? null) === equipmentId &&
        s.completed && !s.warmup && !s.dropSet,
    );
    if (sets.length === 0) continue;
    if (sets.some((s) => s.trackingType === 'duration' || s.weightKg === null || s.weightKg < 0 || s.reps === null)) return false;
    recent.push({ topKg: Math.max(...sets.map((s) => s.weightKg!)), reps: sets.reduce((sum, s) => sum + s.reps!, 0) });
    if (recent.length === STALL_SESSIONS) break;
  }
  if (recent.length < STALL_SESSIONS) return false;
  const oldest = recent[recent.length - 1]!;
  return recent.every((r) => r.topKg === oldest.topKg && r.reps <= oldest.reps);
}

/** Why the goal is what it is, in one short sentence for the card. */
export function goalReason(goal: Goal, target: Pick<SetTarget, 'rirMin'>): string {
  switch (goal.kind) {
    case 'addWeight':
      return `Minule všechny série na horní hranici. Přidej ${formatNumber(goal.byKg ?? DEFAULT_STEP_KG)} kg.`;
    case 'lessAssistance':
      return `Minule všechny série na horní hranici. Uber ${formatNumber(goal.byKg ?? DEFAULT_STEP_KG)} kg dopomoci.`;
    case 'addReps':
      return 'Stejná váha, přidej opakování.';
    case 'holdLonger':
      return 'Stejná zátěž, vydrž déle.';
    case 'keepReserve':
      return `Opakování už máš, minule ale bez rezervy. Zopakuj to s RIR aspoň ${target.rirMin}.`;
    case 'allSets':
      return 'Minule chyběla série. Dnes udělej všechny.';
    case 'levelUp':
      return 'Minule šla zátěž během tréninku nahoru. Dnes všechny série na té těžší.';
    case 'deload':
      return 'Tři tréninky bez posunu. Uber váhu a jdi znovu nahoru.';
  }
}

/** The same in a few characters, next to the numbers; null where the marked numbers say it all. */
export function goalNote(goal: Goal, target: Pick<SetTarget, 'rirMin'>): string | null {
  switch (goal.kind) {
    case 'addWeight':
      return `+${formatNumber(goal.byKg ?? DEFAULT_STEP_KG)} kg`;
    case 'lessAssistance':
      return `−${formatNumber(goal.byKg ?? DEFAULT_STEP_KG)} kg dopomoci`;
    case 'keepReserve':
      return `RIR ≥ ${target.rirMin}`;
    case 'allSets':
      return 'všechny série';
    case 'levelUp':
      return 'vše na těžší';
    case 'deload':
      return 'bez posunu, uber';
    case 'addReps':
    case 'holdLonger':
      return null;
  }
}
