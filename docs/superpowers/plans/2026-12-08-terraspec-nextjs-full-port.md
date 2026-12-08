# TerraSpec on Next.js + Supabase (full port) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the Laravel TerraSpec system (`laravel/` in this repo, live at https://terraspec-laravel.vercel.app) as a Next.js + Supabase app with the same screens, data and behaviour, replacing the current simplified Next.js app at https://terraspec-web.vercel.app.

**Architecture:** The Laravel app is already a React SPA (`laravel/resources/js`, ~7,600 lines) that reads JSON from Laravel routes. The port keeps those React screens almost unchanged, gives each screen its own App Router URL inside a shared layout, and re-implements every Laravel JSON route as a Next.js route handler under `/api/...` that reads Supabase. Supabase Auth with a `profiles.role` (admin / planner / viewer) replaces the LGU session login, and Row Level Security enforces the same rules as Laravel's `role:` middleware.

**Tech Stack:** Next.js 16.5 (App Router, route handlers, `src/proxy.ts`), React 19, TypeScript, Tailwind 4 plus the Laravel app's own CSS, MapLibre GL 6, Supabase (Postgres, Auth, RLS, `@supabase/ssr`), Google Gemini REST, Vitest + PGlite.

**Spec:** the approved description in the conversation of 2026-12-08: same screens, design and data as the Laravel system; Next.js routes and layouts; Supabase Auth with sign-up; tables in `public` with FKs and RLS; admin CRUD from the front end; small commits; deploy to `terraspec-web.vercel.app`; the Laravel site stays live unchanged.

## Global Constraints

- Source of truth for behaviour: `laravel/app/**` (PHP), `laravel/config/suitability.php`, `laravel/resources/js/**` (React), `laravel/resources/views/pdf/*.blade.php`, `laravel/resources/knowledge/**`.
- Never touch the `laravel` schema in Supabase or anything under `laravel/` (the Laravel site runs from them).
- JSON shapes returned by each `/api/...` route equal the Laravel route's JSON for the same input (golden fixtures, Task 0).
- Suitability results must match all 162 rows of `laravel.suitability_analyses` exactly (PHP-style rounding, as in the current `src/lib/suitability.ts`).
- Secrets only in `.env.local` / Vercel env vars. Never `NEXT_PUBLIC_` for `GEMINI_API_KEY`. Never the Supabase service-role key in the app.
- Work on branch `full-port`; merge to `main` only after the user confirms. Commits: `-c user.name="salangoeverjay" -c user.email="salango.everjay@dnsc.edu.ph"`, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- `npm run build`, `npx eslint .` (0 errors) and `npm test` pass at the end of every task.
- Laravel's three dompdf PDFs become print-ready pages (`/print/...`) that the browser saves as PDF; no new PDF dependency.
- Rate limits: keep Laravel's limits only for the Gemini routes (chatbot, map interpret, report generate), in memory per instance.

## Review Focus

1. A signed-in **viewer** calling a staff route (`/api/admin/*`, `/api/reports*`, `POST /api/suitability/calculate|nlp`, `/api/admin/ahp/*`) gets 403, and the same write via the Supabase client directly is refused by RLS.
2. An admin demoting or deleting **their own** account is refused (Laravel `AdminController` rule); the last admin can't be removed.
3. Saving AHP weights that don't sum to 1 (±0.001) or with CR ≥ 0.10 is rejected with Laravel's message, and nothing is written.
4. A barangay id that doesn't exist, or one outside the reforestation study area, returns Laravel's 404/422 JSON, not a crash.
5. Gemini unavailable (no key, 429 on all models, blocked answer) gives the same user-facing messages as Laravel, and the rest of the app keeps working.

---

### Task 0: Branch and golden fixtures

**Files:** Create `scripts/capture-laravel-fixtures.mjs`, `tests/fixtures/laravel/*.json`.

