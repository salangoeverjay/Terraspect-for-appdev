# TerraSpec Web

Land-use suitability decision support for the 40 barangays of **Panabo City, Davao del Norte**, built with **Next.js** and **Supabase** and deployed on **Vercel**.

## The problem

Panabo City's planners decide where commercial, residential, industrial, agricultural and reforestation projects should go. The evidence (flood and landslide hazards, liquefaction, slope, soil, population, market saturation, zoning) sits in the 247-page Comprehensive Land Use Plan (CLUP 2020). Comparing barangays by hand is slow, and the result is hard to explain.

TerraSpec turns that data into a score for every barangay and land use, shows it on a map, and gives planners a place to receive and review site proposals.

## Intended users

| Role | Who | What they can do |
|---|---|---|
| Visitor (signed out) | Residents, investors | View the suitability map and ranking |
| Viewer | Anyone who signs up | Everything above, plus file, edit and delete their own site proposals while they are pending |
| Planner | City planning office staff | Everything above, plus see and review (approve or reject) every proposal |
| Admin | System administrator | Everything above, plus change AHP criterion weights and user roles |

## Modules

1. **User authentication**: sign up, sign in, sign out and email confirmation with Supabase Auth. Every new account gets a Viewer profile.
2. **Suitability map**: a MapLibre choropleth of the 40 barangays, coloured by suitability class for the selected land use. Tap a barangay to see its score and rank.
3. **Suitability ranking**: every assessed barangay ranked by score, with the seven-criterion breakdown (score × weight) behind each result.
4. **Site proposals**: full CRUD. Users file proposals, planners review them, and each proposal shows the barangay's suitability for that use.
5. **Admin: AHP weights**: edit the seven criterion weights per land use. Weights must total 1.00, and saving re-scores every barangay.
6. **Admin: users and roles**: promote users to Planner or Admin.
7. **TerraSpec AI** (signed-in users): a chatbot powered by Google Gemini. It answers questions such as "Where should I build a store?" or "Is Cagangohan good for a subdivision?" using only TerraSpec's data and the current AHP weights. It refuses off-topic questions. The API key stays on the server (`src/app/api/chat/route.ts`). If a model is out of quota, the app falls back to the next one.
8. **Account**: change your display name.

## How a score is made

A constraint-masked AHP weighted linear combination, ported from the TerraSpec capstone (Laravel) engine. The tests prove it gives the same 162 results.

1. **Constraint sieve**: remove land the zoning plan excludes for the land use, plus very-high flood and high landslide land. Under 5% usable land means *Not Suitable* (score 0).
2. **Criterion scores**: each of the seven criteria is normalised to 0–1 (stored in `criterion_scores`).
3. **Weighted sum**: `S = Σ weightᵢ × scoreᵢ`, using the AHP weights in `criterion_weights`.
4. **Classes**: ≥ 0.75 Highly Suitable, ≥ 0.50 Moderately Suitable, ≥ 0.25 Low Suitability, otherwise Not Suitable.

The code is in [`src/lib/suitability.ts`](src/lib/suitability.ts).

## Technology

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router, Server Components, Server Actions), React 19, TypeScript, Tailwind CSS 4, MapLibre GL |
| Backend / database | Supabase: PostgreSQL, Supabase Auth, Row Level Security |
| AI | Google Gemini API (`gemini-2.5-flash` with fallbacks), grounded in the Supabase data |
| Deployment | Vercel, connected to this GitHub repository |
| Testing | Vitest, PGlite (in-memory Postgres for testing the RLS rules) |

## Database

Fourteen tables in the `public` schema, all with Row Level Security turned on. Apart from `profiles`, they mirror the TerraSpec Laravel tables (same names, columns and ids):

