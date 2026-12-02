import { describe, expect, it } from 'vitest';
import { equipmentSql, parseCsv, readEquipmentCsv } from './import-csv';

describe('machine sheet', () => {
  it('reads semicolons, commas and tabs, quotes and a byte order mark', () => {
    expect(parseCsv('\uFEFFstroj;vyrobce\r\nSmith;"Life; Fitness"\r\n')).toEqual([['stroj', 'vyrobce'], ['Smith', 'Life; Fitness']]);
    expect(parseCsv('stroj,poznamka\n"Kladka ""dvojitá""","dva\nřádky"\n\n')).toEqual([['stroj', 'poznamka'], ['Kladka "dvojitá"', 'dva\nřádky']]);
    expect(parseCsv('stroj\tcviky\nHrazda\tpull_up')).toEqual([['stroj', 'cviky'], ['Hrazda', 'pull_up']]);
  });

  it('finds columns by header whatever their order, case or diacritics', () => {
    const { rows, problems } = readEquipmentCsv('Cviky;Poznámka;STROJ;Výrobce;něco navíc\nHack Squat | leg_press | Hack Squat;u okna; Hack squat ;Hammer Strength;x\nHrazda;;Hrazda;;');
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { name: 'Hack squat', manufacturer: 'Hammer Strength', note: 'u okna', exercises: ['Hack Squat', 'leg_press'] },
      { name: 'Hrazda', manufacturer: null, note: null, exercises: ['Hrazda'] },
    ]);
  });

  it('reports every problem by line and returns nothing half-done', () => {
    expect(readEquipmentCsv('nazev;cviky\nSmith;').problems).toEqual(['Chybí sloupec „stroj“. První řádek musí být hlavička.']);
    expect(readEquipmentCsv('stroj\n').problems).toEqual(['Soubor neobsahuje žádný stroj.']);
    const bad = readEquipmentCsv(`stroj;vyrobce\nSmith;\n;Technogym\nsmith;\n${'x'.repeat(81)};`);
    expect(bad.rows).toEqual([]);
    expect(bad.problems).toEqual([
      'Řádek 3: chybí název stroje.',
      'Řádek 4: stroj „smith“ už je na řádku 2.',
      'Řádek 5: název stroje je delší než 80 znaků.',
    ]);
  });

  it('generates SQL that can be run again and refuses unknown exercises', () => {
    const { rows } = readEquipmentCsv("stroj;vyrobce;cviky\nO'Neil rack;;back_squat|Bench Press\nHrazda;;");
    const sql = equipmentSql(rows);
    expect(sql).toContain("('O''Neil rack', null, null)");
    expect(sql).toContain('on conflict (lower(name)) do update');
    expect(sql).toContain("(values ('back_squat'), ('Bench Press')) as r (ref)");
    expect(sql).toContain("raise exception 'Neznámé cviky v tabulce strojů: %'");
    expect(sql).toContain("('O''Neil rack', 'back_squat'),\n  ('O''Neil rack', 'Bench Press')");
    expect(sql).toContain('on conflict do nothing;');
    // Machines without exercises need no link statements at all.
    expect(equipmentSql([{ name: 'Hrazda', manufacturer: null, note: null, exercises: [] }])).not.toContain('exercise_equipment');
  });
});
