// Manual password reset for a member who forgot theirs (the app sends no e-mails).
// Sets a random temporary password and prints it once; the member then changes it in Nastavení.
//
//   SUPABASE_URL=https://xyz.supabase.co SUPABASE_SECRET_KEY=... node scripts/reset-password.mjs friend@example.com
//
// The secret key gives full access to the project: keep it in your shell only, never in a file
// in this repository and never in the browser app.
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const [email] = process.argv.slice(2);
const { SUPABASE_URL, SUPABASE_SECRET_KEY } = process.env;
if (!email || !SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SECRET_KEY=... node scripts/reset-password.mjs <email>');
  process.exit(1);
}

const admin = createClient(SUPABASE_URL, SUPABASE_SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

let user;
for (let page = 1; !user; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) throw error;
  user = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (data.users.length < 200) break;
}
if (!user) {
  console.error(`No account with e-mail ${email}.`);
  process.exit(1);
}

const password = randomBytes(9).toString('base64url');
const { error } = await admin.auth.admin.updateUserById(user.id, { password });
if (error) throw error;
console.log(`Temporary password for ${email}: ${password}`);
console.log('Send it over a private channel and ask them to change it in Nastavení.');