| Table | Purpose | Key relationships |
|---|---|---|
| `profiles` | Name, email and role of each user | `id` → `auth.users.id` |
| `zone_units` | The 40 barangays (area, population, density, tier, soil, slope) | |
| `zone_hazard_data`, `zone_soil_data`, `zone_zoning_data` | Hazard, soil and zoning areas per barangay | `zone_unit_id` → `zone_units` |
| `population_projections` | Projected population per barangay and year | `zone_unit_id` → `zone_units` |
| `suitability_criteria` | The seven criteria and their AHP weight per land use | |
| `suitability_analyses` | Suitability result per barangay and land use | `zone_unit_id` → `zone_units`, `user_id` → `profiles` |
| `environmental_restrictions`, `zone_restrictions` | Restrictions and the barangays they cover | `restriction_id`, `zone_unit_id` |
| `tree_species`, `mangrove_species`, `reforestation_sites` | Reforestation species and existing mangrove sites | `zone_unit_id` → `zone_units` |
| `reports` | Saved reports | `zone_unit_id` → `zone_units`, `generated_by` → `profiles` |

**Access control.** The rules are enforced in the database by RLS policies, triggers and a security-definer function, not only in the UI:

- Anyone, even signed out, can read the reference data and the suitability results.
- Planners and admins edit the planning data, AHP weights, species, restrictions and analyses, and are the only ones who can read or write reports.
- Only admins change roles (a trigger blocks anyone else), and the last admin can never lose the role. Admins delete users with `admin_delete_user()`, which refuses self-deletion and the last admin.

The full schema is in [`supabase/schema.sql`](supabase/schema.sql). [`scripts/export-seed.mjs`](scripts/export-seed.mjs) (`npm run db:seed`) reads the Laravel tables over the Supabase session pooler and writes [`supabase/seed.sql`](supabase/seed.sql); it needs `SUPABASE_DB_PASSWORD` in `.env.local`.

## Running it locally

Requirements: Node.js 20 or later, and a free Supabase project.

1. **Create the database.** In the Supabase dashboard, open **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql), then [`supabase/seed.sql`](supabase/seed.sql).
2. **Set environment variables.** Copy `.env.example` to `.env.local` and fill in the values below.
3. **Install and start:**
   ```bash
   npm install
   npm run dev
   ```
   Then open http://localhost:3000.
4. **Make yourself admin.** Sign up in the app, then run this in the SQL Editor:
   ```sql
   update public.profiles set role = 'admin'
   where id = (select id from auth.users where email = 'you@example.com');
   ```

### Environment variables

| Variable | Where to find it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → Data API → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → API Keys → Publishable key. The legacy `anon` key also works, set as `NEXT_PUBLIC_SUPABASE_ANON_KEY`. |

| `GEMINI_API_KEY` | Google AI Studio → API keys. Server-side only, so never prefix it with `NEXT_PUBLIC_`. Without it, TerraSpec AI shows a "not set up" message and the rest of the app still works. |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODELS` | Optional. Default: `gemini-2.5-flash`, then `gemini-3.5-flash-lite,gemini-3.5-flash`. |

Never commit `.env.local`. Never use the `service_role` or secret key in this app.

## Tests

```bash
npm test
```

- `tests/suitability.test.ts`: class cut-offs, the weighted sum, the constraint rule, weight validation, and parity with all 162 results from the TerraSpec Laravel engine.
- `tests/chat.test.ts`: message validation, the grounded system prompt, and the Gemini client's fallback, invalid-key, blocked and cut-off handling, using a fake `fetch`. One live test calls the real Gemini API, and runs only when `GEMINI_API_KEY` is set.
- `tests/database.test.ts`: runs `schema.sql` and `seed.sql` in an in-memory Postgres and checks every RLS rule. For example, a viewer can't approve their own proposal, can't see others' proposals and can't change weights.

## Deploying to Vercel

1. Push this repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the repository. Vercel detects Next.js automatically.
3. Add the environment variables (above) under **Settings → Environment Variables**: the two Supabase values and `GEMINI_API_KEY`. Then deploy.
4. In Supabase, go to **Authentication → URL Configuration**. Set **Site URL** to your Vercel URL and add `https://<your-app>.vercel.app/auth/callback` to the **Redirect URLs**.

Every push to `main` then redeploys automatically.

## Data sources

- Panabo City Comprehensive Land Use Plan 2020 (hazard, soil, zoning, population and settlement tables)
- Barangay boundaries: `public/panabo_barangays.geojson`, from the TerraSpec capstone
- Basemap © OpenStreetMap contributors, © CARTO

AI-assisted development records are in [`docs/AI_PROMPTS.md`](docs/AI_PROMPTS.md).
