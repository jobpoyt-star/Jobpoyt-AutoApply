BEGIN;

CREATE OR REPLACE FUNCTION public.auto_apply_lock_candidate_data(p_candidate_id uuid)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_candidate_id IS NULL THEN
    RAISE EXCEPTION 'Candidate identity is required';
  END IF;
  IF auth.role() <> 'service_role'
    AND auth.uid() IS DISTINCT FROM p_candidate_id
  THEN
    RAISE EXCEPTION 'Candidate ownership validation failed';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended('auto_apply_candidate_data:' || p_candidate_id::text, 0)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_lock_candidate_data(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_lock_candidate_data(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_try_lock_candidate_data(p_candidate_id uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_candidate_id IS NULL THEN
    RAISE EXCEPTION 'Candidate identity is required';
  END IF;
  IF auth.role() <> 'service_role'
    AND auth.uid() IS DISTINCT FROM p_candidate_id
  THEN
    RAISE EXCEPTION 'Candidate ownership validation failed';
  END IF;

  RETURN pg_try_advisory_xact_lock(
    hashtextextended('auto_apply_candidate_data:' || p_candidate_id::text, 0)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_try_lock_candidate_data(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_try_lock_candidate_data(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_has_data_processing_consent()
RETURNS boolean
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.auto_apply_consent_history consent
    WHERE consent.candidate_id = auth.uid()
      AND consent.consent_type = 'data_processing'
      AND consent.consented
      AND consent.created_at = (
        SELECT max(latest.created_at)
        FROM public.auto_apply_consent_history latest
        WHERE latest.candidate_id = auth.uid()
          AND latest.consent_type = 'data_processing'
      )
  );
$$;
REVOKE ALL ON FUNCTION public.auto_apply_has_data_processing_consent() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_has_data_processing_consent() TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_enforce_data_consent_on_write()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidate_id uuid;
BEGIN
  v_candidate_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.candidate_id ELSE NEW.candidate_id END;
  IF NOT public.auto_apply_try_lock_candidate_data(v_candidate_id) THEN
    RAISE EXCEPTION 'Candidate consent is changing; retry this Auto Apply write'
      USING ERRCODE = '40001';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_consent_history consent
    WHERE consent.candidate_id = v_candidate_id
      AND consent.consent_type = 'data_processing'
      AND consent.consented
      AND consent.created_at = (
        SELECT max(latest.created_at)
        FROM public.auto_apply_consent_history latest
        WHERE latest.candidate_id = v_candidate_id
          AND latest.consent_type = 'data_processing'
      )
  ) THEN
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_enforce_data_consent_on_write() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auto_apply_settings_consent_guard ON public.auto_apply_settings;
CREATE TRIGGER auto_apply_settings_consent_guard
  BEFORE INSERT OR UPDATE ON public.auto_apply_settings
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_data_consent_on_write();

DROP TRIGGER IF EXISTS auto_apply_resume_consent_guard ON public.auto_apply_resumes;
CREATE TRIGGER auto_apply_resume_consent_guard
  BEFORE INSERT ON public.auto_apply_resumes
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_data_consent_on_write();

DROP TRIGGER IF EXISTS auto_apply_screening_answer_consent_guard ON public.auto_apply_screening_answers;
CREATE TRIGGER auto_apply_screening_answer_consent_guard
  BEFORE INSERT OR UPDATE ON public.auto_apply_screening_answers
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_data_consent_on_write();

DROP TRIGGER IF EXISTS auto_apply_saved_job_consent_guard ON public.auto_apply_saved_jobs;
CREATE TRIGGER auto_apply_saved_job_consent_guard
  BEFORE INSERT OR UPDATE ON public.auto_apply_saved_jobs
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_data_consent_on_write();

CREATE OR REPLACE FUNCTION public.auto_apply_enforce_worker_queue_consent()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.candidate_id IS NULL OR NEW.status NOT IN ('PENDING','LEASED','PROCESSING','RETRY') THEN
    RETURN NEW;
  END IF;
  IF NOT public.auto_apply_try_lock_candidate_data(NEW.candidate_id) THEN
    RAISE EXCEPTION 'Candidate consent is changing; retry queue processing'
      USING ERRCODE = '40001';
  END IF;
  IF NOT public.auto_apply_worker_candidate_eligible(
    NEW.candidate_id, NEW.operation_type, NEW.platform_id
  ) THEN
    RAISE EXCEPTION 'Candidate is no longer eligible for queued Auto Apply work';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_enforce_worker_queue_consent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auto_apply_queue_consent_guard ON public.auto_apply_queue;
CREATE TRIGGER auto_apply_queue_consent_guard
  BEFORE INSERT OR UPDATE OF status ON public.auto_apply_queue
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_worker_queue_consent();

CREATE OR REPLACE FUNCTION public.auto_apply_enforce_application_consent()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.status NOT IN ('PROCESSING','SUBMITTED') THEN
    RETURN NEW;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_consent_history consent
    WHERE consent.candidate_id = NEW.candidate_id
      AND consent.consent_type = 'data_processing'
      AND consent.consented
      AND consent.created_at = (
        SELECT max(latest.created_at)
        FROM public.auto_apply_consent_history latest
        WHERE latest.candidate_id = NEW.candidate_id
          AND latest.consent_type = 'data_processing'
      )
  ) THEN
    RAISE EXCEPTION 'Candidate consent or eligibility no longer permits application processing';
  END IF;

  IF NEW.status = 'SUBMITTED' AND EXISTS (
    SELECT 1 FROM public.auto_apply_quota_reservations reservation
    WHERE reservation.application_id = NEW.id
      AND reservation.candidate_id = NEW.candidate_id
  ) AND NOT EXISTS (
    SELECT 1 FROM public.auto_apply_consent_history consent
    WHERE consent.candidate_id = NEW.candidate_id
      AND consent.consent_type = 'automatic_application'
      AND consent.consented
      AND consent.created_at = (
        SELECT max(latest.created_at)
        FROM public.auto_apply_consent_history latest
        WHERE latest.candidate_id = NEW.candidate_id
          AND latest.consent_type = 'automatic_application'
      )
  ) THEN
    RAISE EXCEPTION 'Automatic-application consent is required to record an automated submission';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_enforce_application_consent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auto_apply_application_consent_guard ON public.auto_apply_applications;
CREATE TRIGGER auto_apply_application_consent_guard
  BEFORE UPDATE OF status ON public.auto_apply_applications
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_application_consent();

CREATE OR REPLACE FUNCTION public.auto_apply_enforce_activity_log_consent()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.candidate_id IS NULL THEN RETURN NEW; END IF;
  IF NOT public.auto_apply_try_lock_candidate_data(NEW.candidate_id) THEN
    RAISE EXCEPTION 'Candidate consent is changing; retry activity recording'
      USING ERRCODE = '40001';
  END IF;
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required to record Auto Apply activity';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_enforce_activity_log_consent() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS auto_apply_activity_log_consent_guard ON public.auto_apply_activity_logs;
CREATE TRIGGER auto_apply_activity_log_consent_guard
  BEFORE INSERT ON public.auto_apply_activity_logs
  FOR EACH ROW EXECUTE FUNCTION public.auto_apply_enforce_activity_log_consent();

CREATE OR REPLACE FUNCTION public.auto_apply_record_manual_redirect(
  p_application_id uuid,
  p_target_url text,
  p_request_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_application public.auto_apply_applications%ROWTYPE;
  v_job public.auto_apply_external_jobs%ROWTYPE;
  v_domains jsonb;
  v_host text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Data-processing consent is required for manual application tracking';
  END IF;
  IF p_request_id IS NULL OR p_target_url IS NULL OR length(p_target_url) > 2048
    OR p_target_url !~* '^https://[a-z0-9.-]+/[^[:space:]?#]+([?][^[:space:]#]*)?$'
  THEN
    RAISE EXCEPTION 'A valid HTTPS job URL and request ID are required';
  END IF;

  SELECT * INTO v_application
  FROM public.auto_apply_applications application
  WHERE application.id = p_application_id
    AND application.candidate_id = auth.uid()
    AND application.status IN ('MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Manual application is not available'; END IF;

  SELECT * INTO v_job
  FROM public.auto_apply_external_jobs job
  WHERE job.id = v_application.external_job_id;
  IF NOT FOUND OR (
    p_target_url IS DISTINCT FROM v_job.canonical_url
    AND p_target_url IS DISTINCT FROM v_job.external_application_url
  ) THEN
    RAISE EXCEPTION 'Redirect must use the exact stored job or application URL';
  END IF;

  SELECT platform.allowed_redirect_domains INTO v_domains
  FROM public.auto_apply_platform_registry platform
  WHERE platform.platform_id = v_job.platform_id
    AND platform.platform_enabled
    AND platform.manual_redirect_supported
    AND platform.capability_statuses->>'manual_redirect'
      IN ('VERIFIED_SUPPORTED','MANUAL_REDIRECT_ONLY');
  IF NOT FOUND THEN RAISE EXCEPTION 'Manual redirects are disabled for this platform'; END IF;

  v_host := lower(substring(p_target_url FROM '^https://([^/:?#]+)'));
  IF v_host IS NULL OR NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(COALESCE(v_domains,'[]'::jsonb)) AS allowed(domain)
    WHERE allowed.domain <> ''
      AND lower(allowed.domain) !~ '[^a-z0-9.-]'
      AND (
        v_host = lower(allowed.domain)
        OR right(v_host, length(allowed.domain) + 1) = '.' || lower(allowed.domain)
      )
  ) THEN
    RAISE EXCEPTION 'Redirect host is not approved for this platform';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.auto_apply_activity_logs activity
    WHERE activity.candidate_id = auth.uid()
      AND activity.action = 'MANUAL_REDIRECT_OPENED'
      AND activity.details->>'request_id' = p_request_id::text
      AND (
        activity.entity_id IS DISTINCT FROM p_application_id::text
        OR activity.details->>'target_url' IS DISTINCT FROM p_target_url
      )
  ) THEN
    RAISE EXCEPTION 'Request ID was already used for a different manual redirect';
  END IF;

  INSERT INTO public.auto_apply_activity_logs
    (candidate_id,actor_type,actor_id,action,entity_type,entity_id,details)
  VALUES (
    auth.uid(),'candidate',auth.uid(),'MANUAL_REDIRECT_OPENED','application',
    p_application_id::text,
    jsonb_build_object(
      'request_id',p_request_id,
      'platform_id',v_job.platform_id,
      'target_url',p_target_url,
      'application_submitted',false
    )
  )
  ON CONFLICT DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_record_manual_redirect(uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_record_manual_redirect(uuid,text,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_record_self_reported_application_status(
  p_application_id uuid,
  p_reported_status text,
  p_request_id uuid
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
  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Data-processing consent is required for application status tracking';
  END IF;
  IF p_request_id IS NULL OR p_reported_status IS NULL
    OR p_reported_status NOT IN ('APPLIED','IN_PROGRESS','NOT_APPLIED')
  THEN
    RAISE EXCEPTION 'A valid self-reported status and request ID are required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_applications application
    WHERE application.id = p_application_id
      AND application.candidate_id = auth.uid()
      AND application.status IN ('MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED','VERIFICATION_REQUIRED')
  ) THEN
    RAISE EXCEPTION 'Self-reported status is only available for manual applications';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.auto_apply_activity_logs activity
    WHERE activity.candidate_id = auth.uid()
      AND activity.action = 'SELF_REPORTED_APPLICATION_STATUS'
      AND activity.details->>'request_id' = p_request_id::text
      AND (
        activity.entity_id IS DISTINCT FROM p_application_id::text
        OR activity.details->>'reported_status' IS DISTINCT FROM p_reported_status
      )
  ) THEN
    RAISE EXCEPTION 'Request ID was already used for a different status update';
  END IF;

  INSERT INTO public.auto_apply_activity_logs
    (candidate_id,actor_type,actor_id,action,entity_type,entity_id,details)
  VALUES (
    auth.uid(),'candidate',auth.uid(),'SELF_REPORTED_APPLICATION_STATUS','application',
    p_application_id::text,
    jsonb_build_object(
      'request_id',p_request_id,
      'reported_status',p_reported_status,
      'externally_verified',false
    )
  )
  ON CONFLICT DO NOTHING;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_record_self_reported_application_status(uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_record_self_reported_application_status(uuid,text,uuid) TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.auto_apply_screening_answers FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.auto_apply_saved_jobs FROM authenticated;

DROP POLICY IF EXISTS auto_apply_screening_answers_owner ON public.auto_apply_screening_answers;
CREATE POLICY auto_apply_screening_answers_owner ON public.auto_apply_screening_answers
  FOR SELECT TO authenticated
  USING (
    candidate_id = auth.uid()
    AND public.auto_apply_has_dashboard_access()
    AND public.auto_apply_has_data_processing_consent()
  );

DROP POLICY IF EXISTS auto_apply_saved_jobs_owner ON public.auto_apply_saved_jobs;
CREATE POLICY auto_apply_saved_jobs_owner ON public.auto_apply_saved_jobs
  FOR SELECT TO authenticated
  USING (
    candidate_id = auth.uid()
    AND public.auto_apply_has_dashboard_access()
    AND public.auto_apply_has_data_processing_consent()
  );

CREATE OR REPLACE FUNCTION public.auto_apply_record_consent(
  p_consent_type text,
  p_consented boolean,
  p_text_version text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
  v_created_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_consent_type NOT IN ('data_processing','automatic_application','profile_import')
    OR p_consented IS NULL
    OR length(COALESCE(p_text_version,'')) NOT BETWEEN 1 AND 50
  THEN
    RAISE EXCEPTION 'Invalid consent record';
  END IF;

  PERFORM public.auto_apply_lock_candidate_data(auth.uid());

  SELECT greatest(
    clock_timestamp(),
    COALESCE(max(consent.created_at) + interval '1 microsecond','-infinity'::timestamptz)
  )
  INTO v_created_at
  FROM public.auto_apply_consent_history consent
  WHERE consent.candidate_id = auth.uid()
    AND consent.consent_type = p_consent_type;

  IF p_consented AND NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required to grant consent';
  END IF;
  IF p_consented
    AND p_consent_type IN ('automatic_application','profile_import')
    AND NOT public.auto_apply_has_data_processing_consent()
  THEN
    RAISE EXCEPTION 'Data-processing consent is required first';
  END IF;

  INSERT INTO public.auto_apply_consent_history
    (candidate_id,consent_type,consented,text_version,created_at)
  VALUES (auth.uid(),p_consent_type,p_consented,p_text_version,v_created_at)
  RETURNING id INTO v_id;

  IF NOT p_consented AND p_consent_type = 'automatic_application' THEN
    UPDATE public.auto_apply_settings
    SET automation_enabled = false, updated_at = now()
    WHERE candidate_id = auth.uid();

    DELETE FROM public.auto_apply_queue
    WHERE candidate_id = auth.uid()
      AND operation_type IN ('DISCOVER','MATCH','SUBMIT')
      AND status IN ('PENDING','LEASED','PROCESSING','RETRY');

    WITH candidates AS (
      SELECT application.id,application.status AS previous_status
      FROM public.auto_apply_applications application
      WHERE application.candidate_id = auth.uid()
        AND application.status IN ('QUEUED','PROCESSING')
      FOR UPDATE
    ), changed AS (
      UPDATE public.auto_apply_applications application
      SET status = 'CANCELLED',updated_at = now()
      FROM candidates
      WHERE application.id = candidates.id
      RETURNING application.id
    )
    INSERT INTO public.auto_apply_application_status_history
      (application_id,previous_status,new_status,actor_type,actor_id,reason,metadata)
    SELECT candidates.id,candidates.previous_status,'CANCELLED','system',auth.uid(),
      'Automatic-application consent was withdrawn',
      '{"source":"consent_withdrawal"}'::jsonb
    FROM candidates
    JOIN changed ON changed.id = candidates.id;
  END IF;

  IF NOT p_consented AND p_consent_type = 'data_processing' THEN
    DELETE FROM public.auto_apply_queue WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_pending_actions WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_screening_answers WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_saved_jobs WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_job_matches WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_applications WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_daily_usage WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_notifications WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_activity_logs WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_platform_connections WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_candidate_profiles WHERE candidate_id = auth.uid();
    DELETE FROM public.auto_apply_settings WHERE candidate_id = auth.uid();
    UPDATE public.auto_apply_resumes
    SET status = 'DELETED',updated_at = now()
    WHERE candidate_id = auth.uid() AND status <> 'DELETED';
  END IF;

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_record_consent(text,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_record_consent(text,boolean,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_worker_candidate_eligible(
  p_candidate_id uuid,
  p_operation_type text,
  p_platform_id text
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_global_enabled boolean;
  v_automation_enabled boolean;
  v_live_discovery boolean;
  v_live_submission boolean;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_candidate_id IS NULL THEN RETURN false; END IF;

  PERFORM public.auto_apply_lock_candidate_data(p_candidate_id);

  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'global_module';
  IF NOT COALESCE(v_global_enabled,false) THEN RETURN false; END IF;

  SELECT enabled INTO v_automation_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'candidate_automation';
  SELECT enabled INTO v_live_discovery
  FROM public.auto_apply_feature_flags WHERE key = 'live_discovery';
  SELECT enabled INTO v_live_submission
  FROM public.auto_apply_feature_flags WHERE key = 'live_submission';

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id = p_candidate_id
      AND profile.role = 'job_seeker'
      AND lower(COALESCE(profile.career_stage,'')) = 'experienced'
  ) THEN RETURN false; END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.subscriptions subscription
    WHERE subscription.user_id = p_candidate_id
      AND subscription.status = 'active'
      AND subscription.end_date > now()
      AND lower(COALESCE(subscription.plan,'')) IN
        ('premium','pro','enterprise','premium_monthly','premium_3_month')
      AND (
        (
          subscription.audience = 'candidate'
          AND (
            lower(COALESCE(subscription.plan,'')) IN ('premium','pro','enterprise')
            OR EXISTS (
              SELECT 1 FROM public.subscription_plan_prices plan_price
              WHERE plan_price.plan_id = subscription.plan
                AND plan_price.audience = 'candidate'
            )
          )
        )
        OR (
          subscription.audience IS NULL
          AND lower(COALESCE(subscription.plan,'')) IN ('premium','pro','enterprise')
          AND NOT EXISTS (
            SELECT 1 FROM public.subscriptions other_subscription
            WHERE other_subscription.user_id = p_candidate_id
              AND other_subscription.audience IS NOT NULL
          )
        )
      )
  ) THEN RETURN false; END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = p_candidate_id
  ) THEN
    RETURN p_operation_type IN ('EXPIRE','SUSPEND');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_consent_history consent
    WHERE consent.candidate_id = p_candidate_id
      AND consent.consent_type = 'data_processing'
      AND consent.consented
      AND consent.created_at = (
        SELECT max(latest.created_at)
        FROM public.auto_apply_consent_history latest
        WHERE latest.candidate_id = p_candidate_id
          AND latest.consent_type = 'data_processing'
      )
  ) THEN
    RETURN p_operation_type IN ('EXPIRE','SUSPEND');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = p_candidate_id
      AND settings.onboarding_completed
      AND settings.automation_enabled
  ) THEN
    RETURN p_operation_type IN ('VERIFY','NOTIFY','EXPIRE','SUSPEND');
  END IF;

  IF p_operation_type IN ('DISCOVER','MATCH','SUBMIT')
    AND NOT COALESCE(v_automation_enabled,false)
  THEN RETURN false; END IF;

  IF p_operation_type = 'SUBMIT' AND NOT EXISTS (
    SELECT 1 FROM public.auto_apply_consent_history consent
    WHERE consent.candidate_id = p_candidate_id
      AND consent.consent_type = 'automatic_application'
      AND consent.consented
      AND consent.created_at = (
        SELECT max(latest.created_at)
        FROM public.auto_apply_consent_history latest
        WHERE latest.candidate_id = p_candidate_id
          AND latest.consent_type = 'automatic_application'
      )
  ) THEN RETURN false; END IF;

  IF p_operation_type = 'DISCOVER' AND NOT COALESCE(v_live_discovery,false) THEN RETURN false; END IF;
  IF p_operation_type = 'SUBMIT' AND NOT COALESCE(v_live_submission,false) THEN RETURN false; END IF;

  IF p_operation_type IN ('DISCOVER','SUBMIT') THEN
    IF p_platform_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.auto_apply_platform_registry platform
      WHERE platform.platform_id = p_platform_id
        AND platform.platform_enabled
        AND platform.integration_status = 'AVAILABLE'
        AND EXISTS (
          SELECT 1 FROM public.auto_apply_settings settings
          WHERE settings.candidate_id = p_candidate_id
            AND settings.preferred_platforms @> to_jsonb(p_platform_id)
        )
        AND CASE p_operation_type
          WHEN 'DISCOVER' THEN platform.discovery_supported
          WHEN 'SUBMIT' THEN platform.automatic_submission_supported
          ELSE false
        END
        AND (
          NOT platform.account_authorization_supported
          OR EXISTS (
            SELECT 1 FROM public.auto_apply_platform_connections connection
            WHERE connection.candidate_id = p_candidate_id
              AND connection.platform_id = platform.platform_id
              AND connection.status = 'CONNECTED'
              AND connection.enabled
              AND connection.authorized_at IS NOT NULL
              AND (connection.expires_at IS NULL OR connection.expires_at > now())
          )
        )
    ) THEN RETURN false; END IF;
  END IF;

  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_worker_candidate_eligible(uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_worker_candidate_eligible(uuid,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_claim_queue(
  p_worker_id text,
  p_limit integer DEFAULT 10
)
RETURNS SETOF public.auto_apply_queue
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_worker_enabled boolean;
  v_global_enabled boolean;
  v_candidate_id uuid;
  v_candidate_ids uuid[] := ARRAY[]::uuid[];
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit,10),100));
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  SELECT enabled INTO v_worker_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'background_worker';
  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'global_module';
  IF NOT COALESCE(v_worker_enabled,false) OR NOT COALESCE(v_global_enabled,false) THEN
    RETURN;
  END IF;

  FOR v_candidate_id IN
    SELECT DISTINCT candidate_id
    FROM (
      SELECT queue.candidate_id
      FROM public.auto_apply_queue queue
      WHERE queue.candidate_id IS NOT NULL
        AND queue.status IN ('PENDING','RETRY')
        AND queue.scheduled_at <= now()
        AND (queue.retry_at IS NULL OR queue.retry_at <= now())
        AND queue.attempt_count < queue.max_attempts
      ORDER BY queue.priority ASC,queue.scheduled_at ASC
      LIMIT v_limit
    ) candidates
    ORDER BY candidate_id
  LOOP
    PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
    v_candidate_ids := array_append(v_candidate_ids,v_candidate_id);
  END LOOP;

  RETURN QUERY
  WITH available AS (
    SELECT queue.id
    FROM public.auto_apply_queue queue
    WHERE queue.status IN ('PENDING','RETRY')
      AND queue.scheduled_at <= now()
      AND (queue.retry_at IS NULL OR queue.retry_at <= now())
      AND queue.attempt_count < queue.max_attempts
      AND (
        queue.candidate_id IS NULL
        OR (
          queue.candidate_id = ANY(v_candidate_ids)
          AND public.auto_apply_worker_candidate_eligible(
            queue.candidate_id,queue.operation_type,queue.platform_id
          )
        )
      )
    ORDER BY queue.priority ASC,queue.scheduled_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT v_limit
  )
  UPDATE public.auto_apply_queue queue
  SET status = 'LEASED',
      worker_id = left(COALESCE(p_worker_id,'unknown'),200),
      lease_expires_at = now() + interval '5 minutes',
      attempt_count = queue.attempt_count + 1,
      updated_at = now()
  FROM available
  WHERE queue.id = available.id
  RETURNING queue.*;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_claim_queue(text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_claim_queue(text,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_recover_stale_queue()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recovered integer;
  v_candidate_id uuid;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;

  FOR v_candidate_id IN
    SELECT DISTINCT queue.candidate_id
    FROM public.auto_apply_queue queue
    WHERE queue.candidate_id IS NOT NULL
      AND queue.status IN ('LEASED','PROCESSING')
      AND queue.lease_expires_at IS NOT NULL
      AND queue.lease_expires_at < now()
    ORDER BY queue.candidate_id
  LOOP
    PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
  END LOOP;

  UPDATE public.auto_apply_queue
  SET status = CASE
        WHEN operation_type = 'SUBMIT' OR attempt_count >= max_attempts THEN 'DEAD_LETTER'
        ELSE 'RETRY'
      END,
      retry_at = CASE
        WHEN operation_type = 'SUBMIT' OR attempt_count >= max_attempts THEN NULL
        ELSE now() + interval '1 minute' * power(2, least(attempt_count,10))
      END,
      error_category = CASE WHEN operation_type = 'SUBMIT' THEN 'SUBMISSION_UNCERTAIN' ELSE error_category END,
      sanitized_error = CASE
        WHEN operation_type = 'SUBMIT' THEN 'Submission result is uncertain; manual verification required'
        ELSE sanitized_error
      END,
      worker_id = NULL,
      lease_expires_at = NULL,
      updated_at = now()
  WHERE status IN ('LEASED','PROCESSING')
    AND lease_expires_at IS NOT NULL
    AND lease_expires_at < now();
  GET DIAGNOSTICS v_recovered = ROW_COUNT;

  PERFORM public.auto_apply_settle_daily_quota(queue.application_id,'UNCERTAIN')
  FROM public.auto_apply_queue queue
  WHERE queue.operation_type = 'SUBMIT'
    AND queue.status = 'DEAD_LETTER'
    AND queue.error_category = 'SUBMISSION_UNCERTAIN'
    AND queue.application_id IS NOT NULL;

  WITH candidates AS (
    SELECT application.id,application.status AS previous_status
    FROM public.auto_apply_applications application
    WHERE application.id IN (
      SELECT queue.application_id
      FROM public.auto_apply_queue queue
      WHERE queue.operation_type = 'SUBMIT'
        AND queue.status = 'DEAD_LETTER'
        AND queue.error_category = 'SUBMISSION_UNCERTAIN'
    )
      AND application.status IN ('QUEUED','PROCESSING')
    FOR UPDATE
  ), changed AS (
    UPDATE public.auto_apply_applications application
    SET status = 'VERIFICATION_REQUIRED',updated_at = now()
    FROM candidates
    WHERE application.id = candidates.id
    RETURNING application.id
  )
  INSERT INTO public.auto_apply_application_status_history
    (application_id,previous_status,new_status,actor_type,reason,metadata)
  SELECT candidates.id,candidates.previous_status,'VERIFICATION_REQUIRED','system',
    'Stale submission lease requires manual verification',
    '{"source":"stale_submission_lease"}'::jsonb
  FROM candidates
  JOIN changed ON changed.id = candidates.id;

  RETURN v_recovered;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_recover_stale_queue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_recover_stale_queue() TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_save_screening_answer(
  p_question_id uuid,
  p_answer_text text,
  p_sensitive_confirmed boolean DEFAULT false,
  p_reusable boolean DEFAULT false,
  p_answer_id uuid DEFAULT NULL
)
RETURNS public.auto_apply_screening_answers
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_answer public.auto_apply_screening_answers%ROWTYPE;
  v_sensitive boolean;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;

  PERFORM public.auto_apply_lock_candidate_data(auth.uid());

  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required to save screening answers';
  END IF;
  IF p_question_id IS NULL OR length(trim(COALESCE(p_answer_text,''))) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'A screening question and answer are required';
  END IF;

  SELECT question.sensitive INTO v_sensitive
  FROM public.auto_apply_screening_questions question
  WHERE question.id = p_question_id
    AND EXISTS (
      SELECT 1 FROM public.auto_apply_applications application
      WHERE application.external_job_id = question.external_job_id
        AND application.candidate_id = auth.uid()
        AND application.status IN ('SCREENING_PENDING','MISSING_DETAILS')
    );
  IF NOT FOUND THEN RAISE EXCEPTION 'Screening question is not available to this candidate'; END IF;
  IF v_sensitive AND NOT COALESCE(p_sensitive_confirmed,false) THEN
    RAISE EXCEPTION 'Candidate confirmation is required for this sensitive answer';
  END IF;

  IF p_answer_id IS NULL THEN
    INSERT INTO public.auto_apply_screening_answers (
      candidate_id,question_id,answer_text,sensitive_confirmed,reusable,
      provenance,candidate_confirmed_at,updated_at
    ) VALUES (
      auth.uid(),p_question_id,trim(p_answer_text),COALESCE(p_sensitive_confirmed,false),
      COALESCE(p_reusable,false),'candidate',now(),now()
    )
    RETURNING * INTO v_answer;
  ELSE
    UPDATE public.auto_apply_screening_answers
    SET answer_text = trim(p_answer_text),
        sensitive_confirmed = COALESCE(p_sensitive_confirmed,false),
        reusable = COALESCE(p_reusable,false),
        provenance = 'candidate',
        candidate_confirmed_at = now(),
        updated_at = now()
    WHERE id = p_answer_id
      AND candidate_id = auth.uid()
      AND question_id = p_question_id
    RETURNING * INTO v_answer;
    IF NOT FOUND THEN RAISE EXCEPTION 'Screening answer is not owned by this candidate'; END IF;
  END IF;

  RETURN v_answer;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_save_screening_answer(uuid,text,boolean,boolean,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_save_screening_answer(uuid,text,boolean,boolean,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_set_saved_job(
  p_external_job_id uuid,
  p_saved boolean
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
  IF p_saved IS NULL OR p_external_job_id IS NULL THEN
    RAISE EXCEPTION 'A job and saved state are required';
  END IF;

  PERFORM public.auto_apply_lock_candidate_data(auth.uid());
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Active data-processing consent is required to save jobs';
  END IF;

  IF p_saved THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.auto_apply_external_jobs job
      WHERE job.id = p_external_job_id AND job.active
    ) THEN
      RAISE EXCEPTION 'The external job is not available';
    END IF;
    INSERT INTO public.auto_apply_saved_jobs(candidate_id,external_job_id)
    VALUES (auth.uid(),p_external_job_id)
    ON CONFLICT (candidate_id,external_job_id) DO NOTHING;
  ELSE
    DELETE FROM public.auto_apply_saved_jobs
    WHERE candidate_id = auth.uid() AND external_job_id = p_external_job_id;
  END IF;
  RETURN p_saved;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_set_saved_job(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_set_saved_job(uuid,boolean) TO authenticated;

ALTER TABLE public.auto_apply_platform_registry
  ALTER COLUMN platform_enabled SET DEFAULT false;

UPDATE public.auto_apply_platform_registry
SET platform_enabled = false,
    discovery_supported = false,
    account_authorization_supported = false,
    screening_retrieval_supported = false,
    automatic_submission_supported = false,
    submission_verification_supported = false,
    status_tracking_supported = false,
    manual_redirect_supported = false,
    integration_status = 'UNVERIFIED',
    capability_statuses = jsonb_build_object(
      'candidate_authentication','UNVERIFIED',
      'oauth_authorization','UNVERIFIED',
      'account_connection','UNVERIFIED',
      'job_discovery','UNVERIFIED',
      'job_search','UNVERIFIED',
      'job_details','UNVERIFIED',
      'screening_questions','UNVERIFIED',
      'candidate_application_submission','UNVERIFIED',
      'resume_submission','UNVERIFIED',
      'application_confirmation','UNVERIFIED',
      'application_status_tracking','UNVERIFIED',
      'webhooks','UNVERIFIED',
      'manual_redirect','UNVERIFIED'
    ),
    verification_sources = '[]'::jsonb,
    allowed_redirect_domains = '[]'::jsonb,
    last_verified_at = NULL,
    health_status = 'UNKNOWN',
    health_checked_at = NULL,
    updated_at = now();

COMMIT;
