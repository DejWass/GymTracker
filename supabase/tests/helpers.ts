import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import pg from 'pg';

type Status = Record<string, string>;

let cached: Status | undefined;
function status(): Status {
  cached ??= JSON.parse(execSync('npx supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  return cached!;
}

export const apiUrl = () => status().API_URL!;
// Public client key only. Tests never use the service role for assertions.
export const publicKey = () => (status().PUBLISHABLE_KEY ?? status().ANON_KEY)!;

export function anonClient(): SupabaseClient {
  return createClient(apiUrl(), publicKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface TestUser {
  id: string;
  email: string;
  client: SupabaseClient;
}

/** Signs up a real user through GoTrue and returns a client carrying that user's JWT. */
export async function createUser(displayName: string | null): Promise<TestUser> {
  const client = anonClient();
  const email = `t-${randomUUID()}@example.test`;
  const { data, error } = await client.auth.signUp({
    email,
    password: `pw-${randomUUID()}`,
    options: displayName === null ? undefined : { data: { display_name: displayName } },
  });
  if (error || !data.session || !data.user) throw new Error(`signUp failed: ${error?.message ?? 'no session'}`);
  return { id: data.user.id, email, client };
}

/** Superuser connection for test arrangement only (e.g. expiring an invite), never for assertions on access. */
export async function withDb<T>(fn: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = new pg.Client({ connectionString: status().DB_URL });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

export function sessionPayload(overrides: Record<string, unknown> = {}) {
  const started = new Date(Date.now() - 3_600_000).toISOString();
  return {
    id: randomUUID(),
    mutation_id: randomUUID(),
    day_label: 'A',
    started_at: started,
    completed_at: null as string | null,
    bodyweight_kg: null as number | null,
    sets: [1, 2, 3].map((n) => ({
      id: randomUUID(),
      exercise_id: 'hack_squat',
      exercise_name: 'Hack Squat',
      weight_convention: 'machine',
      primary_muscle: 'quadriceps',
      exercise_position: 1,
      set_number: n,
      weight_kg: 100,
      reps: 10,
      rir: 2,
      completed: true,
      warmup: false,
      target_snapshot: { reps_min: 8, reps_max: 12, rir_min: 2, rir_max: 3 },
    })),
    ...overrides,
  };
}
