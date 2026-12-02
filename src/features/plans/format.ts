import type { PlanDay, PlanExercise, WeightConvention } from './types';

const muscles: Record<string, string> = {
  chest: 'prsa',
  quadriceps: 'kvadricepsy',
  lats: 'latissimy',
  hamstrings: 'hamstringy',
  glutes: 'hýždě',
  adductors: 'adduktory',
  upper_back: 'horní záda',
  lower_back: 'spodní záda',
  front_delts: 'přední delty',
  lateral_delts: 'boční delty',
  rear_delts: 'zadní delty',
  biceps: 'biceps',
  triceps: 'triceps',
  calves: 'lýtka',
  abs: 'břicho',
};

const conventions: Record<WeightConvention, string> = {
  per_hand: 'váha na ruku',
  total: 'váha celkem',
  machine: 'zátěž na stroji',
  added_load: 'přidaná zátěž',
  assisted_load: 'dopomoc (kg)',
};

/** Every muscle an exercise can have as its main one, in the order offered when adding an exercise. */
export const MUSCLES = [
  'chest', 'upper_back', 'lower_back', 'lats', 'front_delts', 'lateral_delts', 'rear_delts', 'biceps', 'triceps', 'quadriceps', 'hamstrings', 'glutes', 'adductors', 'calves', 'abs',
] as const;

export const CONVENTIONS: readonly WeightConvention[] = ['machine', 'per_hand', 'total', 'added_load', 'assisted_load'];

export const muscleLabel = (key: string) => muscles[key] ?? key;
export const conventionLabel = (key: WeightConvention) => conventions[key];

export const targetLabel = (e: PlanExercise) =>
  `${e.sets} × ${e.repsMin}–${e.repsMax}, RIR ${e.rirMin}–${e.rirMax}`;

export const restLabel = (seconds: number) =>
  seconds === 0 ? 'bez pauzy' : seconds % 60 === 0 ? `pauza ${seconds / 60} min` : `pauza ${seconds} s`;

export const workingSets = (day: PlanDay) => day.exercises.reduce((sum, e) => sum + e.sets, 0);
