BEGIN;

DO $$
BEGIN
  IF current_setting('auto_apply.validation_synthetic', true) IS DISTINCT FROM 'on'
    OR current_database() <> 'postgres'
    OR inet_server_port() <> 5432
    OR to_regclass('public.auto_apply_local_validation_identity') IS NULL
  THEN
    RAISE EXCEPTION 'Local-only test: do not run in Supabase Studio; use the authorized isolated local runner';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_local_validation_identity
    WHERE project_id = 'Jobpoyt-auto-apply-validation'
  ) THEN
    RAISE EXCEPTION 'The database is not marked as the isolated Auto Apply validation project';
  END IF;
END;
$$;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(24);

INSERT INTO auth.users (id, email) VALUES
  ('10000000-0000-4000-8000-000000000001', 'premium-one@auto-apply.test'),
  ('10000000-0000-4000-8000-000000000002', 'premium-two@auto-apply.test'),
  ('10000000-0000-4000-8000-000000000003', 'free@auto-apply.test'),
  ('10000000-0000-4000-8000-000000000004', 'expired@auto-apply.test'),
  ('10000000-0000-4000-8000-000000000005', 'recruiter@auto-apply.test'),
  ('10000000-0000-4000-8000-000000000006', 'fresherhub@auto-apply.test');

INSERT INTO public.profiles (id, email, name, role, career_stage) VALUES
  ('10000000-0000-4000-8000-000000000001', 'premium-one@auto-apply.test', 'Synthetic Candidate One', 'job_seeker', 'experienced'),
  ('10000000-0000-4000-8000-000000000002', 'premium-two@auto-apply.test', 'Synthetic Candidate Two', 'job_seeker', 'experienced'),
  ('10000000-0000-4000-8000-000000000003', 'free@auto-apply.test', 'Synthetic Free Candidate', 'job_seeker', 'experienced'),
  ('10000000-0000-4000-8000-000000000004', 'expired@auto-apply.test', 'Synthetic Expired Candidate', 'job_seeker', 'experienced'),
  ('10000000-0000-4000-8000-000000000005', 'recruiter@auto-apply.test', 'Synthetic Recruiter', 'recruiter', 'experienced'),
  ('10000000-0000-4000-8000-000000000006', 'fresherhub@auto-apply.test', 'Synthetic Fresher', 'job_seeker', 'fresher');

INSERT INTO public.subscriptions (user_id, plan, status, end_date, audience) VALUES
  ('10000000-0000-4000-8000-000000000001', 'premium', 'active', now() + interval '30 days', 'candidate'),
  ('10000000-0000-4000-8000-000000000002', 'premium', 'active', now() + interval '30 days', 'candidate'),
  ('10000000-0000-4000-8000-000000000004', 'premium', 'active', now() - interval '1 day', 'candidate'),
  ('10000000-0000-4000-8000-000000000005', 'premium', 'active', now() + interval '30 days', 'recruiter'),
  ('10000000-0000-4000-8000-000000000006', 'premium', 'active', now() + interval '30 days', 'candidate');

UPDATE public.auto_apply_feature_flags
SET enabled = true, updated_at = now()
WHERE key IN ('global_module', 'fixture_discovery', 'deterministic_matching');

INSERT INTO public.auto_apply_consent_history
  (candidate_id, consent_type, consented, text_version)
VALUES
  ('10000000-0000-4000-8000-000000000001', 'data_processing', true, 'local-test-v1');

INSERT INTO public.auto_apply_settings (candidate_id, onboarding_completed)
VALUES ('10000000-0000-4000-8000-000000000001', true);

INSERT INTO public.auto_apply_candidate_profiles (candidate_id, skills)
VALUES
  ('10000000-0000-4000-8000-000000000001', '["SQL","TypeScript"]'::jsonb),
  ('10000000-0000-4000-8000-000000000002', '["Python"]'::jsonb);

INSERT INTO public.auto_apply_external_jobs (
  id, platform_id, platform_job_id, canonical_fingerprint, original_job_url, title,
  active, source_provenance
) VALUES (
  '20000000-0000-4000-8000-000000000001', 'fixture', 'fx-save-001',
  'synthetic-save-fingerprint', 'https://fixture.invalid/jobs/fx-save-001',
  'Synthetic Saved Job', true, '{"synthetic":true}'::jsonb
);

