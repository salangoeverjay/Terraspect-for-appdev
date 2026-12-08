# TerraSpec Web

TerraSpec is a land-use suitability decision support system (DSS) for the 40 barangays of **Panabo City, Davao del Norte**. It scores every barangay for commercial, residential, industrial, agricultural and reforestation use from the city's Comprehensive Land Use Plan (CLUP) data, shows the results on a map, and helps the City Planning and Development Office (CPDO) produce reports.

This repository is the **Next.js + Supabase** version of TerraSpec. It rebuilds the original Laravel capstone (kept read-only in [`laravel/`](laravel)) with the same screens, data and behaviour.

- This app: https://terraspec-web.vercel.app
- The Laravel original: https://terraspec-laravel.vercel.app (source in `laravel/`)

## Screens and who can use them

There are four kinds of user. **Public** means signed out. A **viewer** is anyone who signed up. **Planner** and **admin** are CPDO staff; together they are "staff" and use the **LGU Admin** mode (the tab at the top right).

| Screen | What it does | Public | Viewer | Planner | Admin |
|---|---|---|---|---|---|
| Landing (`/`) | Introduction, zoning map preview, how to use TerraSpec | ✓ | ✓ | ✓ | ✓ |
| Dashboard | Top suitability scores, best land use per barangay, restrictions, mangrove species, map overview | ✓ | ✓ | ✓ | ✓ |
| Map Viewer | MapLibre map with zoning, flood, landslide, suitability and mangrove layers; barangay search; zoning query with CSV export; "Ask the map" (Gemini turns a question into map filters) | ✓ | ✓ | ✓ | ✓ |
| Suitability | AHP-WLC ranking per land use with criteria breakdown, method comparison (AHP-TOPSIS, EWM-WLC, EWM-TOPSIS) and sensitivity analysis. Staff also see "Export PDF" and "Export All Types" | ✓ | ✓ | ✓ | ✓ |
| Barangay Profiles | Zoning, usable land, hazards, restrictions, soil, suitability and mangrove sites of one barangay | ✓ | ✓ | ✓ | ✓ |
| Environmental | Hazard susceptibility, restrictions, hazards per barangay, CLUP sub-watersheds; "Export Report" opens `/print/environmental` | ✓ | ✓ | ✓ | ✓ |
| Reforestation | Mangrove species matched to a barangay, restrictions, existing mangrove sites; the plan opens at `/print/reforestation/[id]` | ✓ | ✓ | ✓ | ✓ |
| AI Assistant | TerraSpec AI (Gemini), grounded in the knowledge files in `src/knowledge` (CLUP, zoning map and building permit notes, the user guide) and TerraSpec's data; conversations are kept in the browser only | ✓ | ✓ | ✓ | ✓ |
| Reports | Report Builder (six report types) and Report Archive; each report opens at `/print/report/[id]` | | | ✓ | ✓ |
| Admin | Zones, AHP pairwise matrix (consistency ratio checked before applying), criteria weights, environmental restrictions, mangrove species | | | ✓ | ✓ |
| Admin > Users | List accounts, change name and role, delete accounts | | | | ✓ |

Reports, the environmental report and the reforestation plan are **print pages**: they open in a new tab with a "Print / Save as PDF" button, and the browser saves them as PDF. Nothing is downloaded from the server.

A signed-in viewer sees the same screens as the public, plus the account menu (change password, sign out).

## Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16.5 (App Router), React 19, the Laravel React screens (JSX) plus TypeScript, Tailwind CSS 4, MapLibre GL 6 |
| Backend | Next.js route handlers in `src/app/api/**`; domain logic in `src/lib/<domain>/` |
| Database and auth | Supabase: PostgreSQL, Supabase Auth, Row Level Security |
| AI | Google Gemini API (`gemini-2.5-flash` first, then fallback models), called only from the server |
| Hosting | Vercel |
| Tests | Vitest, PGlite (in-memory PostgreSQL) |

## How a score is made

A constraint-masked AHP weighted linear combination (AHP-WLC), ported from the Laravel engine ([`src/lib/core/suitability-score.ts`](src/lib/core/suitability-score.ts), settings in [`src/lib/core/suitability-config.ts`](src/lib/core/suitability-config.ts)):

1. **Constraint sieve**: remove land the zoning plan excludes for the land use, plus very high flood and high landslide land. Under 5% usable land means *Not Suitable* (score 0).
2. **Criterion scores**: seven criteria (flood risk, slope, liquefaction, population density, market saturation, soil, zoning compliance), each normalised to 0–1.
3. **Weighted sum** with the AHP weights of that land use (`suitability_criteria`).
4. **Classes**: ≥ 0.75 Highly Suitable, ≥ 0.50 Moderately Suitable, ≥ 0.25 Low Suitability, otherwise Not Suitable.

