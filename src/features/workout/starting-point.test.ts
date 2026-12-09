import { describe, expect, it } from 'vitest';
import type { Equipment } from '../equipment/types';
import type { HistorySession, HistorySet } from '../history/types';
import { withDefaultEquipment } from './starting-point';
import type { PreviousSet } from './types';

const machine = (id: string, exerciseIds: string[], favorite = false): Equipment => ({
  id, name: `Machine ${id}`, manufacturer: null, note: null, mine: false, favorite, links: exerciseIds.map((exerciseId) => ({ exerciseId, mine: false })),
});

let counter = 0;
const set = (over: Partial<HistorySet> = {}): HistorySet => ({
  id: `set-${++counter}`, exerciseId: 'hack_squat', exerciseName: 'Hack Squat', weightConvention: 'machine',
  primaryMuscle: 'quadriceps', exercisePosition: 1, setNumber: 1, weightKg: 100, reps: 12, rir: 2, rirUnknown: false, equipment: null, equipmentId: null, trackingType: 'reps', durationSeconds: null, dropSet: false, completed: true, warmup: false,
  target: { sets: 1, reps_min: 8, reps_max: 12, rir_min: 2, rir_max: 3, rest_seconds: 180, skipped: false }, ...over,
});
const session = (completedAt: string, sets: HistorySet[]): HistorySession => ({
  id: `session-${completedAt}`, dayLabel: 'A', startedAt: completedAt, completedAt, bodyweightKg: null, revision: 1, pending: false, sets,
});

const squat = { exerciseId: 'hack_squat', weightConvention: 'machine' as const };
const rdl = { exerciseId: 'rdl', weightConvention: 'total' as const };
const unassigned: PreviousSet[] = [{ weightKg: 100, reps: 12, rir: 2, equipment: null, equipmentId: null }];

describe('withDefaultEquipment', () => {
  const machines = [machine('hack', ['hack_squat']), machine('smith', ['rdl']), machine('rack', ['rdl'])];

  it('fills in the only linked machine and keeps the numbers logged without one', () => {
    const start = withDefaultEquipment({
      machines, sessions: [], exercises: [squat, rdl],
      previous: new Map([['hack_squat', unassigned]]),
    });
    expect(start.defaultEquipment.get('hack_squat')).toEqual({ id: 'hack', name: 'Machine hack' });
    expect(start.previous.get('hack_squat')).toBe(unassigned);
    // Two linked machines and no favourite: left to the lifter.
    expect(start.defaultEquipment.has('rdl')).toBe(false);
  });

  it('picks the only favourite among several linked machines', () => {
    const start = withDefaultEquipment({
      machines: [machine('smith', ['rdl'], true), machine('rack', ['rdl'])], sessions: [], exercises: [rdl], previous: new Map(),
    });
    expect(start.defaultEquipment.get('rdl')?.id).toBe('smith');
  });

  it('leaves an exercise alone when last time names a machine', () => {
    const onSmith: PreviousSet[] = [{ weightKg: 80, reps: 9, rir: 2, equipment: 'Smith', equipmentId: 'eq-smith' }];
    const start = withDefaultEquipment({ machines, sessions: [], exercises: [squat], previous: new Map([['hack_squat', onSmith]]) });
    expect(start.defaultEquipment.size).toBe(0);
    expect(start.previous.get('hack_squat')).toBe(onSmith);
  });

  it('prefers the default machine\'s own history to a newer workout without a machine', () => {
    const sessions = [
      session('2026-11-20T10:00:00.000Z', [set({ weightKg: 120, reps: 9, equipment: 'Machine hack', equipmentId: 'hack' })]),
      session('2026-11-27T10:00:00.000Z', [set({ weightKg: 100, reps: 12 })]),
    ];
    const start = withDefaultEquipment({
      machines, sessions, exercises: [squat], previous: new Map([['hack_squat', unassigned]]),
    });
    expect(start.previous.get('hack_squat')).toMatchObject([{ weightKg: 120, reps: 9, equipmentId: 'hack' }]);
  });

  it('does nothing without the machine list (never loaded and offline)', () => {
    const previous = new Map([['hack_squat', unassigned]]);
    const start = withDefaultEquipment({ machines: [], sessions: [], exercises: [squat], previous });
    expect(start.defaultEquipment.size).toBe(0);
    expect(start.previous.get('hack_squat')).toBe(unassigned);
  });

  describe('a machine set in the plan', () => {
    const planned = new Map([['hack_squat', { id: 'smith', name: 'Smith' }]]);
    const onHack: PreviousSet[] = [{ weightKg: 120, reps: 9, rir: 2, equipment: 'Machine hack', equipmentId: 'hack' }];

    it('wins over the machine from last time, whose numbers are then no baseline', () => {
      const sessions = [session('2026-11-27T10:00:00.000Z', [set({ weightKg: 120, reps: 9, equipment: 'Machine hack', equipmentId: 'hack' })])];
      const start = withDefaultEquipment({ machines, sessions, exercises: [squat], previous: new Map([['hack_squat', onHack]]), planned });
      expect(start.plannedEquipment.get('hack_squat')).toEqual({ id: 'smith', name: 'Smith' });
      expect(start.previous.get('hack_squat')).toEqual([]);
    });

    it('brings its own history, or the numbers logged without a machine until it has one', () => {
      const sessions = [
        session('2026-11-20T10:00:00.000Z', [set({ weightKg: 80, reps: 12, equipment: 'Smith', equipmentId: 'smith' })]),
        session('2026-11-24T10:00:00.000Z', [set({ weightKg: 100, reps: 12 })]),
        session('2026-11-27T10:00:00.000Z', [set({ weightKg: 120, reps: 9, equipment: 'Machine hack', equipmentId: 'hack' })]),
      ];
      const own = withDefaultEquipment({ machines, sessions, exercises: [squat], previous: new Map([['hack_squat', onHack]]), planned });
      expect(own.previous.get('hack_squat')).toMatchObject([{ weightKg: 80, reps: 12, equipmentId: 'smith' }]);

      const inherited = withDefaultEquipment({ machines, sessions: sessions.slice(1), exercises: [squat], previous: new Map([['hack_squat', onHack]]), planned });
      expect(inherited.previous.get('hack_squat')).toMatchObject([{ weightKg: 100, reps: 12, equipmentId: null }]);
    });

    it('changes nothing when last time was already on it, and applies without any history', () => {
      const onSmith: PreviousSet[] = [{ weightKg: 80, reps: 9, rir: 2, equipment: 'Smith', equipmentId: 'smith' }];
      const same = withDefaultEquipment({ machines, sessions: [], exercises: [squat], previous: new Map([['hack_squat', onSmith]]), planned });
      expect(same.previous.get('hack_squat')).toBe(onSmith);
      const fresh = withDefaultEquipment({ machines, sessions: [], exercises: [squat, rdl], previous: new Map(), planned });
      expect(fresh.plannedEquipment.get('hack_squat')?.id).toBe('smith');
      expect(fresh.plannedEquipment.has('rdl')).toBe(false);
    });
  });
});
