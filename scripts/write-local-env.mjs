// Writes .env.local (gitignored) for the local Supabase stack. Public client key only.
import { execSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const status = JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
const key = status.PUBLISHABLE_KEY ?? status.ANON_KEY;
if (!status.API_URL || !key) throw new Error('Local Supabase is not running. Run: npm run db:start');
writeFileSync('.env.local', `VITE_SUPABASE_URL=${status.API_URL}\nVITE_SUPABASE_PUBLISHABLE_KEY=${key}\n`);
console.log('.env.local written for', status.API_URL);