- [ ] Create branch `full-port` from `main`.
- [ ] Script GETs every public Laravel route from https://terraspec-laravel.vercel.app (`/barangays`, `/barangays/{1,20}/profile`, `/zoning/query?...` (inputs from `zoning-query.jsx`), `/environmental/summary`, `/reforestation`, `/reforestation/sites`, `/reforestation/{site}/match`, `/reforestation/{site}/report`, `/suitability`, `/suitability/rankings?analysis_type=<each of 5>`, `/suitability/summary`, `/suitability/breakdown?...`, `/suitability/{id}`, `/suitability/compare?analysis_type=<each>`, `/suitability/sensitivity?analysis_type=<each>`, `/api/dashboard-stats`) and saves each body as a fixture named after the path. Query parameters are taken from the React screens' fetch calls.
- [ ] Commit: "Capture the Laravel API responses as test fixtures".

### Task 1: Database: Laravel tables in public, with RLS

**Files:** Rewrite `supabase/schema.sql`; create `scripts/export-seed.mjs`; regenerate `supabase/seed.sql`; rewrite `tests/database.test.ts`.

**Produces:** tables `zone_units`, `zone_hazard_data`, `zone_soil_data`, `zone_zoning_data`, `population_projections`, `environmental_restrictions`, `zone_restrictions`, `suitability_criteria`, `suitability_analyses`, `reforestation_sites`, `tree_species`, `mangrove_species`, `reports` with the same columns and keys as `laravel.*` (see `laravel/database/migrations`), plus the existing `profiles` (uuid, full_name, email, role, must_change_password) and `current_user_role()`. `suitability_analyses.user_id` and `reports.generated_by` become `uuid references profiles(id) on delete set null`.

- [ ] Drop the old app tables (`site_proposals`, `criterion_scores`, `land_assessments`, `criterion_weights`, `criteria`, `barangays`) in `schema.sql`; keep `profiles`, `handle_new_user`, `guard_profile_role`.
- [ ] RLS: everyone reads reference tables and `suitability_analyses`; admin/planner insert/update/delete `zone_*`, `suitability_criteria`, `environmental_restrictions`, `zone_restrictions`, `tree_species`, `mangrove_species`, `suitability_analyses`, `reports` (read too); only admin updates other profiles' roles.
- [ ] `export-seed.mjs` reads `laravel.*` over the session pooler (env from `.env.local`) and writes `seed.sql` inserts for the 13 tables (ids preserved, sequences reset). Dev dependency `postgres` for this script only.
- [ ] Tests (PGlite, schema + seed): row counts equal Laravel (40 zones, 162 analyses, 385 zoning rows, 7 criteria…); viewer can't update `suitability_criteria`; planner can; viewer can't read `reports`; viewer can't change own role; admin can change others' roles.
- [ ] Apply to hosted Supabase: `npx supabase db query --remote --file supabase/schema.sql`, then `seed.sql`.
- [ ] Commit per step.

### Task 2: App shell, styles, routing and auth

**Files:** Create `src/terraspec/` (legacy React moved from `laravel/resources/js`: `components.jsx`, `http.js`, `data.js`, `lib/utils.ts`, `components/ui/button.tsx`), `src/app/globals.css` (Laravel `resources/css/app.css` merged), `src/app/page.tsx` (landing: `landing.jsx`, `landing-hero.jsx`, `zoning-scroll.jsx`), `src/app/(system)/layout.tsx` + `src/terraspec/shell.jsx` (topbar + sidebar from `app.jsx`), one `src/app/(system)/<screen>/page.tsx` per NAV id (`dashboard`, `map`, `suitability`, `barangays`, `environmental`, `reforestation`, `chat`, `reports`, `admin`), `src/app/api/me/route.ts`, `src/app/auth/callback/route.ts`.

