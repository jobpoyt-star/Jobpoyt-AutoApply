BEGIN;

ALTER TABLE public.auto_apply_pending_actions
  DROP CONSTRAINT IF EXISTS auto_apply_pending_actions_status_check;
ALTER TABLE public.auto_apply_pending_actions
  ADD CONSTRAINT auto_apply_pending_actions_status_check
  CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','DISMISSED','CANCELLED','SKIPPED','EXPIRED'));

CREATE OR REPLACE FUNCTION public.auto_apply_create_application_decision(
  p_external_job_id uuid,
  p_decision text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.auto_apply_applications
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_match public.auto_apply_job_matches%ROWTYPE;
  v_job public.auto_apply_external_jobs%ROWTYPE;
  v_settings public.auto_apply_settings%ROWTYPE;
  v_application public.auto_apply_applications%ROWTYPE;
  v_status text;
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;
  IF p_decision NOT IN ('SKIP','MANUAL_APPLY','QUEUE_AUTOMATIC') THEN
    RAISE EXCEPTION 'Invalid application decision';
  END IF;

  SELECT * INTO v_job
  FROM public.auto_apply_external_jobs
  WHERE id = p_external_job_id
    AND active
    AND (expires_at IS NULL OR expires_at > now());
  IF NOT FOUND THEN RAISE EXCEPTION 'The matched job is no longer available'; END IF;

  SELECT * INTO v_match
  FROM public.auto_apply_job_matches
  WHERE candidate_id = auth.uid() AND external_job_id = p_external_job_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The job match is not available to this candidate'; END IF;

  SELECT * INTO v_settings
  FROM public.auto_apply_settings
  WHERE candidate_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Complete Auto Apply onboarding before making application decisions'; END IF;
  IF v_match.match_score IS NULL
    OR v_match.match_score < v_settings.minimum_match_score
    OR v_match.mandatory_requirements_met IS DISTINCT FROM true
  THEN
    RAISE EXCEPTION 'The job is below the configured match or eligibility threshold';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(COALESCE(v_settings.excluded_companies,'[]'::jsonb)) company
    WHERE lower(trim(company)) = lower(trim(COALESCE(v_job.company_name,'')))
  ) OR EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(COALESCE(v_settings.excluded_job_titles,'[]'::jsonb)) title
    WHERE lower(trim(title)) = lower(trim(v_job.title))
  ) THEN
    RAISE EXCEPTION 'The job matches a candidate exclusion';
  END IF;

  SELECT * INTO v_application
  FROM public.auto_apply_applications
  WHERE candidate_id = auth.uid() AND external_job_id = p_external_job_id;
  IF FOUND THEN
    RETURN v_application;
  END IF;

  v_key := left(coalesce(nullif(trim(p_idempotency_key),''),gen_random_uuid()::text),200);
  IF EXISTS (SELECT 1 FROM public.auto_apply_applications WHERE idempotency_key = v_key) THEN
    SELECT * INTO v_application
    FROM public.auto_apply_applications
    WHERE idempotency_key = v_key AND candidate_id = auth.uid();
    IF FOUND THEN RETURN v_application; END IF;
    RAISE EXCEPTION 'The idempotency key belongs to another application';
  END IF;

  v_status := CASE p_decision
    WHEN 'SKIP' THEN 'SKIPPED'
    WHEN 'MANUAL_APPLY' THEN 'MANUAL_APPLY_REQUIRED'
    WHEN 'QUEUE_AUTOMATIC' THEN 'QUEUED'
  END;

  IF p_decision = 'QUEUE_AUTOMATIC' THEN
    IF NOT v_settings.candidate_auto_apply_enabled
      OR v_settings.candidate_auto_apply_paused
      OR v_settings.application_review_required
      OR NOT v_settings.onboarding_completed
      OR NOT EXISTS (
        SELECT 1 FROM public.auto_apply_consent_history consent
        WHERE consent.candidate_id = auth.uid()
          AND consent.consent_type = 'automatic_application'
          AND consent.consented
          AND consent.created_at = (
            SELECT max(latest.created_at)
            FROM public.auto_apply_consent_history latest
            WHERE latest.candidate_id = auth.uid()
              AND latest.consent_type = 'automatic_application'
          )
      )
    THEN
      RAISE EXCEPTION 'Automatic application is not approved or is paused';
    END IF;
  END IF;

  INSERT INTO public.auto_apply_applications (
    candidate_id,external_job_id,platform_id,canonical_job_fingerprint,status,idempotency_key
  ) VALUES (
    auth.uid(),v_job.id,v_job.platform_id,v_job.canonical_fingerprint,v_status,v_key
  ) RETURNING * INTO v_application;

  INSERT INTO public.auto_apply_application_status_history (
    application_id,previous_status,new_status,actor_type,actor_id,reason,metadata
  ) VALUES (
    v_application.id,'DISCOVERED',v_status,'candidate',auth.uid(),
    'Candidate application decision',
    jsonb_build_object('decision',p_decision,'source','dashboard')
  );

  IF p_decision = 'MANUAL_APPLY' THEN
    INSERT INTO public.auto_apply_pending_actions (
      candidate_id,application_id,action_type,status,priority,reason,details
    ) VALUES (
      auth.uid(),v_application.id,'MANUAL_APPLICATION','OPEN',80,
      'Candidate action required for manual application',
      jsonb_build_object('job_url',v_job.canonical_url,'source','dashboard')
    );
  END IF;

  INSERT INTO public.auto_apply_notifications (
    candidate_id,notification_type,title,body,dedupe_key
  ) VALUES (
    auth.uid(),
    CASE p_decision WHEN 'MANUAL_APPLY' THEN 'AUTO_APPLY_PENDING_ACTION' ELSE 'AUTO_APPLY_APPLICATION_UPDATED' END,
    CASE p_decision WHEN 'MANUAL_APPLY' THEN 'Manual application action required' ELSE 'Application decision recorded' END,
    left(COALESCE(v_job.title,'Matched job') || ' at ' || COALESCE(v_job.company_name,'the listed company'),500),
    'application-decision:' || v_application.id::text
  ) ON CONFLICT DO NOTHING;

  RETURN v_application;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_create_application_decision(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_create_application_decision(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_resolve_pending_action(
  p_action_id uuid,
  p_resolution text,
  p_reason text DEFAULT NULL
)
RETURNS public.auto_apply_pending_actions
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_action public.auto_apply_pending_actions%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF p_resolution NOT IN ('RESOLVED','DISMISSED','CANCELLED','SKIPPED') THEN
    RAISE EXCEPTION 'Invalid pending-action resolution';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());

  SELECT * INTO v_action
  FROM public.auto_apply_pending_actions
  WHERE id = p_action_id
    AND candidate_id = auth.uid()
    AND status IN ('OPEN','IN_PROGRESS')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending action is not available or was already resolved'; END IF;

  UPDATE public.auto_apply_pending_actions
  SET status = p_resolution,
      reason = left(coalesce(nullif(trim(p_reason),''),reason),2000),
      resolved_at = now(),
      updated_at = now()
  WHERE id = v_action.id
  RETURNING * INTO v_action;

  IF v_action.application_id IS NOT NULL THEN
    IF p_resolution = 'CANCELLED' THEN
      UPDATE public.auto_apply_applications
      SET status = 'CANCELLED',updated_at = now()
      WHERE id = v_action.application_id
        AND candidate_id = auth.uid()
        AND status IN ('MANUAL_APPLY_REQUIRED','SCREENING_PENDING','MISSING_DETAILS','QUEUED','PROCESSING','REDIRECT_REQUIRED');
    ELSE
      INSERT INTO public.auto_apply_activity_logs (
        candidate_id,actor_type,actor_id,action,entity_type,entity_id,details
      ) VALUES (
        auth.uid(),'candidate',auth.uid(),'PENDING_ACTION_RESOLVED','pending_action',
        v_action.id::text,jsonb_build_object('resolution',p_resolution)
      );
    END IF;
  END IF;

  INSERT INTO public.auto_apply_notifications (
    candidate_id,notification_type,title,body,dedupe_key
  ) VALUES (
    auth.uid(),'AUTO_APPLY_PENDING_ACTION','Pending action updated',
    'A pending Auto Apply action was ' || lower(p_resolution) || '.',
    'pending-action:' || v_action.id::text || ':' || p_resolution
  ) ON CONFLICT DO NOTHING;

  RETURN v_action;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_resolve_pending_action(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_resolve_pending_action(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_get_screening_state(
  p_application_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_applications
    WHERE id = p_application_id AND candidate_id = auth.uid()
  ) THEN RAISE EXCEPTION 'Application is not owned by this candidate'; END IF;
  RETURN jsonb_build_object(
    'questions',(
      SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id',question.id,'question_text',question.question_text,'answer_type',question.answer_type,
        'required',question.required,'sensitive',question.sensitive,
        'answer',(
          SELECT jsonb_build_object(
            'id',answer.id,'answer_text',answer.answer_text,'reusable',answer.reusable,
            'sensitive_confirmed',answer.sensitive_confirmed,'candidate_confirmed_at',answer.candidate_confirmed_at
          ) FROM public.auto_apply_screening_answers answer
          WHERE answer.question_id = question.id AND answer.candidate_id = auth.uid()
          ORDER BY answer.updated_at DESC LIMIT 1
        )
      ) ORDER BY question.created_at),'[]'::jsonb)
      FROM public.auto_apply_screening_questions question
      JOIN public.auto_apply_applications application
        ON application.external_job_id = question.external_job_id
      WHERE application.id = p_application_id AND application.candidate_id = auth.uid()
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_get_screening_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_get_screening_state(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_resolve_missing_profile(
  p_updates jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile jsonb;
  v_allowed text[] := ARRAY[
    'full_name','email','phone','city','state','country','current_designation','current_company',
    'professional_summary','total_experience_years','relevant_experience_years','salary_expected',
    'notice_period','work_authorization','willing_to_relocate','skills','education',
    'employment_history','linkedin_url','portfolio_url','github_url'
  ];
  v_key text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF p_updates IS NULL OR jsonb_typeof(p_updates) <> 'object'
    OR octet_length(p_updates::text) > 65536
  THEN RAISE EXCEPTION 'Valid profile updates are required'; END IF;
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_updates)
  LOOP
    IF NOT v_key = ANY(v_allowed) THEN RAISE EXCEPTION 'Unsupported profile field'; END IF;
  END LOOP;
  SELECT coalesce(profile.profile_data,'{}'::jsonb) INTO v_profile
  FROM public.auto_apply_candidate_profiles profile
  WHERE profile.candidate_id = auth.uid();
  IF v_profile IS NULL THEN v_profile := '{}'::jsonb; END IF;
  v_profile := v_profile || p_updates;
  UPDATE public.auto_apply_candidate_profiles
  SET profile_data = v_profile,updated_at = now()
  WHERE candidate_id = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Candidate profile is not initialized'; END IF;
  RETURN v_profile;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_resolve_missing_profile(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_resolve_missing_profile(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_candidate_application_status(
  p_application_id uuid,
  p_reported_status text,
  p_request_id uuid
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
  IF p_request_id IS NULL OR p_reported_status NOT IN ('APPLIED','IN_PROGRESS','NOT_APPLIED') THEN
    RAISE EXCEPTION 'A valid candidate status and request ID are required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;

  SELECT * INTO v_application
  FROM public.auto_apply_applications
  WHERE id = p_application_id
    AND candidate_id = auth.uid()
    AND status IN ('MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED','VERIFICATION_REQUIRED')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Candidate status is only available for manual applications'; END IF;

  IF p_reported_status = 'APPLIED' AND v_application.status <> 'VERIFICATION_REQUIRED' THEN
    UPDATE public.auto_apply_applications
    SET status='VERIFICATION_REQUIRED',updated_at=now()
    WHERE id=v_application.id;
    INSERT INTO public.auto_apply_application_status_history (
      application_id,previous_status,new_status,actor_type,actor_id,reason,correlation_id,metadata
    ) VALUES (
      v_application.id,v_application.status,'VERIFICATION_REQUIRED','candidate',auth.uid(),
      'Candidate reported manual application completion',p_request_id::text,
      '{"submission_origin":"manual","confirmation_status":"candidate_reported","provider_confirmed":false}'::jsonb
    );
  END IF;

  INSERT INTO public.auto_apply_activity_logs (
    candidate_id,actor_type,actor_id,action,entity_type,entity_id,details
  ) VALUES (
    auth.uid(),'candidate',auth.uid(),'CANDIDATE_REPORTED_APPLICATION_STATUS','application',
    v_application.id::text,jsonb_build_object(
      'request_id',p_request_id,'reported_status',p_reported_status,
      'provider_confirmed',false
    )
  ) ON CONFLICT DO NOTHING;

  INSERT INTO public.auto_apply_notifications (
    candidate_id,notification_type,title,body,dedupe_key
  ) VALUES (
    auth.uid(),'AUTO_APPLY_APPLICATION_UPDATED','Application status updated',
    'Your candidate-reported status was recorded. Provider confirmation is still required.',
    'candidate-status:' || v_application.id::text || ':' || p_request_id::text
  ) ON CONFLICT DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_candidate_application_status(uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_candidate_application_status(uuid,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_finalize_submission_task(
  p_queue_id uuid,
  p_application_id uuid,
  p_outcome text,
  p_receipt jsonb DEFAULT NULL,
  p_sanitized_error text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_queue public.auto_apply_queue%ROWTYPE;
  v_application public.auto_apply_applications%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Service role is required'; END IF;
  IF p_outcome NOT IN ('SUBMITTED','FAILED','AMBIGUOUS') THEN RAISE EXCEPTION 'Invalid submission outcome'; END IF;

  SELECT * INTO v_queue
  FROM public.auto_apply_queue
  WHERE id=p_queue_id AND application_id=p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Submission task not found'; END IF;
  IF v_queue.status='SUCCEEDED' THEN RETURN jsonb_build_object('finalized',true,'idempotent',true); END IF;

  SELECT * INTO v_application
  FROM public.auto_apply_applications
  WHERE id=p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;

  IF p_outcome='SUBMITTED' THEN
    IF p_receipt IS NULL
      OR NULLIF(p_receipt->>'receipt_id','') IS NULL
      OR NULLIF(p_receipt->>'adapter','') IS NULL
      OR p_receipt->>'confirmation_status' <> 'confirmed'
    THEN RAISE EXCEPTION 'A verified submission receipt is required'; END IF;
    PERFORM public.auto_apply_transition_application(
      p_application_id,'SUBMITTED','Verified adapter submission receipt',
      v_queue.idempotency_key,
      jsonb_build_object(
        'confirmation_status','confirmed','verification_method','verified_receipt',
        'evidence_reference',p_receipt->>'receipt_id','submission_origin','automation',
        'adapter',p_receipt->>'adapter'
      )
    );
    UPDATE public.auto_apply_queue
    SET status='SUCCEEDED',worker_id=NULL,lease_expires_at=NULL,sanitized_error=NULL,updated_at=now()
    WHERE id=v_queue.id;
  ELSIF p_outcome='FAILED' THEN
    PERFORM public.auto_apply_transition_application(
      p_application_id,'FAILED','Confirmed submission failure',
      v_queue.idempotency_key,
      jsonb_build_object(
        'confirmation_status','confirmed','submission_origin','automation',
        'submission_outcome','confirmed_failure'
      )
    );
    PERFORM public.auto_apply_settle_daily_quota(p_application_id,'FAILED');
    UPDATE public.auto_apply_queue
    SET status='SUCCEEDED',worker_id=NULL,lease_expires_at=NULL,
        error_category='SUBMISSION_FAILED',
        sanitized_error=left(coalesce(p_sanitized_error,'Confirmed submission failure'),500),
        updated_at=now()
    WHERE id=v_queue.id;
  ELSE
    PERFORM public.auto_apply_settle_daily_quota(p_application_id,'UNCERTAIN');
    UPDATE public.auto_apply_applications
    SET status='VERIFICATION_REQUIRED',updated_at=now()
    WHERE id=p_application_id;
    INSERT INTO public.auto_apply_application_status_history (
      application_id,previous_status,new_status,actor_type,reason,correlation_id,metadata
    ) VALUES (
      p_application_id,v_application.status,'VERIFICATION_REQUIRED','worker',
      'Ambiguous submission outcome requires candidate verification',
      v_queue.idempotency_key,
      '{"submission_origin":"automation","confirmation_status":"ambiguous"}'::jsonb
    );
    UPDATE public.auto_apply_queue
    SET status='DEAD_LETTER',worker_id=NULL,lease_expires_at=NULL,
        error_category='SUBMISSION_UNCERTAIN',
        sanitized_error='Submission result is uncertain; manual verification required',
        updated_at=now()
    WHERE id=v_queue.id;
    INSERT INTO public.auto_apply_pending_actions (
      candidate_id,application_id,action_type,status,priority,reason,details
    ) VALUES (
      v_application.candidate_id,v_application.id,'VERIFICATION_REQUIRED','OPEN',20,
      'Submission outcome is ambiguous',
      jsonb_build_object('queue_id',v_queue.id,'manual_verification_required',true)
    ) ON CONFLICT DO NOTHING;
  END IF;

  INSERT INTO public.auto_apply_notifications (
    candidate_id,notification_type,title,body,dedupe_key
  ) VALUES (
    v_application.candidate_id,
    CASE p_outcome WHEN 'SUBMITTED' THEN 'AUTO_APPLY_APPLICATION_UPDATED'
                   WHEN 'FAILED' THEN 'AUTO_APPLY_APPLICATION_UPDATED'
                   ELSE 'AUTO_APPLY_PENDING_ACTION' END,
    CASE p_outcome WHEN 'SUBMITTED' THEN 'Application submission confirmed'
                   WHEN 'FAILED' THEN 'Application submission failed'
                   ELSE 'Application verification required' END,
    CASE p_outcome WHEN 'SUBMITTED' THEN 'The submission worker received a verified adapter receipt.'
                   WHEN 'FAILED' THEN 'The submission worker confirmed a provider-side failure.'
                   ELSE 'Submission status is uncertain. Verify manually before retrying.' END,
    'submission-result:' || v_application.id::text || ':' || p_outcome
  ) ON CONFLICT DO NOTHING;

  RETURN jsonb_build_object('finalized',true,'outcome',p_outcome,'application_id',p_application_id);
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_finalize_submission_task(uuid,uuid,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_finalize_submission_task(uuid,uuid,text,jsonb,text) TO service_role;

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
  IF v_auto_enabled AND NOT EXISTS (
    SELECT 1 FROM public.auto_apply_consent_history
    WHERE candidate_id=auth.uid()
      AND consent_type='automatic_application'
      AND consented
      AND created_at=(SELECT max(created_at) FROM public.auto_apply_consent_history
                      WHERE candidate_id=auth.uid() AND consent_type='automatic_application')
  ) THEN RAISE EXCEPTION 'Automatic-application consent is required'; END IF;

  INSERT INTO public.auto_apply_settings (
    candidate_id,minimum_match_score,daily_application_limit,
    preferred_platforms,preferred_job_titles,preferred_skills,
    preferred_locations,work_modes,employment_types,
    salary_min,salary_max,salary_currency,notice_period,preferred_companies,
    excluded_companies,excluded_job_titles,preferred_industries,excluded_industries,
    notification_preferences,timezone,candidate_auto_apply_enabled,
    candidate_auto_apply_paused,application_review_required,
    screening_answers_require_review,updated_at
  ) VALUES (
    auth.uid(),
    COALESCE((p_settings->>'minimum_match_score')::integer,85),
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
    now()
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
    updated_at=now()
  RETURNING * INTO v_result;
  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_save_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_save_settings(jsonb) TO authenticated;

COMMIT;
