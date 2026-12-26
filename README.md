# Jobpoyt Auto Apply

Standalone React app and Supabase backend for the Auto Apply feature. Its UI, backend source, migrations, tests, and implementation docs are separated from the main Jobpoyt app.

## Local frontend

1. Copy `.env.example` to `.env.local`.
2. Set `VITE_SUPABASE_PUBLISHABLE_KEY` to the publishable key from the `Jobpoyt-AutoApply` Supabase project.
3. Install and start:

   ```powershell
   npm install
   npm run dev
   ```

Only the publishable key belongs in the browser app. Never put a Supabase secret/service-role key in `VITE_*` variables, source files, or a checked-in env file.

## Database and Edge Functions

The copied Auto Apply migrations create the feature-owned tables, policies, storage bucket, and RPC functions. They retain the existing premium-access rules. Those rules also depend on `public.profiles`, `public.subscriptions`, and `public.subscription_plan_prices` with the schemas used by the original Jobpoyt backend. This standalone migration bundle intentionally does not invent or loosen those non-Auto-Apply billing/profile schemas. Provision compatible base tables and trusted profile/subscription records before pushing the Auto Apply migrations; a new Auth signup by itself does not grant dashboard access.

After the prerequisite schemas are available:

```powershell
npx supabase login
npx supabase link --project-ref copmuhvafdlrzdbwhsir
npx supabase db push
npx supabase functions deploy auto-apply-api
npx supabase functions deploy auto-apply-worker
npx supabase functions deploy auto-apply-submission-worker
```

The Supabase CLI link/database operation requires Supabase CLI authentication and the project's database password; the publishable and secret API keys are not substitutes for those credentials. Do not put either key in this repository.

The original Jobpoyt Supabase project still requires an authorized operator to remove its deployed Auto Apply Edge Functions, tables, RPCs, and resume bucket. The source project account currently lacks the required database and Edge Function permissions; do not assume local file removal removes deployed Supabase objects.

Configure the worker secrets in the Supabase project before enabling scheduled work:

- `AUTO_APPLY_WORKER_SECRET`
- `AUTO_APPLY_SUBMISSION_WORKER_SECRET`
- `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` if Adzuna discovery is enabled
- Provider allowlists/board configuration as required: `AUTO_APPLY_PROVIDER_ALLOWLIST`, `AUTO_APPLY_GREENHOUSE_BOARD_TOKENS`, `AUTO_APPLY_LEVER_SITE_NAMES`, `AUTO_APPLY_ASHBY_BOARD_NAMES`

The platform-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` are consumed by the Edge Functions. Keep service-role and worker secrets server-side.

## Validation

```powershell
npm run type-check
npm run test:auto-apply
npm run build
```

SQL behavior tests are in `supabase/tests`. Run them against a local Supabase stack after the prerequisite profile/subscription schema is installed.
