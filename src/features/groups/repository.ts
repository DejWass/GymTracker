import { supabase } from '../../lib/supabase';
import type { WeightConvention } from '../plans/types';

// Groups and the feed are online-only by design: nothing here is cached on the phone.

export interface Member {
  id: string;
  displayName: string;
  owner: boolean;
}

export interface Group {
  id: string;
  name: string;
  ownerId: string;
  members: Member[];
}

export interface Profile {
  displayName: string;
  shareProgress: boolean;
}

export interface FeedSet {
  exerciseName: string;
  weightConvention: WeightConvention;
  exercisePosition: number;
  weightKg: number | null;
  reps: number | null;
  /** Seconds held, for a timed set; `reps` is null then. */
  durationSeconds?: number | null;
  completed: boolean;
  warmup: boolean;
}

export interface FeedItem {
  sessionId: string;
  memberName: string;
  dayLabel: string;
  completedAt: string;
  sets: FeedSet[];
}

export async function listGroups(): Promise<Group[]> {
  // RLS returns only groups the caller owns or belongs to, and only profiles of fellow members.
  const { data, error } = await supabase
    .from('groups')
    .select(
      `id, name, owner_id,
       owner:profiles!groups_owner_id_fkey ( id, display_name ),
       group_members ( user_id, profiles ( id, display_name ) )`,
    )
    .order('created_at');
  if (error) throw error;
  return data.map((group) => ({
    id: group.id,
    name: group.name,
    ownerId: group.owner_id,
    members: [
      { id: group.owner.id, displayName: group.owner.display_name, owner: true },
      ...group.group_members
        .map((m) => ({ id: m.profiles.id, displayName: m.profiles.display_name, owner: false }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName, 'cs')),
    ],
  }));
}

export async function createGroup(userId: string, name: string): Promise<void> {
  const { error } = await supabase.from('groups').insert({ owner_id: userId, name });
  if (error) throw error;
}

export async function deleteGroup(groupId: string): Promise<void> {
  const { error } = await supabase.from('groups').delete().eq('id', groupId);
  if (error) throw error;
}

/** Owner only. The code is shown once; the server keeps only its hash. Valid for 7 days. */
export async function issueInvite(groupId: string): Promise<string> {
  const { data, error } = await supabase.rpc('issue_invite', { p_group: groupId });
  if (error) throw error;
  return data;
}

/** Returns false for an invalid or expired code, and while rate limited after repeated bad codes. */
export async function redeemInvite(code: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('redeem_invite', { p_code: code.trim().toLowerCase() });
  if (error) throw error;
  return data !== null;
}

/** Used both by the owner removing someone and by a member leaving. */
export async function removeMember(groupId: string, userId: string): Promise<void> {
  const { error } = await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId);
  if (error) throw error;
}

export async function getProfile(userId: string): Promise<Profile> {
  const { data, error } = await supabase.from('profiles').select('display_name, share_progress').eq('id', userId).single();
  if (error) throw error;
  return { displayName: data.display_name, shareProgress: data.share_progress };
}

export async function updateProfile(userId: string, change: Partial<Profile>): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({
      ...(change.displayName !== undefined && { display_name: change.displayName }),
      ...(change.shareProgress !== undefined && { share_progress: change.shareProgress }),
    })
    .eq('id', userId);
  if (error) throw error;
}

/** Completed sessions of other members who opted in. RLS decides what is visible, not this query. */
export async function getFeed(userId: string): Promise<FeedItem[]> {
  const { data, error } = await supabase
    .from('workout_sessions')
    .select(
      `id, day_label, completed_at,
       profiles ( display_name ),
       workout_sets ( exercise_name, weight_convention, exercise_position, weight_kg, reps, duration_seconds, completed, warmup )`,
    )
    .neq('user_id', userId)
    .not('completed_at', 'is', null)
    .order('completed_at', { ascending: false })
    .limit(30);
  if (error) throw error;
  return data.map((row) => ({
    sessionId: row.id,
    memberName: row.profiles.display_name,
    dayLabel: row.day_label,
    completedAt: row.completed_at!,
    sets: row.workout_sets.map((s) => ({
      exerciseName: s.exercise_name,
      weightConvention: s.weight_convention as WeightConvention,
      exercisePosition: s.exercise_position,
      weightKg: s.weight_kg,
      reps: s.reps,
      durationSeconds: s.duration_seconds,
      completed: s.completed,
      warmup: s.warmup,
    })),
  }));
}
