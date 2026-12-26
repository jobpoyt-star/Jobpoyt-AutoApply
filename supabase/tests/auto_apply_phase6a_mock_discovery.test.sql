BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(8);

SELECT ok(
  NOT (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'fixture_discovery')
  AND NOT (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'deterministic_matching')
  AND NOT (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'semantic_ai_matching'),
  'Fixture, deterministic, and semantic matching flags default off'
);
SELECT ok(
  NOT (SELECT platform_enabled FROM public.auto_apply_platform_registry WHERE platform_id = 'fixture')
  AND NOT (SELECT discovery_supported FROM public.auto_apply_platform_registry WHERE platform_id = 'fixture')
  AND NOT (SELECT automatic_submission_supported FROM public.auto_apply_platform_registry WHERE platform_id = 'fixture')
  AND NOT (SELECT manual_redirect_supported FROM public.auto_apply_platform_registry WHERE platform_id = 'fixture'),
  'Synthetic fixture registry cannot enable discovery or application actions'
);
SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_upsert_fixture_matches(uuid,jsonb)',
    'EXECUTE'
  ),
  'Only the backend service role can persist fixture matches'
);
SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_upsert_fixture_matches(uuid,jsonb)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'anon',
    'public.auto_apply_upsert_fixture_matches(uuid,jsonb)',
    'EXECUTE'
  ),
  'Client and anonymous roles cannot write fixture jobs or match scores'
);
SELECT ok(
  NOT has_table_privilege('authenticated','public.auto_apply_external_jobs','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_external_jobs','UPDATE')
  AND NOT has_table_privilege('authenticated','public.auto_apply_job_matches','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_job_matches','UPDATE'),
  'Candidates cannot write arbitrary external jobs or deterministic match results'
);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_platform_registry WHERE platform_id = 'fixture'),
  1,
  'The synthetic fixture source is isolated under its own disabled registry entry'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auto_apply_job_matches'
      AND column_name = 'score_breakdown'
  )
  AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'auto_apply_job_matches'
      AND column_name = 'eligibility_status'
  ),
  'Persisted matches retain deterministic scores and hard eligibility separately'
);
SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_external_jobs WHERE platform_id = 'fixture'),
  0,
  'Migration does not seed synthetic or external jobs'
);

SELECT * FROM finish();
ROLLBACK;
