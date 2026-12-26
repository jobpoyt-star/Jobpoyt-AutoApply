BEGIN;

ALTER TABLE public.auto_apply_platform_registry
  DROP CONSTRAINT IF EXISTS auto_apply_platform_registry_integration_status_check;
ALTER TABLE public.auto_apply_platform_registry
  ADD CONSTRAINT auto_apply_platform_registry_integration_status_check
    CHECK (integration_status IN (
      'UNVERIFIED','VERIFICATION_REQUIRED','AVAILABLE','TEMPORARILY_DISABLED',
      'PARTNER_APPROVAL_REQUIRED','COMMERCIAL_AGREEMENT_REQUIRED','MANUAL_APPLY_ONLY','DISABLED'
    ));

ALTER TABLE public.auto_apply_platform_registry
  ADD COLUMN IF NOT EXISTS capability_statuses jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(capability_statuses) = 'object'),
  ADD COLUMN IF NOT EXISTS verification_sources jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(verification_sources) = 'array'),
  ADD COLUMN IF NOT EXISTS allowed_redirect_domains jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(allowed_redirect_domains) = 'array'),
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS health_status text NOT NULL DEFAULT 'UNKNOWN'
    CHECK (health_status IN ('UNKNOWN','HEALTHY','DEGRADED','UNAVAILABLE','AUTH_REQUIRED')),
  ADD COLUMN IF NOT EXISTS health_checked_at timestamptz;

ALTER TABLE public.auto_apply_platform_connections
  DROP CONSTRAINT IF EXISTS auto_apply_platform_connections_status_check;
ALTER TABLE public.auto_apply_platform_connections
  ADD CONSTRAINT auto_apply_platform_connections_status_check
    CHECK (status IN (
      'NOT_CONNECTED','AUTHORIZATION_PENDING','CONNECTED','TOKEN_EXPIRED',
      'REAUTHORIZATION_REQUIRED','REVOKED','DISCONNECTED','ERROR',
      'INTEGRATION_UNAVAILABLE','AUTHORIZATION_EXPIRED','MANUAL_APPLY_ONLY',
      'TEMPORARILY_DISABLED'
    )),
  ADD COLUMN IF NOT EXISTS last_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS health_status text NOT NULL DEFAULT 'UNKNOWN'
    CHECK (health_status IN ('UNKNOWN','HEALTHY','DEGRADED','UNAVAILABLE','AUTH_REQUIRED')),
  ADD COLUMN IF NOT EXISTS last_error_code text;

CREATE UNIQUE INDEX IF NOT EXISTS auto_apply_activity_manual_action_idempotency_idx
  ON public.auto_apply_activity_logs(candidate_id,action,(details->>'request_id'))
  WHERE action IN ('MANUAL_REDIRECT_OPENED','SELF_REPORTED_APPLICATION_STATUS');

CREATE OR REPLACE FUNCTION public.auto_apply_get_platform_connections()
RETURNS TABLE(
  platform_id text,
  status text,
  authorized_at timestamptz,
  expires_at timestamptz,
  last_sync_at timestamptz,
  last_verified_at timestamptz,
  health_status text,
  enabled boolean,
  last_error_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Data-processing consent is required to view platform connection metadata';
  END IF;

  RETURN QUERY
  SELECT connection.platform_id,connection.status,connection.authorized_at,
    connection.expires_at,connection.last_sync_at,connection.last_verified_at,
    connection.health_status,connection.enabled,connection.last_error_code
  FROM public.auto_apply_platform_connections connection
  WHERE connection.candidate_id = auth.uid()
  ORDER BY connection.platform_id;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_get_platform_connections() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_get_platform_connections() TO authenticated;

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

COMMIT;
