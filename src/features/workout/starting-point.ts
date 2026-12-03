import { defaultEquipment } from '../equipment/order';
import type { Equipment } from '../equipment/types';
import type { HistorySession } from '../history/types';
import type { WeightConvention } from '../plans/types';
import { lastOnEquipment, type Suggestion } from '../progress/stats';
import type { ChosenEquipment } from './draft';
import type { PreviousSet } from './types';

export type Performed = { exerciseId: string; weightConvention: WeightConvention };

/** What an exercise starts from: last time's sets, the hint, and the machine to fill in when last time names none. */
export interface StartingPoint {
  previous: Map<string, PreviousSet[]>;
  suggestions: Map<string, Suggestion>;
  defaultEquipment: Map<string, ChosenEquipment>;
}

/**
 * Fills in the machine for exercises whose last workout names none (see `defaultEquipment`). Numbers
 * stay per machine: when that machine has a history of its own, it replaces the numbers logged
 * without a machine; otherwise those are kept as the starting point.
 */
export function withDefaultEquipment(input: {
  machines: readonly Equipment[];
  sessions: readonly HistorySession[];
  exercises: readonly Performed[];
  previous: ReadonlyMap<string, PreviousSet[]>;
  suggestions: ReadonlyMap<string, Suggestion>;
}): StartingPoint {
  const result: StartingPoint = { previous: new Map(input.previous), suggestions: new Map(input.suggestions), defaultEquipment: new Map() };
  for (const exercise of input.exercises) {
    const last = result.previous.get(exercise.exerciseId) ?? [];
    if (last.some((p) => p.equipment || p.equipmentId)) continue;
    const machine = defaultEquipment(input.machines, exercise.exerciseId);
    if (!machine) continue;
    result.defaultEquipment.set(exercise.exerciseId, { id: machine.id, name: machine.name });
    const own = lastOnEquipment(input.sessions, exercise, machine.id);
    if (own.previous.length === 0) continue;
    result.previous.set(exercise.exerciseId, own.previous);
    if (own.suggestion) result.suggestions.set(exercise.exerciseId, own.suggestion);
    else result.suggestions.delete(exercise.exerciseId);
  }
  return result;
}