Rounding follows PHP's `round()` ([`src/lib/core/php.ts`](src/lib/core/php.ts)), so the results equal the Laravel results exactly.

## Database

Fourteen tables in the `public` schema ([`supabase/schema.sql`](supabase/schema.sql)), all with Row Level Security turned on. Apart from `profiles`, they mirror the Laravel tables: same names, columns and ids. "Staff" below means a profile whose role is `admin` or `planner`.

| Table | Foreign keys | RLS |
|---|---|---|
| `profiles` (name, email, role) | `id` → `auth.users` | Read: your own row; an admin reads every row. Update: your own row, or any row for an admin; only `full_name` and `role`. No insert or delete policy |
| `zone_units` (the 40 barangays) | | Anyone reads; staff insert, update, delete |
| `population_projections` | `zone_unit_id` → `zone_units` | Anyone reads; no write policy (read-only) |
| `zone_hazard_data` | `zone_unit_id` → `zone_units` | Anyone reads; staff write |
| `zone_soil_data` | `zone_unit_id` → `zone_units` | Anyone reads; staff write |
| `zone_zoning_data` | `zone_unit_id` → `zone_units` | Anyone reads; staff write |
| `suitability_criteria` (AHP weights) | | Anyone reads; staff write |
| `suitability_analyses` | `zone_unit_id` → `zone_units`, `user_id` → `profiles` | Anyone reads; staff write; a new row is credited to the signed-in user or to nobody |
| `tree_species` | | Anyone reads; staff write |
| `environmental_restrictions` | | Anyone reads; staff write |
| `zone_restrictions` | `restriction_id` → `environmental_restrictions`, `zone_unit_id` → `zone_units` | Anyone reads; staff write |
| `reports` | `zone_unit_id` → `zone_units`, `generated_by` → `profiles` | Staff only, for reading and writing; a new report is credited to the signed-in user or to nobody |
| `reforestation_sites` | `zone_unit_id` → `zone_units` | Anyone reads; no write policy (read-only) |
| `mangrove_species` | | Anyone reads; staff write |

Functions and triggers:

- `current_user_role()`: the signed-in user's role, used by the policies.
- `handle_new_user()` (trigger on `auth.users`): every new account gets a `viewer` profile.
- `guard_profile_role()` (trigger): only an admin changes a role, the last admin can never lose the admin role, and email, id and created_at cannot be changed through the API.
- `admin_delete_user(target)`: admins delete accounts (never their own, never the last admin).
- `profile_names(ids)`: the names (never emails) of the given profiles, for staff only. The Report Archive uses it to show who generated each report.
- `active_report_count()`: the number of reports that are not archived, for the public dashboard; the reports themselves stay staff-only.

[`supabase/seed.sql`](supabase/seed.sql) holds the data, generated from the Laravel tables by [`scripts/export-seed.mjs`](scripts/export-seed.mjs) (`npm run db:seed`).

## Auth and roles

- Accounts are Supabase Auth email + password accounts. Anyone can sign up ("Create one" in the sign-in dialog); the confirmation link comes back through `/auth/callback`.
- Every new account is a **viewer**. An admin gives an account the **planner** or **admin** role in Admin > Users. The app has no service-role key, so admins cannot create accounts; people sign up first.
- There is no forced password change at first sign-in. Any signed-in user can change their password from the account menu.
- Staff pages (Reports, Admin, the report print page) are checked on the server, and the staff API routes answer 401 or 403 to everyone else. RLS enforces the same rules in the database.
- The first admin is set in the Supabase SQL Editor (see "Running it locally").

## Environment variables

