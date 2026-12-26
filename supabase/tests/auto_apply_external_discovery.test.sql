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
SELECT plan(14);

SELECT ok(
  NOT (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'live_discovery')
  AND NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_feature_flags
    WHERE key IN ('discovery_adzuna','discovery_greenhouse','discovery_lever','discovery_ashby')
      AND enabled
  ),
  'External discovery and every implemented provider default off'
);

SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_platform_registry
   WHERE platform_id IN ('adzuna','greenhouse','lever','ashby')),
  4,
  'The four documented API providers have separate registry entries'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM public.auto_apply_platform_registry
    WHERE platform_id IN ('adzuna','greenhouse','lever','ashby')
      AND (
        platform_enabled
        OR discovery_supported
        OR automatic_submission_supported
        OR manual_redirect_supported
        OR capability_statuses->>'job_discovery' = 'VERIFIED_SUPPORTED'
      )
  ),
  'Provider records do not imply approval, discovery activation, or submission capability'
);

SELECT ok(
  has_table_privilege('service_role','public.auto_apply_discovery_provider_state','SELECT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_discovery_provider_state','SELECT')
  AND NOT has_table_privilege('anon','public.auto_apply_discovery_provider_state','SELECT'),
  'Provider health and rate-limit state is server-only'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_claim_discovery_provider_request(text,integer,integer)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_claim_discovery_provider_request(text,integer,integer)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'anon',
    'public.auto_apply_claim_discovery_provider_request(text,integer,integer)',
    'EXECUTE'
  ),
  'Only the backend can claim provider rate-limit slots'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_record_discovery_provider_result(text,boolean,text,integer,integer)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_record_discovery_provider_result(text,boolean,text,integer,integer)',
    'EXECUTE'
  ),
  'Only the backend can write sanitized provider health results'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'anon',
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)',
    'EXECUTE'
  ),
  'Only the backend can persist external jobs and deterministic matches'
);

SELECT ok(
  NOT has_table_privilege('authenticated','public.auto_apply_external_jobs','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_external_jobs','UPDATE')
  AND NOT has_table_privilege('authenticated','public.auto_apply_job_matches','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_job_matches','UPDATE'),
  'Candidates cannot directly create external listings or change their match scores'
);

SELECT ok(
  NOT has_table_privilege('anon','public.auto_apply_applications','INSERT')
  AND NOT has_table_privilege('anon','public.auto_apply_queue','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_applications','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_queue','INSERT'),
  'Discovery does not grant application or queue writes to client roles'
);

SELECT ok(
  (SELECT position('auto_apply_applications' IN pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  )) = 0)
  AND (SELECT position('auto_apply_queue' IN pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  )) = 0),
  'External discovery persistence contains no application or submission-queue writes'
);

SELECT ok(
  (SELECT pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%data_processing%'
  AND pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%onboarding_completed%'
  AND pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%career_stage%'
  AND pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%subscription%'),
  'External match persistence independently rechecks consent, onboarding, candidate stage, and premium entitlement'
);

SELECT ok(
  (SELECT pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%live_discovery%'
  AND pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%discovery_%'
  AND pg_get_functiondef(
    'public.auto_apply_upsert_external_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%VERIFIED_SUPPORTED%'),
  'External persistence rechecks global, provider, and verified-capability gates'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_feature_flags
    WHERE key LIKE 'discovery_%'
      AND (config ? 'app_key' OR config ? 'api_key' OR config ? 'credential')
  ),
  'Provider credentials are not stored in user-readable feature-flag configuration'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auto_apply_discovery_provider_state'
      AND column_name = 'last_success_at'
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auto_apply_discovery_provider_state'
      AND column_name = 'last_error_code'
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auto_apply_discovery_provider_state'
      AND column_name = 'rate_window_request_count'
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
    AND table_name = 'auto_apply_discovery_provider_state'
    AND column_name = 'provider_retry_after_until'
  ),
  'Provider health, rate-limit, and retry-after fields are present'
);

SELECT * FROM finish();
ROLLBACK;
