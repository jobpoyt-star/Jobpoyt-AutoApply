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
SELECT plan(18);

SELECT ok(
  NOT (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'background_discovery_scheduler')
  AND NOT (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'background_discovery_worker')
  AND NOT (SELECT enabled FROM public.auto_apply_scheduler_config WHERE id = 1)
  AND NOT (SELECT cron_registered FROM public.auto_apply_scheduler_config WHERE id = 1),
  'Scheduler and background worker are disabled by default and have no registered cron'
);

SELECT ok(
  (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'background_worker') IS FALSE
  AND (SELECT enabled FROM public.auto_apply_feature_flags WHERE key = 'candidate_automation') IS FALSE,
  'The discovery worker does not enable existing application automation'
);

SELECT ok(
  to_regclass('public.auto_apply_discovery_queue') IS NOT NULL
  AND to_regclass('public.auto_apply_queue') IS NOT NULL
  AND to_regclass('public.auto_apply_discovery_queue')
    <> to_regclass('public.auto_apply_queue'),
  'Discovery tasks use a distinct queue from application submission tasks'
);

SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_apply_discovery_queue'::regclass)
  AND NOT has_table_privilege('authenticated','public.auto_apply_discovery_queue','SELECT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_discovery_queue','INSERT')
  AND NOT has_table_privilege('anon','public.auto_apply_discovery_queue','SELECT'),
  'Discovery queue is RLS protected and server-only'
);

SELECT ok(
  has_table_privilege('service_role','public.auto_apply_worker_runs','INSERT')
  AND has_table_privilege('service_role','public.auto_apply_worker_runs','UPDATE')
  AND NOT has_table_privilege('authenticated','public.auto_apply_worker_runs','SELECT')
  AND has_table_privilege('service_role','public.auto_apply_platform_registry','SELECT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_discovery_queue','SELECT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_discovery_queue','INSERT'),
  'Worker metadata and provider configuration are server-readable, never candidate-writable'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_index
    WHERE indexrelid = 'public.auto_apply_discovery_queue_one_active_candidate_idx'::regclass
      AND indisunique
  ),
  'A candidate cannot have duplicate active discovery tasks'
);

SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.auto_apply_set_background_discovery_preferences(boolean,boolean,integer,jsonb)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'anon',
    'public.auto_apply_set_background_discovery_preferences(boolean,boolean,integer,jsonb)',
    'EXECUTE'
  )
  AND pg_get_functiondef(
    'public.auto_apply_set_background_discovery_preferences(boolean,boolean,integer,jsonb)'::regprocedure
  ) LIKE '%status = ''CANCELLED''%',
  'Candidate controls use an authenticated RPC and pausing/disabling cancels queued discovery'
);

SELECT ok(
  has_function_privilege('service_role','public.auto_apply_schedule_discovery_tasks()','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.auto_apply_schedule_discovery_tasks()','EXECUTE')
  AND has_function_privilege('service_role','public.auto_apply_claim_discovery_tasks(text,integer)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.auto_apply_claim_discovery_tasks(text,integer)','EXECUTE'),
  'Only the backend can schedule or claim discovery tasks'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_finish_discovery_task(uuid,text,text,text,integer,integer,integer,text)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_finish_discovery_task(uuid,text,text,text,integer,integer,integer,text)',
    'EXECUTE'
  ),
  'Only the trusted worker can finalize discovery leases'
);

SELECT ok(
  has_function_privilege('service_role','public.auto_apply_get_background_discovery_profile(uuid)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.auto_apply_get_background_discovery_profile(uuid)','EXECUTE')
  AND pg_get_functiondef('public.auto_apply_get_background_discovery_profile(uuid)'::regprocedure)
      NOT LIKE '%email%'
  AND pg_get_functiondef('public.auto_apply_get_background_discovery_profile(uuid)'::regprocedure)
      NOT LIKE '%resume%',
  'The worker receives only approved matching fields, never contact or resume content'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_upsert_background_discovery_matches(uuid,text,jsonb)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_upsert_background_discovery_matches(uuid,text,jsonb)',
    'EXECUTE'
  )
  AND pg_get_functiondef(
    'public.auto_apply_upsert_background_discovery_matches(uuid,text,jsonb)'::regprocedure
  ) LIKE '%auto_apply_background_discovery_eligible%',
  'Background persistence atomically rechecks scheduler, worker, entitlement, and consent gates'
);

