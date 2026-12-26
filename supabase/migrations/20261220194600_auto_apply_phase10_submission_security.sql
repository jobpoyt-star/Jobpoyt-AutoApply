BEGIN;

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
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;

  SELECT * INTO v_action
  FROM public.auto_apply_pending_actions
  WHERE id=p_action_id AND candidate_id=auth.uid()
    AND status IN ('OPEN','IN_PROGRESS')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending action is not available or was already resolved'; END IF;

  UPDATE public.auto_apply_pending_actions
  SET status=p_resolution,
      reason=left(coalesce(nullif(trim(p_reason),''),reason),2000),
      resolved_at=now(),
      updated_at=now()
  WHERE id=v_action.id
  RETURNING * INTO v_action;

  IF v_action.application_id IS NOT NULL THEN
    IF p_resolution='CANCELLED' THEN
      UPDATE public.auto_apply_applications
      SET status='CANCELLED',updated_at=now()
      WHERE id=v_action.application_id
        AND candidate_id=auth.uid()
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

CREATE OR REPLACE FUNCTION public.auto_apply_get_screening_state(p_application_id uuid)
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
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_applications
    WHERE id=p_application_id AND candidate_id=auth.uid()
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
          WHERE answer.question_id=question.id AND answer.candidate_id=auth.uid()
          ORDER BY answer.updated_at DESC LIMIT 1
        )
      ) ORDER BY question.created_at),'[]'::jsonb)
      FROM public.auto_apply_screening_questions question
      JOIN public.auto_apply_applications application
        ON application.external_job_id=question.external_job_id
      WHERE application.id=p_application_id AND application.candidate_id=auth.uid()
    )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_get_screening_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_get_screening_state(uuid) TO authenticated;

DROP FUNCTION IF EXISTS public.auto_apply_finalize_submission_task(uuid,uuid,text,jsonb,text);

CREATE OR REPLACE FUNCTION public.auto_apply_finalize_submission_task(
  p_queue_id uuid,
  p_application_id uuid,
  p_worker_id text,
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
  IF auth.role()<>'service_role' THEN RAISE EXCEPTION 'Service role is required'; END IF;
  IF nullif(trim(coalesce(p_worker_id,'')),'') IS NULL THEN
    RAISE EXCEPTION 'Worker ID is required';
  END IF;
  IF p_outcome NOT IN ('SUBMITTED','FAILED','AMBIGUOUS') THEN
    RAISE EXCEPTION 'Invalid submission outcome';
  END IF;

  SELECT * INTO v_queue
  FROM public.auto_apply_queue
  WHERE id=p_queue_id
    AND application_id=p_application_id
    AND operation_type='SUBMIT'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Submission task not found'; END IF;
  IF v_queue.status='SUCCEEDED' THEN
    RETURN jsonb_build_object('finalized',true,'idempotent',true);
  END IF;
  IF v_queue.status NOT IN ('LEASED','PROCESSING')
    OR v_queue.worker_id IS DISTINCT FROM left(trim(p_worker_id),200)
    OR v_queue.lease_expires_at IS NULL
    OR v_queue.lease_expires_at<=now()
  THEN RAISE EXCEPTION 'Submission task lease is invalid or owned by another worker'; END IF;

  SELECT * INTO v_application
  FROM public.auto_apply_applications
  WHERE id=p_application_id
    AND canonical_job_fingerprint IS NOT NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;
  IF v_queue.candidate_id IS DISTINCT FROM v_application.candidate_id
    OR v_queue.platform_id IS DISTINCT FROM v_application.platform_id
  THEN RAISE EXCEPTION 'Queue and application identity do not match'; END IF;

  IF p_outcome='SUBMITTED' THEN
    IF p_receipt IS NULL
      OR NULLIF(p_receipt->>'receipt_id','') IS NULL
      OR NULLIF(p_receipt->>'adapter','') IS NULL
      OR p_receipt->>'confirmation_status'<> 'confirmed'
    THEN RAISE EXCEPTION 'A verified submission receipt is required'; END IF;
    IF p_receipt->>'adapter'='isolated_mock'
      AND (
        v_application.platform_id IS DISTINCT FROM 'fixture'
        OR NOT v_application.canonical_job_fingerprint LIKE 'fixture:%'
      )
    THEN RAISE EXCEPTION 'Synthetic mock receipts cannot be applied to production applications'; END IF;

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
REVOKE ALL ON FUNCTION public.auto_apply_finalize_submission_task(uuid,uuid,text,text,jsonb,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_finalize_submission_task(uuid,uuid,text,text,jsonb,text) TO service_role;

COMMIT;
