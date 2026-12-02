import { describe, expect, it } from 'vitest';
import { hasName, orderEquipment } from './order';
import type { Equipment } from './types';

const machine = (name: string, over: Partial<Equipment> = {}): Equipment => ({ id: name, name, manufacturer: null, mine: false, favorite: false, ...over });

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

  it('recognises an existing name however it is typed', () => {
    expect(hasName(list, ' lytka VSEDE ')).toBe(true);
    expect(hasName(list, 'Lýtka')).toBe(false);
  });
});