SELECT ok(
  position('auto_apply_queue' IN pg_get_functiondef(
    'public.auto_apply_claim_discovery_tasks(text,integer)'::regprocedure
  )) = 0
  AND position('auto_apply_applications' IN pg_get_functiondef(
    'public.auto_apply_claim_discovery_tasks(text,integer)'::regprocedure
  )) = 0,
  'The discovery claim RPC cannot process application or submission queue rows'
);

SELECT ok(
  pg_get_functiondef('public.auto_apply_background_candidate_authorized(uuid)'::regprocedure)
    LIKE '%auto_apply_consent_history%'
  AND pg_get_functiondef('public.auto_apply_background_candidate_authorized(uuid)'::regprocedure)
    LIKE '%subscriptions%'
  AND pg_get_functiondef('public.auto_apply_background_discovery_eligible(uuid)'::regprocedure)
    LIKE '%background_discovery_worker%'
  AND pg_get_functiondef('public.auto_apply_background_discovery_eligible(uuid)'::regprocedure)
    LIKE '%scheduler_config%',
  'Eligibility is rechecked against consent, premium access, and scheduler/worker kill switches'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_consent_history'::regclass
      AND tgname = 'auto_apply_cancel_discovery_after_consent_withdrawal'
      AND NOT tgisinternal
  )
  AND pg_get_functiondef(
    'public.auto_apply_cancel_discovery_after_consent_withdrawal()'::regprocedure
  ) LIKE '%auto_apply_discovery_queue%'
  AND pg_get_functiondef(
    'public.auto_apply_cancel_discovery_after_consent_withdrawal()'::regprocedure
  ) LIKE '%paused_for_consent%',
  'Consent withdrawal cancels work and prevents automatic resumption'
);

SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_discovery_provider_daily_budget(text,integer)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_discovery_provider_daily_budget(text,integer)',
    'EXECUTE'
  )
  AND to_regclass('public.auto_apply_discovery_daily_budget') IS NOT NULL,
  'Provider daily request budgets are stored and claimed server-side'
);

SELECT ok(
  has_function_privilege('service_role','public.auto_apply_recover_discovery_tasks()','EXECUTE')
  AND pg_get_functiondef('public.auto_apply_recover_discovery_tasks()'::regprocedure)
    LIKE '%lease_expires_at%'
  AND pg_get_functiondef('public.auto_apply_recover_discovery_tasks()'::regprocedure)
    LIKE '%RETRY_SCHEDULED%',
  'Expired leases use bounded retry and dead-letter recovery'
);

SELECT ok(
  pg_get_functiondef(
    'public.auto_apply_finish_discovery_task(uuid,text,text,text,integer,integer,integer,text)'::regprocedure
  ) LIKE '%notification_preferences%'
  AND pg_get_functiondef(
    'public.auto_apply_finish_discovery_task(uuid,text,text,text,integer,integer,integer,text)'::regprocedure
  ) LIKE '%AUTO_APPLY_NEW_MATCH%',
  'Background notifications respect the candidate in-app notification preference'
);

SELECT ok(
  pg_get_functiondef('public.auto_apply_schedule_discovery_tasks()'::regprocedure)
    NOT LIKE '%cron.schedule%'
  AND NOT (SELECT enabled OR cron_registered FROM public.auto_apply_scheduler_config WHERE id = 1),
  'The Phase 7 production cron job is not registered by the migration'
);

SELECT * FROM finish();
ROLLBACK;
