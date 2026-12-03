// Turns the sheet of exercises (CSV) into a SQL migration that sets their secondary muscles.
//
//   node scripts/import-secondary-muscles.mjs docs/import/cviky-kontrola.csv            # prints the SQL
//   node scripts/import-secondary-muscles.mjs docs/import/cviky-kontrola.csv --migration # writes supabase/migrations/<now>_secondary_muscles_data.sql
//
// The sheet has a header row with the columns id and vedlejsi (see README); other columns are ignored.
// Nothing is sent anywhere: the generated file is applied like any other migration.
import { readFileSync, writeFileSync } from 'node:fs';
import { readSecondaryCsv, secondarySql } from '../src/features/exercises/secondary-csv.ts';

const [file, flag] = process.argv.slice(2);
if (!file) {
  console.error('Použití: node scripts/import-secondary-muscles.mjs <soubor.csv> [--migration]');
  process.exit(2);
}

const { rows, problems } = readSecondaryCsv(readFileSync(file, 'utf8'));
if (problems.length > 0) {
  console.error(`Tabulku nejde použít:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}

const sql = secondarySql(rows);
const filled = rows.filter((r) => r.muscles.length > 0).length;
if (flag === '--migration') {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const target = new URL(`../supabase/migrations/${stamp}_secondary_muscles_data.sql`, import.meta.url);
  writeFileSync(target, sql);
  console.error(`Zapsáno ${target.pathname}: cviků ${rows.length}, z toho s vedlejší partií ${filled}.`);
} else {
  process.stdout.write(sql);
  console.error(`Cviků ${rows.length}, z toho s vedlejší partií ${filled}.`);
}
