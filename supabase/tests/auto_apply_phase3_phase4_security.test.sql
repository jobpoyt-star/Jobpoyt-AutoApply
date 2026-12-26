BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(12);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_apply_settings'::regclass),
  'Auto Apply settings enforce row-level security'
);
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_apply_candidate_profiles'::regclass),
  'Auto Apply candidate profiles enforce row-level security'
);
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_apply_resumes'::regclass),
  'Auto Apply resume metadata enforces row-level security'
);
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'storage.objects'::regclass),
  'Supabase objects enforce row-level security'
);
SELECT ok(
  NOT has_table_privilege('authenticated','public.auto_apply_platform_connections','SELECT'),
  'Candidates cannot query platform connection metadata directly'
);
SELECT ok(
  NOT has_column_privilege('authenticated','public.auto_apply_platform_connections','credential_reference','SELECT'),
  'Credential references are not exposed to authenticated users'
);
SELECT ok(
  NOT has_table_privilege('authenticated','public.auto_apply_consent_history','INSERT'),
  'Consent history is append-only through the consent RPC'
);
SELECT ok(
  NOT has_function_privilege('authenticated','public.auto_apply_claim_queue(text,integer)','EXECUTE'),
  'Queue claim RPC is unavailable to candidates'
);
SELECT ok(
  has_function_privilege('service_role','public.auto_apply_claim_queue(text,integer)','EXECUTE'),
  'Queue claim RPC is restricted to the service role'
);

SELECT set_config('request.jwt.claim.role','authenticated',true);
SELECT throws_ok(
  $$SELECT public.auto_apply_claim_queue('candidate-test',1)$$,
  'P0001',
  'Service role is required',
  'Queue claims reject authenticated callers'
);
SELECT throws_ok(
  $$SELECT public.auto_apply_settle_daily_quota(gen_random_uuid(),'FAILED')$$,
  'P0001',
  'Service role is required',
  'Quota settlement rejects authenticated callers'
);
SELECT throws_ok(
  $$SELECT public.auto_apply_transition_application(gen_random_uuid(),'SUBMITTED')$$,
  'P0001',
  'Only trusted backend or administrator operations may transition applications',
  'Application state transitions reject untrusted callers'
);

SELECT * FROM finish();
ROLLBACK;
