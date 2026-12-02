# Full Body Club — implementation specification

## Goal
Free, installable iPhone/Android PWA for a private group of friends. Czech UI, dark-first, mobile-first. React + TypeScript + Vite, Tailwind, vite-plugin-pwa, Supabase PostgreSQL/Auth, IndexedDB (Dexie), GitHub Pages. No paid services required within free-tier limits. No native app or public leaderboard.

## MVP
- Email/password authentication, profile display name, private groups and invitation codes.
- Dashboard: next A/B/C workout, resume unfinished workout, last completed session.
- Workout: editable weight (kg), reps, RIR (0–10), completed flag per set; previous values from last completed session for the same exercise; add/remove sets, substitute exercises, skip exercise. Rest timer starts on completion, uses absolute end timestamp; background notifications are not guaranteed on iOS.
- Finish workout, history, edit/delete own sessions, export own data as JSON.
- Progress: best set, estimated 1RM (Epley, only 1–10 reps), weight/reps trend, completed weekly sets by primary muscle. Compare same exercise and weight convention only; machine loads are not comparable across different machines.
- Group feed: completed sessions and exercise progress of opted-in members only. No public profiles. Group sharing defaults off; user can revoke at any time.
- Offline: cached app shell and previously loaded own plan/history, local drafts and outbox; group feed requires network. Never silently discard pending changes.

## Default plan (our adaptation, not an official BWS program)
All days, in order:
| Exercise | Sets | Reps | RIR | Rest seconds | Primary |
|---|---:|---|---|---:|---|
| Low Incline Dumbbell Press | 3 | 6–8 | 1–2 | 180 | chest |
| Hack Squat | 3 | 8–12 | 2–3 | 180 | quadriceps |
| Pull-Ups | 3 | 5–8 | 1–2 | 180 | lats |
| Romanian Deadlift | 3 | 6–10 | 2–3 | 180 | hamstrings |
| Wide Grip Seated Cable Row | 3 | 10–15 | 1–2 | 120 | upper back |
| Incline Lateral Raise | 3 | 10–20 | 1–2 | 0 | lateral delts |
| Chest Supported Rear Delt Fly | 3 | 10–20 | 1–2 | 120 | rear delts |

Last two exercises form a superset: alternate one set of each, then rest. Extras:
- A (Monday): Hammer Strength Incline Fly 3×10–15; Incline Dumbbell Curl 3×10–15; Overhead Cable Triceps Extension 3×10–15.
- B (Wednesday): Standing Calf Raise 3×10–15; Cable Crunch 3×12–20.
- C (Friday): High-to-Low Cable Fly 3×10–15; Incline Dumbbell Curl 3×10–15; Overhead Cable Triceps Extension 3×10–15.
Extras: 1–2 RIR, 90–120 s rest; curl/extension may be paired. Default 30/27/30 working sets, 87 weekly. Chest 15, biceps/triceps 6 direct each, calves/abs 3 each. Offer reduced-volume onboarding (2 sets on extras) and configurable sets. No Pec Deck or barbell squat in default plan. Pain-free alternatives: cable pushdown, leg press, lat pulldown. No medical claims; pain is a reason to stop or substitute, not a progression signal.
Weight conventions: dumbbells per hand, barbell total, machine displayed load, pull-ups added load (negative for assistance), bodyweight separate optional field. Do not estimate pull-up 1RM without bodyweight.

## Progression
Compare completed working sets of same exercise/variant. If all prescribed sets reach upper rep target with at least minimum prescribed RIR, suggest smallest configurable increment next time; never auto-change logged weight. Missing RIR or skipped sets => no recommendation. Warmups excluded. For assisted pull-ups suggest reducing assistance. Display direct sets separately from optional estimated indirect volume (0.5 multiplier, explicitly heuristic).

## Architecture
Feature modules auth, workout, plans, progress, groups, sync; typed repository interface separates UI from Supabase/Dexie. React Router hash routing for GitHub Pages; Vite base configured for repository subpath. Manifest scope/start_url relative to base, standalone display, 192/512 and maskable icons, Apple touch icon. Service worker precaches static assets, never caches auth/API responses. Update prompt only outside active workouts. Accessible controls, safe-area padding, numeric inputs, no horizontal overflow at 320px.
Env: VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY. Public client key only; never service role in frontend. Auth redirect URLs configured for deployed origin/path. Email confirmation and password reset supported; verify provider email rate limits before inviting friends.

## Data and security
See migration.sql for schema and initial RLS. Each user owns plans and sessions; shared read only for completed sessions and their sets, with opt-in and common group membership. Group invites are random bearer codes, hashed at rest, expiring, owner-created and redeemed via RPC. No direct membership inserts by clients. Profiles visible to self or common group. Group owner can revoke members; members can leave (owner must delete group or transfer ownership in future). Exercise catalog read-only for authenticated users. Snapshot exercise names, targets and weight conventions into session sets to preserve history after plan edits. No service role key in client. Validate all ownership and foreign keys; test RLS with two members and outsider.

## Sync contract
Client-generated UUIDs; persist draft and outbox transactionally in IndexedDB scoped by authenticated user ID. Flush parent session before sets, then mark session completed only after all sets acknowledged. Idempotent upsert by UUID; retry transient failures with backoff; show pending/error status. Serialize writes per session; detect concurrent editing using server revision or updated_at compare-and-swap RPC before enabling multi-device editing. MVP may reject concurrent edits rather than merge; preserve local copy and offer export. Do not replay deleted sessions from stale outbox. Sign-out clears cached private data only after warning about pending writes. Never sync one user's queue under another identity.

## Acceptance criteria
1. Install from Safari via Add to Home Screen; launch standalone and offline after initial load.
2. New user receives independent editable A/B/C plan; default seed is deterministic and idempotent.
3. Log workout offline, reload, resume, reconnect, sync without duplicate sessions/sets.
4. Previous workout values and progression suggestions are correct; skipped/warmup sets excluded.
5. Group invite expires; outsider cannot read sessions or join without valid code; sharing toggle revokes access immediately.
6. User A cannot mutate user B's records, including via forged foreign keys; test with real authenticated JWTs, not service role.
7. Superset timer and absolute timer survive reload/background; no claim of guaranteed background alarm.
8. Build, lint, typecheck, unit tests and Playwright smoke tests pass. Document deployment and manual iPhone test.
9. Export own data and delete account via documented server-side flow (do not expose admin credentials).
## Delivery order
Schema/RLS tests → seed and auth → workout logging → offline outbox → history/progress → groups → PWA/deploy. Do not implement social extras before core logging works.
