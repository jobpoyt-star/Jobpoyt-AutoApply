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
SELECT plan(8);

SELECT ok(
  (SELECT enabled IS FALSE FROM public.auto_apply_feature_flags WHERE key = 'submission_worker')
  AND (SELECT enabled IS FALSE FROM public.auto_apply_feature_flags WHERE key = 'live_submission')
  AND (SELECT enabled IS FALSE FROM public.auto_apply_feature_flags WHERE key = 'global_module'),
  'Submission worker and global activation remain disabled by default'
);

SELECT ok(
  (SELECT column_default LIKE '%false%' FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'auto_apply_settings'
     AND column_name = 'candidate_auto_apply_enabled')
  AND (SELECT column_default LIKE '%false%' FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'auto_apply_settings'
     AND column_name = 'candidate_auto_apply_paused')
  AND (SELECT column_default LIKE '%true%' FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'auto_apply_settings'
     AND column_name = 'application_review_required'),
  'Candidate automation defaults off and application review defaults on'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_apply_queue'::regclass)
  AND NOT has_table_privilege('authenticated','public.auto_apply_queue','SELECT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_queue','UPDATE'),
  'Submission queue remains protected from candidate direct access'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_claim_submission_tasks(text,integer)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_claim_submission_tasks(text,integer)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'anon',
    'public.auto_apply_claim_submission_tasks(text,integer)',
    'EXECUTE'
  ),
  'Only the service role can claim submission tasks'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_submission_task_eligible(uuid)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_submission_task_eligible(uuid)',
    'EXECUTE'
  ),
  'Submission eligibility checks are service-only'
);

SELECT ok(
  pg_get_functiondef('public.auto_apply_claim_submission_tasks(text,integer)'::regprocedure)
    LIKE '%submission_worker%'
  AND pg_get_functiondef('public.auto_apply_claim_submission_tasks(text,integer)'::regprocedure)
    LIKE '%live_submission%'
  AND pg_get_functiondef('public.auto_apply_claim_submission_tasks(text,integer)'::regprocedure)
    LIKE '%FOR UPDATE SKIP LOCKED%',
  'Task claiming is kill-switch gated and concurrency safe'
);

SELECT ok(
  pg_get_functiondef('public.auto_apply_submission_task_eligible(uuid)'::regprocedure)
    LIKE '%auto_apply_worker_candidate_eligible%'
  AND pg_get_functiondef('public.auto_apply_submission_task_eligible(uuid)'::regprocedure)
    LIKE '%candidate_auto_apply_enabled%'
  AND pg_get_functiondef('public.auto_apply_submission_task_eligible(uuid)'::regprocedure)
    LIKE '%mandatory_requirements_met%',
  'Submission eligibility rechecks consent, candidate controls, and hard job requirements'
);

SELECT ok(
  pg_get_functiondef('public.auto_apply_submission_task_eligible(uuid)'::regprocedure)
    LIKE '%automatic_submission_supported%'
  AND pg_get_functiondef('public.auto_apply_submission_task_eligible(uuid)'::regprocedure)
    LIKE '%VERIFIED_SUPPORTED%'
  AND pg_get_functiondef('public.auto_apply_submission_task_eligible(uuid)'::regprocedure)
    LIKE '%auto_apply_resumes%',
  'Submission requires verified platform capability and a private active resume'
);

SELECT * FROM finish();
ROLLBACK;
