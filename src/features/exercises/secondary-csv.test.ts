import { describe, expect, it } from 'vitest';
import { readSecondaryCsv, secondarySql } from './secondary-csv';

describe('readSecondaryCsv', () => {
  it('reads muscles by key or by Czech name, in any column order, ignoring the other columns', () => {
    const { rows, problems } = readSecondaryCsv(
      'nazev;Vedlejší;id;partie;stroje\n' +
        'Low Incline Dumbbell Press;triceps | Přední delty|triceps;incline_db_press;chest;Adjustable Incline Bench\n' +
        'Hack Squat;;hack_squat;quadriceps;Hack Squat\n' +
        'Pull-Ups;biceps|horní záda;pull_up;lats;\n',
    );
    expect(problems).toEqual([]);
    expect(rows).toEqual([
      { exerciseId: 'incline_db_press', muscles: ['triceps', 'front_delts'] },
      { exerciseId: 'hack_squat', muscles: [] },
      { exerciseId: 'pull_up', muscles: ['biceps', 'upper_back'] },
    ]);
  });

  it('reports every problem by line and returns nothing half-done', () => {
    const { rows, problems } = readSecondaryCsv('id,partie,vedlejsi\nbench_press,chest,prsa|kolena\n,chest,triceps\nbench_press,chest,triceps\n');
    expect(rows).toEqual([]);
    expect(problems).toEqual([
      'Řádek 2: „prsa“ je hlavní partie cviku, mezi vedlejší nepatří.',
      'Řádek 2: neznámá partie „kolena“.',
      'Řádek 3: chybí id cviku.',
      'Řádek 4: cvik „bench_press“ už je na řádku 2.',
    ]);
    expect(readSecondaryCsv('id;nazev\nrdl;RDL\n').problems).toEqual(['Chybí sloupec „vedlejsi“. První řádek musí být hlavička.']);
    expect(readSecondaryCsv('id;vedlejsi\n').problems).toEqual(['Soubor neobsahuje žádný cvik.']);
  });
});

describe('secondarySql', () => {
  it('sets the listed exercises, clears the ones left empty and refuses unknown ids', () => {
    const sql = secondarySql([{ exerciseId: 'incline_db_press', muscles: ['triceps', 'front_delts'] }, { exerciseId: "o'neil", muscles: [] }]);
    expect(sql).toContain("('incline_db_press', array['triceps', 'front_delts']::text[])");
    expect(sql).toContain("('o''neil', array[]::text[])");
    expect(sql).toContain("raise exception 'unknown exercises: %'");
    expect(sql).toContain('update public.exercises e set secondary_muscles = i.muscles');
  });
});