| Variable | Used by | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | app | Supabase → Project Settings → Data API → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | app | Supabase → Project Settings → API Keys → Publishable key. The legacy `anon` key also works, as `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
| `GEMINI_API_KEY` | app (server only) | Google AI Studio → API keys. Never prefix it with `NEXT_PUBLIC_`. Without it the AI Assistant and "Ask the map" answer with a message that the AI is unavailable, and reports have no AI summary; everything else works |
| `GEMINI_MODEL` | app, optional | Default `gemini-2.5-flash` |
| `GEMINI_FALLBACK_MODELS` | app, optional | Comma-separated. Default `gemini-3.5-flash-lite,gemini-3.5-flash,gemini-3.8-flash` |
| `SUPABASE_DB_PASSWORD` | `scripts/export-seed.mjs` only | The database owner's password. Put it in `.env.local` only when you regenerate the seed. **Never** set it as a Vercel environment variable |
| `LARAVEL_BASE_URL` | `scripts/capture-laravel-fixtures.mjs` only | Overrides the Laravel site the golden fixtures are captured from (default https://terraspec-laravel.vercel.app) |

Copy [`.env.example`](.env.example) to `.env.local` and fill in the values. Never commit `.env.local`, and never use the Supabase `service_role` or secret key in this app.

## Running it locally

Requirements: Node.js 20 or later and a Supabase project.

1. Set up the database (next section).
2. Copy `.env.example` to `.env.local` and fill in the Supabase URL and key and, for the AI features, `GEMINI_API_KEY`.
3. Install and start:
   ```bash
   npm install
   npm run dev
   ```
   Then open http://localhost:3000. (`npm run dev` and `npm run build` first copy the MapLibre worker into `public/`.)
4. Sign up in the app, then make yourself admin in the SQL Editor:
   ```sql
   update public.profiles set role = 'admin'
   where id = (select id from auth.users where email = 'you@example.com');
   ```

## Setting up the database

- **New database:** in the Supabase dashboard, open **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql), then [`supabase/seed.sql`](supabase/seed.sql). Both can be run again safely.
- **Existing database** (one set up with an earlier `schema.sql`): run [`supabase/pending-hosted.sql`](supabase/pending-hosted.sql) once in the SQL Editor. It holds the later changes: the admin-only profiles policy, `profile_names()` and `active_report_count()`.

`schema.sql` starts with a block that drops the tables of the first TerraSpec Web version (between `BEGIN old-app drops` and `END old-app drops`). Leave that block out on a database where something still uses those tables.

### Supabase Auth settings

In Supabase → **Authentication → URL Configuration**:

- **Site URL**: the production URL, `https://terraspec-web.vercel.app`.
- **Redirect URLs**: add `https://terraspec-web.vercel.app/auth/callback` for production, a pattern that matches your Vercel preview URLs plus `/auth/callback` (for example `https://terraspec-web-*.vercel.app/auth/callback`), and `http://localhost:3000/auth/callback` for local work.

## Tests

```bash
npm test          # vitest run
npx eslint .
npm run build
```

- **Database rules**: [`tests/database.test.ts`](tests/database.test.ts) runs `schema.sql` and `seed.sql` in PGlite (in-memory PostgreSQL, with Supabase's auth schema stubbed) and checks the RLS policies, triggers and functions for each role. Many route tests use PGlite too ([`tests/helpers/pglite.ts`](tests/helpers/pglite.ts), [`tests/admin/support/pglite-supabase.ts`](tests/admin/support/pglite-supabase.ts)), so the real queries run under RLS.
- **Golden fixtures**: [`tests/fixtures/laravel/`](tests/fixtures/laravel) holds 51 JSON responses captured from the live Laravel site by [`scripts/capture-laravel-fixtures.mjs`](scripts/capture-laravel-fixtures.mjs). The contract tests call the new handlers with the same input and compare the status and body.
- **Parity**: [`tests/core/suitability-score.test.ts`](tests/core/suitability-score.test.ts) recomputes all 162 stored Laravel suitability analyses and requires every score, level, breakdown and applied weight to match exactly.
- **Gemini**: the AI tests use a fake `fetch`. One live test calls the real Gemini API and runs only when `GEMINI_API_KEY` is set.
- **Knowledge base**: [`tests/chat/knowledge-base.test.ts`](tests/chat/knowledge-base.test.ts) checks that `src/lib/chat/knowledge-files.ts` is generated from `src/knowledge/**`. After editing a knowledge file, regenerate it with `UPDATE_KNOWLEDGE=1 npx vitest run tests/chat/knowledge-base.test.ts`.

`src/lib/suitability.ts` and `tests/suitability.test.ts` are the first port of the scoring engine. The app no longer uses them (it uses `src/lib/core/`); they stay until their removal is approved.

## Deploying to Vercel

1. Import the GitHub repository in Vercel (**Add New → Project**). Vercel detects Next.js.
2. Under **Settings → Environment Variables**, add `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and `GEMINI_API_KEY` (and `GEMINI_MODEL` / `GEMINI_FALLBACK_MODELS` for other models) for Production and Preview. Do not add `SUPABASE_DB_PASSWORD`.
3. Set the Supabase Auth Site URL and Redirect URLs as above.
4. Deploy. Every push to the production branch redeploys.

The Gemini routes (chatbot, map interpret, report generate) keep Laravel's rate limits, counted in memory per server instance.

## Data sources

- Panabo City Comprehensive Land Use Plan 2020–2029 (hazard, soil, zoning, population and settlement data)
- Barangay boundaries and the zoning, hazard and mangrove site layers in `public/data/`, from the TerraSpec capstone
- Basemaps: © OpenStreetMap contributors, © CARTO, Esri World Imagery

## How this was built

TerraSpec Web was built with AI assistance (Claude Code). The prompts, what the AI did, what went wrong and what we changed are in [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md); Record 9 covers this full port.