**Produces:** `useNav()` → `{ go(screen: string, props?: object), screenProps }` (replaces `app.jsx`'s `go`; props kept in sessionStorage); `useSession()` → `{ user, role: 'public'|'viewer'|'planner'|'admin', isStaff }`; `apiJson(url, opts)` unchanged signature, now sending the Supabase session cookie; `requireRole(roles: Role[])` server helper for route handlers returning 401/403 JSON like Laravel.

- [ ] Login modal signs in with `supabase.auth.signInWithPassword`; add a sign-up modal (name, email, password) and log out; "LGU Admin" tab = staff mode (admin or planner), viewers see the public screens signed in.
- [ ] Change-password modal uses `supabase.auth.updateUser` and clears `must_change_password`.
- [ ] Staff-only pages (`reports`, `admin`) redirect non-staff to `/dashboard` (server check in the page).
- [ ] Remove the old pages and libs (`/map`, `/suitability` old versions, `/proposals`, `/admin` old, `/account`, `/chat` old, `src/lib/data.ts`, `land-uses.ts`, old tests that no longer apply).
- [ ] Copy `laravel/public/data/*` and favicons to `public/`.
- [ ] Commit per step.

### Tasks 3–7: Port the domains (independent; can run in parallel after Task 2)

Each domain task: port the listed PHP to TypeScript under `src/lib/<domain>/`, add route handlers under `src/app/api/...` with the Laravel paths prefixed by `/api` (web.php routes) or kept (api.php routes already start with `/api`), update the listed screens' fetch URLs, wire the screen page, and add Vitest tests that compare each handler's JSON with the Task 0 fixture. Each commits per route group.

- **Task 3 Suitability** — `SuitabilityScoreService`, `AhpService`, `SuitabilitySensitivityService`, `SuitabilityComparisonService`, `AnalysisTypeDetector`, `config/suitability.php`; `SuitabilityController` (all routes incl. `calculate`, `nlp`), `AhpController`; screens `suitability.jsx`, `score-breakdown.jsx`, `method-comparison.jsx`, `sensitivity-analysis.jsx`. Parity test: all 162 stored results.
- **Task 4 Places and map** — `BarangayProfileController`, `ZoningQueryController`, `EnvironmentalController` (+ `/print/environmental` from `pdf/environmental-report.blade.php`), `DashboardStatsController`, `MapQueryController` + `MapQueryInterpreterService`; screens `dashboard.jsx`, `panabo-map.jsx`, `map-layers.jsx`, `ask-the-map.jsx`, `zoning-query.jsx`, `barangay-profile.jsx`, `environmental.jsx`.
- **Task 5 Reforestation** — `ReforestationController` (+ `/print/reforestation/[id]` from `pdf/reforestation-plan.blade.php`), `ReforestationSiteValidationService`, `ReforestationStudyArea`, `MangroveRecommendationService`; screens `reforestation.jsx`, `mangrove-sites.jsx`.
- **Task 6 AI Assistant** — `ChatbotController`, `GeminiChatService`, `GeminiClient` (model cooldown in memory), `ChatPromptBuilder`, `ChatResponseGrounder`, `KnowledgeBaseService` (copy `resources/knowledge` to `src/knowledge`, read at build time), `TerraSpecContextService`; screen `chat.jsx`. Tests with a fake `fetch`, plus the optional live test.
- **Task 7 Admin and reports** — `AdminController` (zones, criteria, restrictions, species, users = profiles), `ReportController` (archive, generate, `/print/report/[id]` from `pdf/report.blade.php`); screens `admin.jsx`, `reports.jsx`. Tests: role checks and validation messages equal Laravel's.

### Task 8: Docs, deploy and verification

- [ ] README rewritten for the full system (modules, stack, tables, env vars, setup, tests); `docs/AI_PROMPTS.md` gains a record for this port.
- [ ] Add the Supabase and Gemini env vars to the Vercel **Preview** environment; push `full-port`; verify the preview deployment screen by screen against the Laravel site (same numbers on dashboard, rankings, profiles, reforestation matches, chatbot answer).
- [ ] Ask the user to confirm, then merge `full-port` into `main` and verify https://terraspec-web.vercel.app.
