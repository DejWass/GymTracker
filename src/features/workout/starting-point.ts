import { defaultEquipment } from '../equipment/order';
import type { Equipment } from '../equipment/types';
import type { HistorySession } from '../history/types';
import type { WeightConvention } from '../plans/types';
import { lastOnEquipment } from '../progress/stats';
import type { ChosenEquipment } from './draft';
import type { PreviousSet } from './types';

export type Performed = { exerciseId: string; weightConvention: WeightConvention };

/** What an exercise starts from: last time's sets and the machine to fill in when last time names none. */
export interface StartingPoint {
  previous: Map<string, PreviousSet[]>;
  defaultEquipment: Map<string, ChosenEquipment>;
  /** The machine set in the plan: the exercise starts on it whatever the numbers say. */
  plannedEquipment: Map<string, ChosenEquipment>;
}

/**
 * Decides the machine each exercise starts on and the numbers that go with it.
 *
 * A machine chosen in the plan (`planned`) always wins. Otherwise the machine from the last workout
 * stays, and an exercise whose last workout names none gets the default one (see `defaultEquipment`).
 * Numbers stay per machine: when the chosen machine has a history of its own, that is what is shown;
 * numbers logged without a machine are taken over until then; another machine's are never used.
 */
export function withDefaultEquipment(input: {
  machines: readonly Equipment[];
  sessions: readonly HistorySession[];
  exercises: readonly Performed[];
  previous: ReadonlyMap<string, PreviousSet[]>;
  /** Keyed by exercise id: the machine set in the plan. */
  planned?: ReadonlyMap<string, ChosenEquipment>;
}): StartingPoint {
  const result: StartingPoint = { previous: new Map(input.previous), defaultEquipment: new Map(), plannedEquipment: new Map(input.planned) };
  for (const exercise of input.exercises) {
    const last = result.previous.get(exercise.exerciseId) ?? [];
    const lastMachine = last.find((p) => p.equipment || p.equipmentId)?.equipmentId ?? null;
    const planned = input.planned?.get(exercise.exerciseId) ?? null;
    if (planned ? lastMachine === planned.id : lastMachine !== null || last.some((p) => p.equipment)) continue;

    const machine = planned ?? defaultEquipment(input.machines, exercise.exerciseId);
    if (!machine) continue;
    result.defaultEquipment.set(exercise.exerciseId, { id: machine.id, name: machine.name });
    const own = lastOnEquipment(input.sessions, exercise, machine.id);
    if (own.previous.length > 0) {
      result.previous.set(exercise.exerciseId, own.previous);
    } else if (lastMachine !== null) {
      // Last time was on another machine: its numbers are no baseline here. What was logged without a machine is.
      result.previous.set(exercise.exerciseId, lastOnEquipment(input.sessions, exercise, null).previous);
    }
  }
  return result;
}
