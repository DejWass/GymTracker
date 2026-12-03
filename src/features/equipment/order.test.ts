import { describe, expect, it } from 'vitest';
import { defaultEquipment, hasName, orderEquipment, orderForExercise } from './order';
import type { Equipment } from './types';

const machine = (name: string, over: Partial<Equipment> = {}): Equipment => ({ id: name, name, manufacturer: null, note: null, mine: false, favorite: false, links: [], ...over });

describe('orderEquipment', () => {
  const list = [machine('Smith'), machine('Lýtka vsedě', { favorite: true }), machine('Hack squat'), machine('Čtyřkladka', { favorite: true }), machine('Incline Press', { manufacturer: 'Hammer Strength' })];

  it('puts favourites first and sorts the rest by Czech alphabet', () => {
    expect(orderEquipment(list).map((e) => e.name)).toEqual(['Čtyřkladka', 'Lýtka vsedě', 'Hack squat', 'Incline Press', 'Smith']);
  });

  it('searches without regard to case and diacritics, in the maker too', () => {
    expect(orderEquipment(list, 'lytka').map((e) => e.name)).toEqual(['Lýtka vsedě']);
    expect(orderEquipment(list, 'HAMMER').map((e) => e.name)).toEqual(['Incline Press']);
    expect(orderEquipment(list, 'xyz')).toEqual([]);
  });

  it('offers the machines linked to the exercise first, favourites leading both groups', () => {
    const squat = [{ exerciseId: 'hack_squat', mine: true }];
    const forSquat = [machine('Smith', { links: squat }), machine('Hack squat', { links: squat, favorite: true }), machine('Kladka', { favorite: true }), machine('Bradla')];
    const { linked, other } = orderForExercise(forSquat, 'hack_squat');
    expect(linked.map((e) => e.name)).toEqual(['Hack squat', 'Smith']);
    expect(other.map((e) => e.name)).toEqual(['Kladka', 'Bradla']);
    expect(orderForExercise(forSquat, 'rdl').linked).toEqual([]);
    expect(orderForExercise(forSquat, 'hack_squat', 'smi')).toEqual({ linked: [forSquat[0]], other: [] });
  });

  it('recognises an existing name however it is typed', () => {
    expect(hasName(list, ' lytka VSEDE ')).toBe(true);
    expect(hasName(list, 'Lýtka')).toBe(false);
  });
});

describe('defaultEquipment', () => {
  const squat = [{ exerciseId: 'hack_squat', mine: false }];

  it('is the only machine linked to the exercise', () => {
    const list = [machine('Hack squat', { links: squat }), machine('Kladka', { favorite: true })];
    expect(defaultEquipment(list, 'hack_squat')?.name).toBe('Hack squat');
    expect(defaultEquipment(list, 'rdl')).toBeNull();
    expect(defaultEquipment([], 'hack_squat')).toBeNull();
  });

  it('with several linked machines it is the only favourite among them, otherwise none', () => {
    const smith = machine('Smith', { links: squat });
    const hack = machine('Hack squat', { links: squat });
    // A favourite that is not linked to the exercise does not count.
    const cable = machine('Kladka', { favorite: true });
    expect(defaultEquipment([smith, hack, cable], 'hack_squat')).toBeNull();
    expect(defaultEquipment([smith, { ...hack, favorite: true }, cable], 'hack_squat')?.name).toBe('Hack squat');
    expect(defaultEquipment([{ ...smith, favorite: true }, { ...hack, favorite: true }], 'hack_squat')).toBeNull();
  });
});
