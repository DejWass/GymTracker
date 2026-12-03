/**
 * A workout outside the plan is stored under this day label. No plan day may carry it, so the label
 * alone tells the two apart and the rotation of plan days can ignore it.
 */
export const FREE_LABEL = 'Volný';

export const isFreeLabel = (label: string) => label.trim().toLowerCase() === FREE_LABEL.toLowerCase();

/** "Trénink A", or "Volný trénink" for one outside the plan. */
export const workoutTitle = (dayLabel: string) => (isFreeLabel(dayLabel) ? 'Volný trénink' : `Trénink ${dayLabel}`);

/** The same inside a sentence: "trénink A", "volný trénink". */
export const workoutName = (dayLabel: string) => (isFreeLabel(dayLabel) ? 'volný trénink' : `trénink ${dayLabel}`);

/** Short mark for the square next to a workout in a list. */
export const dayBadge = (dayLabel: string) => (isFreeLabel(dayLabel) ? 'V' : dayLabel);
