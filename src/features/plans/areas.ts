/** Body areas a user thinks in ("my legs hurt"), mapped to the catalog's primary muscles. */
export const AREAS = [
  { key: 'legs', label: 'Nohy', muscles: ['quadriceps', 'hamstrings', 'glutes', 'adductors', 'calves'] },
  { key: 'back', label: 'Záda', muscles: ['lats', 'upper_back', 'lower_back'] },
  { key: 'chest', label: 'Prsa', muscles: ['chest'] },
  { key: 'shoulders', label: 'Ramena', muscles: ['front_delts', 'lateral_delts', 'rear_delts'] },
  { key: 'arms', label: 'Paže', muscles: ['biceps', 'triceps'] },
  { key: 'core', label: 'Břicho', muscles: ['abs'] },
] as const;

export type AreaKey = (typeof AREAS)[number]['key'];

export const areaOf = (muscle: string): AreaKey | null =>
  AREAS.find((a) => (a.muscles as readonly string[]).includes(muscle))?.key ?? null;
