// Turns the machine sheet (CSV) into a SQL migration for the shared machine list.
//
//   node scripts/import-equipment.mjs docs/import/stroje.csv            # prints the SQL
//   node scripts/import-equipment.mjs docs/import/stroje.csv --migration # writes supabase/migrations/<now>_equipment_data.sql
//
// The sheet has a header row with the columns stroj, vyrobce, poznamka, cviky (see README).
// Nothing is sent anywhere: the generated file is applied like any other migration.
import { readFileSync, writeFileSync } from 'node:fs';
import { equipmentSql, readEquipmentCsv } from '../src/features/equipment/import-csv.ts';

const [file, flag] = process.argv.slice(2);
if (!file) {
  console.error('Použití: node scripts/import-equipment.mjs <soubor.csv> [--migration]');
  process.exit(2);
}

const { rows, problems } = readEquipmentCsv(readFileSync(file, 'utf8'));
if (problems.length > 0) {
  console.error(`Tabulku nejde použít:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}

const sql = equipmentSql(rows);
const links = rows.reduce((sum, r) => sum + r.exercises.length, 0);
if (flag === '--migration') {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const target = new URL(`../supabase/migrations/${stamp}_equipment_data.sql`, import.meta.url);
  writeFileSync(target, sql);
  console.error(`Zapsáno ${target.pathname}: strojů ${rows.length}, vazeb na cviky ${links}.`);
} else {
  process.stdout.write(sql);
  console.error(`Strojů ${rows.length}, vazeb na cviky ${links}.`);
}