INSERT INTO storage.objects (bucket_id, name, owner_id, metadata)
VALUES (
  'auto-apply-resumes',
  '10000000-0000-4000-8000-000000000001/fixture-resume.pdf',
  '10000000-0000-4000-8000-000000000001',
  '{"mimetype":"application/pdf","size":12}'::jsonb
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SELECT set_config('auto_apply.validation.premium_one', public.auto_apply_has_dashboard_access()::text, true);
SELECT set_config('auto_apply.validation.storage_owner_rows',
  (SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'auto-apply-resumes'), true);

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
SELECT set_config('auto_apply.validation.premium_two', public.auto_apply_has_dashboard_access()::text, true);
SELECT set_config('auto_apply.validation.cross_candidate_profiles',
  (SELECT count(*)::text FROM public.auto_apply_candidate_profiles), true);
SELECT set_config('auto_apply.validation.storage_other_rows',
  (SELECT count(*)::text FROM storage.objects WHERE bucket_id = 'auto-apply-resumes'), true);

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000003', true);
SELECT set_config('auto_apply.validation.free', public.auto_apply_has_dashboard_access()::text, true);
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000004', true);
SELECT set_config('auto_apply.validation.expired', public.auto_apply_has_dashboard_access()::text, true);
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000005', true);
SELECT set_config('auto_apply.validation.recruiter', public.auto_apply_has_dashboard_access()::text, true);
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000006', true);
SELECT set_config('auto_apply.validation.fresherhub', public.auto_apply_has_dashboard_access()::text, true);
RESET ROLE;

SELECT is(current_setting('auto_apply.validation.premium_one'), 'true', 'Active premium experienced candidate has access');
SELECT is(current_setting('auto_apply.validation.premium_two'), 'true', 'Second active premium candidate has access');
SELECT is(current_setting('auto_apply.validation.free'), 'false', 'Free candidate is denied access');
SELECT is(current_setting('auto_apply.validation.expired'), 'false', 'Expired premium candidate is denied access');
SELECT is(current_setting('auto_apply.validation.recruiter'), 'false', 'Recruiter account is denied candidate access');
SELECT is(current_setting('auto_apply.validation.fresherhub'), 'false', 'FresherHub candidate is excluded');
SELECT is(current_setting('auto_apply.validation.cross_candidate_profiles'), '1', 'RLS exposes only the signed-in candidate profile');
SELECT is(current_setting('auto_apply.validation.storage_other_rows'), '0', 'Private resume storage hides another candidate object');
SELECT is(current_setting('auto_apply.validation.storage_owner_rows'), '1', 'Candidate can read their own resume object');
SELECT is((SELECT public FROM storage.buckets WHERE id = 'auto-apply-resumes'), false, 'Resume bucket is private');

SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000002', true);
SELECT throws_ok(
  $$SELECT public.auto_apply_set_saved_job('20000000-0000-4000-8000-000000000001', true)$$,
  'P0001',
  'Active data-processing consent is required to save jobs',
  'Saving a job without consent is rejected'
);

SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SELECT is(
  public.auto_apply_set_saved_job('20000000-0000-4000-8000-000000000001', true),
  true,
  'Consented candidate can save a job'
);
SELECT public.auto_apply_set_saved_job('20000000-0000-4000-8000-000000000001', true);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_saved_jobs
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  1,
  'Repeated save does not create duplicate saved jobs'
);

SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT throws_ok(
  $$SELECT public.auto_apply_upsert_fixture_matches(
    '10000000-0000-4000-8000-000000000001', '[]'::jsonb
  )$$,
  'P0001',
  'Service role is required',
  'Authenticated matching persistence is rejected'
);

SELECT set_config('request.jwt.claim.role', 'service_role', true);
SELECT is(
  public.auto_apply_upsert_fixture_matches(
    '10000000-0000-4000-8000-000000000001',
    '[{"job":{"providerId":"fixture","sourceJobId":"fx-001","canonicalFingerprint":"synthetic-fingerprint-001","title":"Synthetic Engineer","companyName":"Synthetic Co","sourceProvenance":{"synthetic":true},"requiredSkills":["SQL"],"preferredSkills":[],"location":"Remote","workMode":"remote"},"match":{"eligibilityStatus":"ELIGIBLE","matchScore":90,"scoreBreakdown":{"skills":90},"algorithmVersion":"deterministic-v1"}}]'::jsonb
  ),
  1,
  'Service-role discovery persists one synthetic match'
);
SELECT public.auto_apply_upsert_fixture_matches(
  '10000000-0000-4000-8000-000000000001',
  '[{"job":{"providerId":"fixture","sourceJobId":"fx-001","canonicalFingerprint":"synthetic-fingerprint-001","title":"Synthetic Engineer","companyName":"Synthetic Co","sourceProvenance":{"synthetic":true},"requiredSkills":["SQL"],"preferredSkills":[],"location":"Remote","workMode":"remote"},"match":{"eligibilityStatus":"ELIGIBLE","matchScore":90,"scoreBreakdown":{"skills":90},"algorithmVersion":"deterministic-v1"}}]'::jsonb
);
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_external_jobs
   WHERE platform_id = 'fixture' AND platform_job_id = 'fx-001'),
  1,
  'Repeated discovery does not create duplicate fixture jobs'
);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_job_matches
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  1,
  'Repeated discovery does not create duplicate candidate matches'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
DO $$
BEGIN
  UPDATE public.auto_apply_job_matches SET match_score = 0
  WHERE candidate_id = '10000000-0000-4000-8000-000000000001';
  PERFORM set_config('auto_apply.validation.score_write', 'allowed', true);
EXCEPTION WHEN insufficient_privilege THEN
  PERFORM set_config('auto_apply.validation.score_write', 'blocked', true);
END;
$$;
RESET ROLE;
SELECT is(current_setting('auto_apply.validation.score_write'), 'blocked', 'Candidate cannot modify persisted match scores');

SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_queue
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'Discovery does not enqueue application or submission work'
);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_applications
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'Discovery does not create application records'
);
SELECT ok(
  (SELECT original_job_url LIKE 'https://fixture.invalid/%'
      AND external_application_url IS NULL
      AND canonical_url IS NULL
   FROM public.auto_apply_external_jobs
   WHERE platform_id = 'fixture' AND platform_job_id = 'fx-001'),
  'Synthetic discovery stores no external redirect or submission URL'
);

SELECT set_config('request.jwt.claim.role', 'authenticated', true);
SELECT set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
SELECT public.auto_apply_record_consent('data_processing', false, 'local-test-v1');
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_saved_jobs
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'Consent withdrawal removes saved jobs'
);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_settings
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001')
  +
  (SELECT count(*)::integer FROM public.auto_apply_candidate_profiles
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'Consent withdrawal removes Auto Apply profile and settings'
);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_job_matches
   WHERE candidate_id = '10000000-0000-4000-8000-000000000001'),
  0,
  'Consent withdrawal removes persisted matches'
);

SELECT * FROM finish();
ROLLBACK;
