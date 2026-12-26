BEGIN;

CREATE OR REPLACE FUNCTION public.auto_apply_mark_notification_read(
  p_notification_id uuid,
  p_read boolean DEFAULT true
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  UPDATE public.auto_apply_notifications
  SET read_at = CASE WHEN p_read THEN coalesce(read_at,now()) ELSE NULL END
  WHERE id=p_notification_id AND candidate_id=auth.uid();
  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_mark_notification_read(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_mark_notification_read(uuid,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_mark_all_notifications_read()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  UPDATE public.auto_apply_notifications
  SET read_at=coalesce(read_at,now())
  WHERE candidate_id=auth.uid() AND read_at IS NULL;
  GET DIAGNOSTICS v_count=ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_mark_all_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_mark_all_notifications_read() TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_evaluate_automatic_decisions(
  p_candidate_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_match record;
  v_settings public.auto_apply_settings%ROWTYPE;
  v_job public.auto_apply_external_jobs%ROWTYPE;
  v_application public.auto_apply_applications%ROWTYPE;
  v_created integer := 0;
  v_key text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(p_candidate_id);

  SELECT * INTO v_settings
  FROM public.auto_apply_settings
  WHERE candidate_id=p_candidate_id
  FOR UPDATE;
  IF NOT FOUND
    OR NOT v_settings.onboarding_completed
    OR NOT v_settings.candidate_auto_apply_enabled
    OR v_settings.candidate_auto_apply_paused
    OR NOT EXISTS (
      SELECT 1 FROM public.auto_apply_feature_flags
      WHERE key='live_submission' AND enabled
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.auto_apply_feature_flags
      WHERE key='submission_worker' AND enabled
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.auto_apply_consent_history consent
      WHERE consent.candidate_id=p_candidate_id
        AND consent.consent_type='data_processing'
        AND consent.consented
        AND consent.created_at=(SELECT max(created_at) FROM public.auto_apply_consent_history
          WHERE candidate_id=p_candidate_id AND consent_type='data_processing')
    )
    OR NOT EXISTS (
      SELECT 1 FROM public.auto_apply_consent_history consent
      WHERE consent.candidate_id=p_candidate_id
        AND consent.consent_type='automatic_application'
        AND consent.consented
        AND consent.created_at=(SELECT max(created_at) FROM public.auto_apply_consent_history
          WHERE candidate_id=p_candidate_id AND consent_type='automatic_application')
    )
  THEN
    RETURN 0;
  END IF;

  FOR v_match IN
    SELECT match.*,job.*
    FROM public.auto_apply_job_matches match
    JOIN public.auto_apply_external_jobs job ON job.id=match.external_job_id
    WHERE match.candidate_id=p_candidate_id
      AND match.mandatory_requirements_met=true
      AND match.match_score>=v_settings.minimum_match_score
      AND job.active
      AND (job.expires_at IS NULL OR job.expires_at>now())
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_apply_applications application
        WHERE application.candidate_id=p_candidate_id
          AND application.external_job_id=job.id
      )
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(COALESCE(v_settings.excluded_companies,'[]'::jsonb)) company
        WHERE lower(trim(company))=lower(trim(COALESCE(job.company_name,'')))
      )
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(COALESCE(v_settings.excluded_job_titles,'[]'::jsonb)) title
        WHERE lower(trim(title))=lower(trim(job.title))
      )
      AND EXISTS (
        SELECT 1 FROM public.auto_apply_platform_registry platform
        WHERE platform.platform_id=job.platform_id
          AND platform.platform_enabled
          AND platform.automatic_submission_supported
          AND platform.integration_status='AVAILABLE'
          AND platform.capability_statuses->>'candidate_application_submission'='VERIFIED_SUPPORTED'
      )
  LOOP
    SELECT * INTO v_job
    FROM public.auto_apply_external_jobs
    WHERE id=v_match.external_job_id;
    IF v_settings.application_review_required THEN
      INSERT INTO public.auto_apply_applications (
        candidate_id,external_job_id,platform_id,canonical_job_fingerprint,status,idempotency_key
      ) VALUES (
        p_candidate_id,v_job.id,v_job.platform_id,v_job.canonical_fingerprint,
        'MANUAL_APPLY_REQUIRED',p_candidate_id::text || ':review:' || v_job.id::text
      ) ON CONFLICT (candidate_id,external_job_id) DO NOTHING
      RETURNING * INTO v_application;
      IF FOUND THEN
        INSERT INTO public.auto_apply_pending_actions (
          candidate_id,application_id,action_type,status,priority,reason,details
        ) VALUES (
          p_candidate_id,v_application.id,'CANDIDATE_CONFIRMATION','OPEN',70,
          'Application requires candidate review before submission',
          jsonb_build_object('automatic_review_required',true,'job_id',v_job.id)
        ) ON CONFLICT DO NOTHING;
        INSERT INTO public.auto_apply_notifications (
          candidate_id,notification_type,title,body,dedupe_key
        ) VALUES (
          p_candidate_id,'AUTO_APPLY_PENDING_ACTION','Application review required',
          'A matched job is ready for candidate review before any submission.',
          'application-review:' || v_application.id::text
        ) ON CONFLICT DO NOTHING;
        v_created := v_created + 1;
      END IF;
    ELSE
      v_key := p_candidate_id::text || ':submit:' || v_job.id::text;
      INSERT INTO public.auto_apply_applications (
        candidate_id,external_job_id,platform_id,canonical_job_fingerprint,status,idempotency_key
      ) VALUES (
        p_candidate_id,v_job.id,v_job.platform_id,v_job.canonical_fingerprint,'QUEUED',v_key
      ) ON CONFLICT (candidate_id,external_job_id) DO NOTHING
      RETURNING * INTO v_application;
      IF FOUND THEN
        INSERT INTO public.auto_apply_queue (
          operation_type,candidate_id,platform_id,application_id,idempotency_key,status,
          priority,scheduled_at,max_attempts,payload
        ) VALUES (
          'SUBMIT',p_candidate_id,v_job.platform_id,v_application.id,
          v_application.idempotency_key,'PENDING',50,now(),5,
          jsonb_build_object(
            'applicationId',v_application.id,
            'externalJobId',v_job.id,
            'candidateId',p_candidate_id,
            'platformId',v_job.platform_id,
            'canonicalFingerprint',v_job.canonical_fingerprint
          )
        ) ON CONFLICT (idempotency_key) DO NOTHING;
        v_created := v_created + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN v_created;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_evaluate_automatic_decisions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_evaluate_automatic_decisions(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_claim_mock_submission_tasks(
  p_worker_id text,
  p_limit integer DEFAULT 10,
  p_test_authorized boolean DEFAULT false
)
RETURNS SETOF public.auto_apply_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := greatest(1,least(coalesce(p_limit,10),10));
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_test_authorized IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Mock submission requires isolated test authorization';
  END IF;
  IF nullif(trim(coalesce(p_worker_id,'')),'') IS NULL THEN
    RAISE EXCEPTION 'Worker ID is required';
  END IF;
  RETURN QUERY
  WITH available AS (
    SELECT queue.id
    FROM public.auto_apply_queue queue
    JOIN public.auto_apply_applications application ON application.id=queue.application_id
    JOIN public.auto_apply_external_jobs job ON job.id=application.external_job_id
    WHERE queue.operation_type='SUBMIT'
      AND queue.status IN ('PENDING','RETRY')
      AND queue.candidate_id IS NOT NULL
      AND application.platform_id='fixture'
      AND job.platform_id='fixture'
      AND job.canonical_fingerprint LIKE 'fixture:%'
      AND queue.attempt_count<queue.max_attempts
    ORDER BY queue.priority,queue.scheduled_at
    FOR UPDATE SKIP LOCKED
    LIMIT v_limit
  )
  UPDATE public.auto_apply_queue queue
  SET status='LEASED',
      worker_id=left(trim(p_worker_id),200),
      lease_expires_at=now()+interval '5 minutes',
      attempt_count=queue.attempt_count+1,
      updated_at=now()
  FROM available
  WHERE queue.id=available.id
  RETURNING queue.*;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_claim_mock_submission_tasks(text,integer,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_claim_mock_submission_tasks(text,integer,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_cancel_pending_submission(
  p_application_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_application public.auto_apply_applications%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  SELECT * INTO v_application
  FROM public.auto_apply_applications
  WHERE id=p_application_id AND candidate_id=auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application is not owned by this candidate'; END IF;
  IF v_application.status NOT IN ('QUEUED','PROCESSING','SCREENING_PENDING','MISSING_DETAILS','MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED') THEN
    RAISE EXCEPTION 'Application cannot be cancelled in its current state';
  END IF;
  UPDATE public.auto_apply_queue
  SET status='CANCELLED',worker_id=NULL,lease_expires_at=NULL,updated_at=now()
  WHERE application_id=p_application_id
    AND status IN ('PENDING','LEASED','PROCESSING','RETRY');
  UPDATE public.auto_apply_applications
  SET status='CANCELLED',updated_at=now()
  WHERE id=p_application_id;
  UPDATE public.auto_apply_pending_actions
  SET status='CANCELLED',resolved_at=now(),updated_at=now()
  WHERE application_id=p_application_id
    AND status IN ('OPEN','IN_PROGRESS');
  INSERT INTO public.auto_apply_application_status_history (
    application_id,previous_status,new_status,actor_type,actor_id,reason,metadata
  ) VALUES (
    p_application_id,v_application.status,'CANCELLED','candidate',auth.uid(),
    'Candidate cancelled application','{"source":"candidate"}'::jsonb
  );
  INSERT INTO public.auto_apply_notifications (
    candidate_id,notification_type,title,body,dedupe_key
  ) VALUES (
    auth.uid(),'AUTO_APPLY_APPLICATION_UPDATED','Application cancelled',
    'Your queued or manual application was cancelled.',
    'application-cancelled:' || p_application_id::text
  ) ON CONFLICT DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_cancel_pending_submission(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_cancel_pending_submission(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_save_settings(p_settings jsonb)
RETURNS public.auto_apply_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entitlement jsonb;
  v_result public.auto_apply_settings%ROWTYPE;
  v_auto_enabled boolean;
  v_auto_paused boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  v_entitlement := public.auto_apply_entitlement();
  IF COALESCE((v_entitlement->>'dashboard_access')::boolean,false)=false THEN
    RAISE EXCEPTION 'Premium dashboard access is not authorized';
  END IF;
  IF COALESCE((p_settings->>'minimum_match_score')::integer,85) NOT BETWEEN 50 AND 100 THEN
    RAISE EXCEPTION 'Minimum matching score must be between 50 and 100';
  END IF;
  IF COALESCE((p_settings->>'daily_application_limit')::integer,20) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Daily application limit must be between 1 and 100';
  END IF;
  v_auto_enabled := COALESCE((p_settings->>'candidate_auto_apply_enabled')::boolean,false);
  v_auto_paused := COALESCE((p_settings->>'candidate_auto_apply_paused')::boolean,false);

  INSERT INTO public.auto_apply_settings (
    candidate_id,minimum_match_score,daily_application_limit,
    preferred_platforms,preferred_job_titles,preferred_skills,
    preferred_locations,work_modes,employment_types,
    salary_min,salary_max,salary_currency,notice_period,preferred_companies,
    excluded_companies,excluded_job_titles,preferred_industries,excluded_industries,
    notification_preferences,timezone,candidate_auto_apply_enabled,
    candidate_auto_apply_paused,application_review_required,
    screening_answers_require_review,automation_enabled,updated_at
  ) VALUES (
    auth.uid(),COALESCE((p_settings->>'minimum_match_score')::integer,85),
    COALESCE((p_settings->>'daily_application_limit')::integer,20),
    COALESCE(p_settings->'preferred_platforms','[]'::jsonb),
    COALESCE(p_settings->'preferred_job_titles','[]'::jsonb),
    COALESCE(p_settings->'preferred_skills','[]'::jsonb),
    COALESCE(p_settings->'preferred_locations','[]'::jsonb),
    COALESCE(p_settings->'work_modes','["remote","hybrid","onsite"]'::jsonb),
    COALESCE(p_settings->'employment_types','[]'::jsonb),
    NULLIF(p_settings->>'salary_min','')::integer,
    NULLIF(p_settings->>'salary_max','')::integer,
    COALESCE(NULLIF(p_settings->>'salary_currency',''),'INR'),
    NULLIF(p_settings->>'notice_period',''),
    COALESCE(p_settings->'preferred_companies','[]'::jsonb),
    COALESCE(p_settings->'excluded_companies','[]'::jsonb),
    COALESCE(p_settings->'excluded_job_titles','[]'::jsonb),
    COALESCE(p_settings->'preferred_industries','[]'::jsonb),
    COALESCE(p_settings->'excluded_industries','[]'::jsonb),
    COALESCE(p_settings->'notification_preferences','{"email":true,"in_app":true}'::jsonb),
    COALESCE(NULLIF(p_settings->>'timezone',''),'UTC'),
    v_auto_enabled,v_auto_paused,
    COALESCE((p_settings->>'application_review_required')::boolean,true),
    COALESCE((p_settings->>'screening_answers_require_review')::boolean,true),
    v_auto_enabled AND NOT v_auto_paused,now()
  )
  ON CONFLICT (candidate_id) DO UPDATE SET
    minimum_match_score=EXCLUDED.minimum_match_score,
    daily_application_limit=EXCLUDED.daily_application_limit,
    preferred_platforms=EXCLUDED.preferred_platforms,
    preferred_job_titles=EXCLUDED.preferred_job_titles,
    preferred_skills=EXCLUDED.preferred_skills,
    preferred_locations=EXCLUDED.preferred_locations,
    work_modes=EXCLUDED.work_modes,
    employment_types=EXCLUDED.employment_types,
    salary_min=EXCLUDED.salary_min,
    salary_max=EXCLUDED.salary_max,
    salary_currency=EXCLUDED.salary_currency,
    notice_period=EXCLUDED.notice_period,
    preferred_companies=EXCLUDED.preferred_companies,
    excluded_companies=EXCLUDED.excluded_companies,
    excluded_job_titles=EXCLUDED.excluded_job_titles,
    preferred_industries=EXCLUDED.preferred_industries,
    excluded_industries=EXCLUDED.excluded_industries,
    notification_preferences=EXCLUDED.notification_preferences,
    timezone=EXCLUDED.timezone,
    candidate_auto_apply_enabled=EXCLUDED.candidate_auto_apply_enabled,
    candidate_auto_apply_paused=EXCLUDED.candidate_auto_apply_paused,
    application_review_required=EXCLUDED.application_review_required,
    screening_answers_require_review=EXCLUDED.screening_answers_require_review,
    automation_enabled=EXCLUDED.automation_enabled,
    updated_at=now()
  RETURNING * INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_save_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_save_settings(jsonb) TO authenticated;

COMMIT;
