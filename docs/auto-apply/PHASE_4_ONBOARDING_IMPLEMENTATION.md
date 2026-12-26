# AI Auto Apply — Phase 4 Onboarding

## Scope and isolation

Phase 4 adds a six-step setup flow for the feature-owned Auto Apply profile, resume, job preferences, platform preferences, automation settings, and explicit consent. It does not update `public.profiles`, the existing `resumes` bucket, or any existing Jobs/Auto Apply workflow. Existing profile import is a one-time, allowlisted, read-only copy after an explicit confirmation.

The onboarding preferences are saved to `auto_apply_settings`; the candidate snapshot is saved to `auto_apply_candidate_profiles`. Draft data is private to the candidate and is cleared after completion or data-processing consent withdrawal. The frontend and Edge Function never accept a candidate ID as the caller identity.

## Resume handling

- Resumes use the private `auto-apply-resumes` bucket and a candidate-owned `{auth.uid()}/{uuid}-{filename}` path.
- PDF and DOCX are accepted; the maximum size is 2 MiB.
- The 2 MiB maximum is currently hard-coded in the browser, Edge Function, migration, and storage bucket; it is not configurable.
- The Edge Function checks file size and file header before registering the object.
- Existing resumes are importable only from the same Supabase project's public `resumes` bucket and a filename prefixed with the caller's user ID. No arbitrary URL is fetched.
- The existing resume/profile is never changed.
- Resume preview URLs are signed for 60 seconds. Resume object paths are never used as public URLs.
- Parsing is not enabled. Profile fields can be entered manually and reviewed before saving; no resume content is sent to an AI provider.

## Consent and activation behavior

The profile step requires explicit `data_processing` consent before any draft can be persisted. The review step records a separate `automatic_application` decision in append-only consent history. Profile import has its own explicit import consent. Consent versions are recorded as `auto-apply-phase4-v1`.

Completing onboarding always saves `automation_enabled = false`. It does not enable discovery, submission, workers, scheduled jobs, or platform connections. Revoking automation consent records the withdrawal and forces automation off. Revoking data-processing consent also clears the independent draft/preferences/profile and removes private resume copies; it does not change the original Jobpoyt profile or resume. Withdrawal remains available after premium access expires or the global feature flag is disabled.

Live integration remains unavailable. Platform selection is preference-only. Existing feature flags continue to default to disabled.

## Server operations

The authenticated `auto-apply-api` Edge Function checks `auto_apply_entitlement()` before protected operations. Its Phase 4 operations are:

- `get_onboarding` and `save_onboarding_draft`
- `import_existing_profile` and `import_existing_resume`
- `register_resume`, `get_resume_url`, and `delete_resume`
- `record_consent` and `complete_onboarding`

Database RPCs apply ownership from `auth.uid()`, validate the premium entitlement, use allowlisted fields, and keep direct profile/settings writes unavailable. Storage policies require both the candidate-owned path and premium Auto Apply access.

## Local validation

Focused browser-independent validation tests run with:

```powershell
npm run test:auto-apply
```

Database policy and trusted-RPC checks are in `supabase/tests/auto_apply_phase3_phase4_security.test.sql`. Run those only with a local Supabase test database. Docker was unavailable during implementation, so the SQL migration and pgTAP suite could not be executed here.

## Deployment and validation history

A separately authorized follow-up applied the Phase 3 and Phase 4 migrations to the linked Supabase project and deployed `auto-apply-api` version 2 with JWT verification enabled. The downloaded deployed source matched the local source (SHA-256 `F6F868A774A83594D7735EC3187804D9DB8F91ACC28A01B1508BA46BDAC8CF00`). The global Auto Apply feature flag remains disabled.

The SQL Editor screenshot showed the final `ok 12` assertion, which is a passing assertion rather than a failure; it is not sufficient evidence that the entire pgTAP suite passed. Docker was unavailable for a fresh local migration/test run.

Phase 5 migration and function changes are local-only and have not been run or deployed. Do not run Phase 5 against the linked project as part of this work.
