import { localDb, readCache, writeCache } from '../../lib/local-db';
import { supabase } from '../../lib/supabase';
import type { WeightConvention, TrackingType } from '../plans/types';
import { applyOutbox, withOlder } from './model';
import type { HistorySession, TargetSnapshot } from './types';

export const HISTORY_CACHE_KEY = 'history';
/** Recent sessions kept for history and progress; about five months at three workouts a week. */
export const HISTORY_LIMIT = 60;
/** Every completed session, kept for the progress screens only. */
export const FULL_HISTORY_CACHE_KEY = 'history-full';

const COLUMNS = `id, day_label, started_at, completed_at, bodyweight_kg, revision,
  workout_sets ( id, exercise_id, exercise_name, weight_convention, primary_muscle, exercise_position,
                 set_number, weight_kg, reps, rir, rir_unknown, equipment, equipment_id, tracking_type, duration_seconds, drop_set, completed, warmup, target_snapshot )`;

function completedSessions(userId: string) {
  // user_id filter matters: RLS also returns sessions shared by group members.
  return supabase
    .from('workout_sessions')
    .select(COLUMNS)
    .eq('user_id', userId)
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false });
}

type SessionRow = NonNullable<Awaited<ReturnType<typeof completedSessions>>['data']>[number];

async function fetchRecent(userId: string): Promise<HistorySession[]> {
  const { data, error } = await completedSessions(userId).limit(HISTORY_LIMIT);
  if (error) throw error;
  return data.map(fromRow);
}

async function fetchAll(userId: string): Promise<HistorySession[]> {
  const sessions: HistorySession[] = [];
  const PAGE = 100;
  for (let from = 0; ; from += PAGE) {
    // The id breaks ties, so a page boundary never repeats or drops a session.
    const { data, error } = await completedSessions(userId).order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    sessions.push(...data.map(fromRow));
    if (data.length < PAGE) return sessions;
  }
}

function fromRow(row: SessionRow): HistorySession {
  return {
    id: row.id,
    dayLabel: row.day_label,
    startedAt: row.started_at,
    completedAt: row.completed_at!,
    bodyweightKg: row.bodyweight_kg,
    revision: row.revision,
    pending: false,
    sets: row.workout_sets.map((s) => ({
      id: s.id,
      exerciseId: s.exercise_id,
      exerciseName: s.exercise_name,
      weightConvention: s.weight_convention as WeightConvention,
      primaryMuscle: s.primary_muscle,
      exercisePosition: s.exercise_position,
      setNumber: s.set_number,
      weightKg: s.weight_kg,
      reps: s.reps,
      rir: s.rir,
      rirUnknown: s.rir_unknown,
      equipment: s.equipment,
      equipmentId: s.equipment_id,
      trackingType: s.tracking_type as TrackingType,
      durationSeconds: s.duration_seconds,
      dropSet: s.drop_set,
      completed: s.completed,
      warmup: s.warmup,
      target: (s.target_snapshot ?? {}) as TargetSnapshot,
    })),
  };
}

export interface History {
  /** Newest first, with everything still queued on this phone applied on top. */
  sessions: HistorySession[];
  /** True when the server could not be reached and the list comes from the phone. */
  offline: boolean;
}

export async function getHistory(userId: string): Promise<History> {
  let server: HistorySession[];
  let offline = false;
  try {
    server = await fetchRecent(userId);
    await writeCache(userId, HISTORY_CACHE_KEY, server);
  } catch (error) {
    console.warn('History from the server is unavailable, using the phone only', error);
    server = (await readCache<HistorySession[]>(userId, HISTORY_CACHE_KEY)) ?? [];
    offline = true;
  }
  const entries = await localDb.outbox.where('userId').equals(userId).toArray();
  return { sessions: applyOutbox(server, entries), offline };
}

/**
 * The whole history, for progress over a longer time than the recent list covers. Without a
 * connection: what the phone remembers, the recent list first and older sessions from the last full load.
 */
export async function getFullHistory(userId: string): Promise<History> {
  let server: HistorySession[];
  let offline = false;
  try {
    server = await fetchAll(userId);
    await writeCache(userId, FULL_HISTORY_CACHE_KEY, server);
  } catch (error) {
    console.warn('Full history from the server is unavailable, using the phone only', error);
    const recent = (await readCache<HistorySession[]>(userId, HISTORY_CACHE_KEY)) ?? [];
    const full = (await readCache<HistorySession[]>(userId, FULL_HISTORY_CACHE_KEY)) ?? [];
    server = withOlder(recent, full, HISTORY_LIMIT);
    offline = true;
  }
  const entries = await localDb.outbox.where('userId').equals(userId).toArray();
  return { sessions: applyOutbox(server, entries), offline };
}

/** Everything the user owns on the server, for the JSON export. Needs a connection. */
export async function fetchExport(userId: string): Promise<Record<string, unknown>> {
  const sessions: unknown[] = [];
  const PAGE = 100;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await completedSessions(userId).range(from, from + PAGE - 1);
    if (error) throw error;
    sessions.push(...data);
    if (data.length < PAGE) break;
  }
  const profile = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (profile.error) throw profile.error;
  const plans = await supabase
    .from('workout_plans')
    .select('id, name, workout_plan_days ( label, position, workout_plan_exercises ( * ) )')
    .eq('user_id', userId);
  if (plans.error) throw plans.error;
  const settings = await supabase.from('member_settings').select('bodyweight_kg, weight_steps, updated_at').eq('user_id', userId).maybeSingle();
  if (settings.error) throw settings.error;
  return { exported_at: new Date().toISOString(), profile: profile.data, settings: settings.data, plans: plans.data, sessions };
}
