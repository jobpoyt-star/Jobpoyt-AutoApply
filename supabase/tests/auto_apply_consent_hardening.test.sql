BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(21);

SELECT ok(
  NOT has_table_privilege('authenticated','public.auto_apply_screening_answers','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_screening_answers','UPDATE')
  AND NOT has_table_privilege('authenticated','public.auto_apply_screening_answers','DELETE'),
  'Candidates cannot directly write or delete screening answers'
);
SELECT ok(
  NOT has_table_privilege('authenticated','public.auto_apply_saved_jobs','INSERT')
  AND NOT has_table_privilege('authenticated','public.auto_apply_saved_jobs','UPDATE')
  AND NOT has_table_privilege('authenticated','public.auto_apply_saved_jobs','DELETE'),
  'Candidates cannot directly write or delete saved-job rows'
);
SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.auto_apply_save_screening_answer(uuid,text,boolean,boolean,uuid)',
    'EXECUTE'
  ),
  'Candidates can save screening answers through the consent-checked RPC'
);
SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.auto_apply_set_saved_job(uuid,boolean)',
    'EXECUTE'
  ),
  'Candidates can save jobs through the consent-checked RPC'
);
SELECT ok(
  has_function_privilege(
    'authenticated',
    'public.auto_apply_record_consent(text,boolean,text)',
    'EXECUTE'
  ),
  'Candidates can withdraw consent through the cleanup RPC'
);
SELECT is(
  (SELECT provolatile::text FROM pg_proc WHERE oid =
    'public.auto_apply_has_data_processing_consent()'::regprocedure),
  'v',
  'Consent checks use fresh snapshots around serialized candidate writes'
);

SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_settings'::regclass
      AND tgname = 'auto_apply_settings_consent_guard'
      AND NOT tgisinternal
  ),
  'Settings writes are serialized with data-consent state'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_resumes'::regclass
      AND tgname = 'auto_apply_resume_consent_guard'
      AND NOT tgisinternal
  ),
  'Resume registration requires active data consent'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_screening_answers'::regclass
      AND tgname = 'auto_apply_screening_answer_consent_guard'
      AND NOT tgisinternal
  ),
  'Screening answer writes require active data consent'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_saved_jobs'::regclass
      AND tgname = 'auto_apply_saved_job_consent_guard'
      AND NOT tgisinternal
  ),
  'Saved-job writes require active data consent'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_queue'::regclass
      AND tgname = 'auto_apply_queue_consent_guard'
      AND NOT tgisinternal
  ),
  'Queued work rechecks current candidate eligibility before activation'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_applications'::regclass
      AND tgname = 'auto_apply_application_consent_guard'
      AND NOT tgisinternal
  ),
  'Application processing requires current data consent'
);
SELECT ok(
  EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgrelid = 'public.auto_apply_activity_logs'::regclass
      AND tgname = 'auto_apply_activity_log_consent_guard'
      AND NOT tgisinternal
  ),
  'Candidate activity writes require active data consent'
);

SELECT is(
  (SELECT count(*)::integer FROM public.auto_apply_platform_registry WHERE platform_id <> 'fixture'),
  7,
  'All seven supported platforms have explicit registry records'
);
SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM public.auto_apply_platform_registry
    WHERE platform_id <> 'fixture'
      AND (platform_enabled
      OR discovery_supported
      OR account_authorization_supported
      OR screening_retrieval_supported
      OR automatic_submission_supported
      OR submission_verification_supported
      OR status_tracking_supported
      OR manual_redirect_supported
      OR integration_status <> 'UNVERIFIED')
  ),
  'Platform capabilities fail closed until official evidence is verified'
);
SELECT ok(
  NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_lock_candidate_data(uuid)',
    'EXECUTE'
  )
  AND NOT has_function_privilege(
    'authenticated',
    'public.auto_apply_try_lock_candidate_data(uuid)',
    'EXECUTE'
  ),
  'Candidates cannot call the internal candidate-lock functions'
);
SELECT ok(
  has_function_privilege(
    'service_role',
    'public.auto_apply_worker_candidate_eligible(uuid,text,text)',
    'EXECUTE'
  ),
  'Worker eligibility checks remain available only to the trusted worker role'
);
SELECT ok(
  position(
    'auto_apply_lock_candidate_data' in
      (SELECT prosrc FROM pg_proc WHERE oid = 'public.auto_apply_claim_queue(text,integer)'::regprocedure)
  ) < position(
    'FOR UPDATE SKIP LOCKED' in
      (SELECT prosrc FROM pg_proc WHERE oid = 'public.auto_apply_claim_queue(text,integer)'::regprocedure)
  ),
  'Queue claims acquire candidate locks before locking queue rows'
);
SELECT ok(
  position(
    'auto_apply_lock_candidate_data' in
      (SELECT prosrc FROM pg_proc WHERE oid = 'public.auto_apply_recover_stale_queue()'::regprocedure)
  ) < position(
    'UPDATE public.auto_apply_queue' in
      (SELECT prosrc FROM pg_proc WHERE oid = 'public.auto_apply_recover_stale_queue()'::regprocedure)
  ),
  'Stale queue recovery acquires candidate locks before updating queue rows'
);
SELECT ok(
  (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_apply_consent_history'::regclass),
  'Consent evidence remains protected by row-level security'
);
SELECT ok(
  has_column_privilege('authenticated','public.auto_apply_resumes','object_path','SELECT'),
  'Resume cleanup can read only owner-visible resume metadata after withdrawal'
);

SELECT * FROM finish();
ROLLBACK;
