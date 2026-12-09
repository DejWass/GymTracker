// Pure rules about the member's own steps of the weight, apart from the code that talks to the
// server, so they can be tested (and imported) without a Supabase client.
import { toStep } from '../workout/goal';

/** Step in kg per exercise id. An exercise without an entry moves by the default step. */
export type WeightSteps = Record<string, number>;
/** Changes not yet on the server; null takes the member's step away. */
export type StepChanges = Record<string, number | null>;

/** What the server or the phone holds, with anything that is not a usable step dropped. */
export function parseSteps(value: unknown): WeightSteps {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  const steps: WeightSteps = {};
  for (const [exerciseId, raw] of Object.entries(value)) {
    const step = toStep(raw);
    if (step !== null) steps[exerciseId] = step;
  }
  return steps;
}

export function applySteps(steps: WeightSteps, changes: StepChanges): WeightSteps {
  const next = { ...steps };
  for (const [exerciseId, raw] of Object.entries(changes)) {
    const step = toStep(raw);
    if (step === null) delete next[exerciseId];
    else next[exerciseId] = step;
  }
  return next;
}

/** `pending` without the changes that were just delivered; one changed again meanwhile stays. */
export function withoutDelivered(pending: StepChanges, delivered: StepChanges): StepChanges {
  return Object.fromEntries(Object.entries(pending).filter(([exerciseId, step]) => !(exerciseId in delivered) || delivered[exerciseId] !== step));
}
