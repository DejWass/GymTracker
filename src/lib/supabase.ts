import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error('Chybí VITE_SUPABASE_URL nebo VITE_SUPABASE_PUBLISHABLE_KEY (viz .env.example).');
}

// PKCE keeps auth parameters out of the URL hash, which the hash router owns.
// No client-side retries: offline must fail fast so the phone copy is used; the sync queue retries on its own.
export const supabase = createClient<Database>(url, key, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true },
  db: { retry: false },
});
