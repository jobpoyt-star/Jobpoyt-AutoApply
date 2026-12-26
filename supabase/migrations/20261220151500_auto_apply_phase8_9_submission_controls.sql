BEGIN;

ALTER TABLE public.auto_apply_settings
  ADD COLUMN IF NOT EXISTS candidate_auto_apply_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS candidate_auto_apply_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS excluded_job_titles jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS application_review_required boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS screening_answers_require_review boolean NOT NULL DEFAULT true;

ALTER TABLE public.auto_apply_settings
  DROP CONSTRAINT IF EXISTS auto_apply_settings_excluded_job_titles_array_check;
ALTER TABLE public.auto_apply_settings
  ADD CONSTRAINT auto_apply_settings_excluded_job_titles_array_check
  CHECK (jsonb_typeof(excluded_job_titles) = 'array');

INSERT INTO public.auto_apply_feature_flags (key, enabled, config)
VALUES (
  'submission_worker',
  false,
  '{"approval_required":true,"max_batch_size":10,"mock_only_until_provider_authorization":true}'::jsonb
)
ON CONFLICT (key) DO UPDATE
SET enabled = false,
    config = EXCLUDED.config,
    updated_at = now();

CREATE OR REPLACE FUNCTION public.auto_apply_submission_task_eligible(
  p_application_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_application public.auto_apply_applications%ROWTYPE;
  v_candidate_id uuid;
  v_settings public.auto_apply_settings%ROWTYPE;
  v_profile jsonb;
  v_job public.auto_apply_external_jobs%ROWTYPE;
  v_match public.auto_apply_job_matches%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;

  SELECT application.candidate_id INTO v_candidate_id
  FROM public.auto_apply_applications application
  WHERE application.id = p_application_id;
  IF NOT FOUND OR v_candidate_id IS NULL THEN RETURN false; END IF;
  PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);

  SELECT * INTO v_application
  FROM public.auto_apply_applications application
  WHERE application.id = p_application_id
  FOR UPDATE;
  IF NOT FOUND OR v_application.status NOT IN ('QUEUED','PROCESSING') THEN RETURN false; END IF;

  SELECT * INTO v_settings
  FROM public.auto_apply_settings settings
  WHERE settings.candidate_id = v_candidate_id;
  IF NOT FOUND
    OR NOT v_settings.candidate_auto_apply_enabled
    OR v_settings.candidate_auto_apply_paused
    OR v_settings.application_review_required
    OR NOT v_settings.onboarding_completed
  THEN RETURN false; END IF;

  IF NOT public.auto_apply_worker_candidate_eligible(
    v_candidate_id,'SUBMIT',v_application.platform_id
  ) THEN RETURN false; END IF;

  SELECT profile.profile_data INTO v_profile
  FROM public.auto_apply_candidate_profiles profile
  WHERE profile.candidate_id = v_candidate_id;
  IF NOT FOUND
    OR NULLIF(trim(v_profile->>'full_name'),'') IS NULL
    OR NULLIF(trim(v_profile->>'email'),'') IS NULL
  THEN RETURN false; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_resumes resume
    WHERE resume.candidate_id = v_candidate_id
      AND resume.status = 'ACTIVE'
  ) THEN RETURN false; END IF;

  SELECT * INTO v_job
  FROM public.auto_apply_external_jobs job
  WHERE job.id = v_application.external_job_id;
  IF NOT FOUND OR NOT v_job.active OR (v_job.expires_at IS NOT NULL AND v_job.expires_at <= now()) THEN
    RETURN false;
  END IF;

  SELECT * INTO v_match
  FROM public.auto_apply_job_matches match
  WHERE match.candidate_id = v_candidate_id
    AND match.external_job_id = v_job.id;
  IF NOT FOUND
    OR v_match.match_score IS NULL
    OR v_match.match_score < v_settings.minimum_match_score
    OR v_match.mandatory_requirements_met IS DISTINCT FROM true
  THEN RETURN false; END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(v_settings.excluded_companies) excluded(company)
    WHERE lower(trim(excluded.company)) = lower(trim(COALESCE(v_job.company_name,'')))
  ) OR EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(v_settings.excluded_job_titles) excluded(title)
    WHERE lower(trim(excluded.title)) = lower(trim(v_job.title))
  ) THEN RETURN false; END IF;

  IF EXISTS (
    SELECT 1
    FROM public.auto_apply_screening_questions question
    WHERE question.external_job_id = v_job.id
      AND question.required
      AND NOT EXISTS (
        SELECT 1
        FROM public.auto_apply_screening_answers answer
        WHERE answer.candidate_id = v_candidate_id
          AND answer.question_id = question.id
          AND answer.candidate_confirmed_at IS NOT NULL
          AND (NOT question.sensitive OR answer.sensitive_confirmed)
      )
  ) THEN RETURN false; END IF;

  IF EXISTS (
    SELECT 1
    FROM public.auto_apply_pending_actions action
    WHERE action.application_id = v_application.id
      AND action.status IN ('OPEN','IN_PROGRESS')
  ) THEN RETURN false; END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.auto_apply_platform_registry platform
    JOIN public.auto_apply_platform_connections connection
      ON connection.platform_id = platform.platform_id
     AND connection.candidate_id = v_candidate_id
    WHERE platform.platform_id = v_application.platform_id
      AND platform.platform_enabled
      AND platform.integration_status = 'AVAILABLE'
      AND platform.automatic_submission_supported
      AND platform.capability_statuses->>'candidate_application_submission' = 'VERIFIED_SUPPORTED'
      AND connection.status = 'CONNECTED'
      AND connection.enabled
      AND connection.authorized_at IS NOT NULL
      AND (connection.expires_at IS NULL OR connection.expires_at > now())
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_submission_task_eligible(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_submission_task_eligible(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_claim_submission_tasks(
  p_worker_id text,
  p_limit integer DEFAULT 10
)
RETURNS SETOF public.auto_apply_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidate_id uuid;
  v_candidate_ids uuid[] := ARRAY[]::uuid[];
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit,10),10));
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF NULLIF(trim(COALESCE(p_worker_id,'')),'') IS NULL THEN
    RAISE EXCEPTION 'Worker ID is required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_feature_flags flag
    WHERE flag.key = 'global_module' AND flag.enabled
  ) OR NOT EXISTS (
    SELECT 1 FROM public.auto_apply_feature_flags flag
    WHERE flag.key = 'submission_worker' AND flag.enabled
  ) OR NOT EXISTS (
    SELECT 1 FROM public.auto_apply_feature_flags flag
    WHERE flag.key = 'live_submission' AND flag.enabled
  ) THEN
    RETURN;
  END IF;

  FOR v_candidate_id IN
    SELECT DISTINCT queue.candidate_id
    FROM public.auto_apply_queue queue
    WHERE queue.operation_type = 'SUBMIT'
      AND queue.candidate_id IS NOT NULL
      AND queue.status IN ('PENDING','RETRY')
      AND queue.scheduled_at <= now()
      AND (queue.retry_at IS NULL OR queue.retry_at <= now())
      AND queue.attempt_count < queue.max_attempts
    ORDER BY queue.candidate_id
    LIMIT v_limit
  LOOP
    PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
    v_candidate_ids := array_append(v_candidate_ids,v_candidate_id);
  END LOOP;

  RETURN QUERY
  WITH available AS (
    SELECT queue.id
    FROM public.auto_apply_queue queue
    WHERE queue.operation_type = 'SUBMIT'
      AND queue.candidate_id = ANY(v_candidate_ids)
      AND queue.status IN ('PENDING','RETRY')
      AND queue.scheduled_at <= now()
      AND (queue.retry_at IS NULL OR queue.retry_at <= now())
      AND queue.attempt_count < queue.max_attempts
      AND public.auto_apply_submission_task_eligible(queue.application_id)
    ORDER BY queue.priority ASC,queue.scheduled_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT v_limit
  )
  UPDATE public.auto_apply_queue queue
  SET status = 'LEASED',
      worker_id = left(trim(p_worker_id),200),
      lease_expires_at = now() + interval '5 minutes',
      attempt_count = queue.attempt_count + 1,
      updated_at = now()
  FROM available
  WHERE queue.id = available.id
  RETURNING queue.*;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_claim_submission_tasks(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_claim_submission_tasks(text,integer) TO service_role;

COMMIT;
