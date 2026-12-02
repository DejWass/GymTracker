# CLAUDE.md
Read SPEC.md and migration.sql before implementation. This is a new project, not an existing codebase.
- Build a Czech mobile-first PWA using React/TypeScript/Vite, Tailwind, Dexie, Supabase and vite-plugin-pwa. Use strict TypeScript and generated Supabase types.
- Inspect current official docs and installed package versions; do not invent APIs. Use current stable compatible dependencies and commit lockfile.
- Start by presenting a concise implementation plan and identifying unresolved decisions. Then implement in vertical slices from SPEC.md.
- Treat migration.sql as an unexecuted starter migration: validate against local Supabase, add missing constraints/RPCs/tests as needed, and never deploy to production without explicit approval.
- Keep secrets out of Git; provide .env.example. No service role in browser. RLS is mandatory; test with authenticated users and outsider.
- Seed default plan per user on first login, idempotently; keep exercise IDs stable. Never overwrite customized plans.
- Prioritize fast logging, large touch targets, accessibility, offline durability and explicit sync errors. No fake production data.
- Use Vitest for progression, volume, timer and outbox logic; Playwright for auth/workout smoke tests; SQL integration tests for RLS.
- Run lint, typecheck, tests and build before declaring a slice done. Report failures and untested behavior. Do not claim iOS testing unless actually performed.
- Provide README with local setup, Supabase CLI/migrations, auth redirect setup, GitHub Pages deployment, iPhone installation, free-tier caveats and backup instructions.
- No paid services, analytics, public sharing or scope expansion without approval.
