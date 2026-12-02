import type { Equipment } from './types';

/** Case and diacritics do not matter when searching: "lytka" finds "Lýtka". */
export const searchKey = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();

/** Favourites first, then by name. `query` narrows the list to names (or makers) containing it. */
export function orderEquipment(list: readonly Equipment[], query = ''): Equipment[] {
  const wanted = searchKey(query);
  return list
    .filter((e) => wanted === '' || searchKey(`${e.name} ${e.manufacturer ?? ''}`).includes(wanted))
    .sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name, 'cs'));
}

/** True when a machine of that name already exists, so the list does not offer to add it again. */
export const hasName = (list: readonly Equipment[], name: string) => list.some((e) => searchKey(e.name) === searchKey(name));
