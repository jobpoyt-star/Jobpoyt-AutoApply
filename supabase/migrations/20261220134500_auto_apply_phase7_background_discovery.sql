BEGIN;

ALTER TABLE public.auto_apply_settings
  ADD COLUMN IF NOT EXISTS background_discovery_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS background_discovery_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS background_discovery_interval_minutes integer NOT NULL DEFAULT 60
    CHECK (background_discovery_interval_minutes BETWEEN 60 AND 1440),
  ADD COLUMN IF NOT EXISTS background_discovery_providers jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(background_discovery_providers) = 'array'),
  ADD COLUMN IF NOT EXISTS background_discovery_provider_cursor integer NOT NULL DEFAULT 0
    CHECK (background_discovery_provider_cursor >= 0),
  ADD COLUMN IF NOT EXISTS background_discovery_page_tokens jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(background_discovery_page_tokens) = 'object'),
  ADD COLUMN IF NOT EXISTS background_discovery_next_run_at timestamptz,
  ADD COLUMN IF NOT EXISTS background_discovery_last_run_at timestamptz,
  ADD COLUMN IF NOT EXISTS background_discovery_last_success_at timestamptz,
  ADD COLUMN IF NOT EXISTS background_discovery_status text NOT NULL DEFAULT 'DISABLED'
    CHECK (background_discovery_status IN (
      'DISABLED','PAUSED','UNAVAILABLE','SCHEDULED','PROCESSING','RETRY_SCHEDULED','FAILED'
    )),
  ADD COLUMN IF NOT EXISTS background_discovery_jobs_discovered bigint NOT NULL DEFAULT 0
    CHECK (background_discovery_jobs_discovered >= 0),
  ADD COLUMN IF NOT EXISTS background_discovery_matches_found bigint NOT NULL DEFAULT 0
    CHECK (background_discovery_matches_found >= 0),
  ADD COLUMN IF NOT EXISTS background_discovery_failed_count bigint NOT NULL DEFAULT 0
    CHECK (background_discovery_failed_count >= 0);

CREATE TABLE IF NOT EXISTS public.auto_apply_scheduler_config (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  cron_registered boolean NOT NULL DEFAULT false,
  polling_interval_minutes integer NOT NULL DEFAULT 5
    CHECK (polling_interval_minutes BETWEEN 1 AND 60),
  batch_size integer NOT NULL DEFAULT 10 CHECK (batch_size BETWEEN 1 AND 10),
  max_retry_attempts integer NOT NULL DEFAULT 3 CHECK (max_retry_attempts BETWEEN 1 AND 3),
  lease_seconds integer NOT NULL DEFAULT 180 CHECK (lease_seconds BETWEEN 30 AND 600),
  jitter_max_seconds integer NOT NULL DEFAULT 300 CHECK (jitter_max_seconds BETWEEN 0 AND 1800),
  provider_daily_request_budget integer NOT NULL DEFAULT 100
    CHECK (provider_daily_request_budget BETWEEN 1 AND 10000),
  retention_days integer NOT NULL DEFAULT 30 CHECK (retention_days BETWEEN 1 AND 365),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.auto_apply_scheduler_config (id, enabled)
VALUES (1, false)
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.auto_apply_feature_flags (key, enabled, config)
VALUES
  ('background_discovery_scheduler', false, '{"approval_required":true,"polling_interval_minutes":5}'::jsonb),
  ('background_discovery_worker', false, '{"approval_required":true,"batch_size":10,"max_retry_attempts":3}'::jsonb)
ON CONFLICT (key) DO UPDATE
SET enabled = false,
    config = EXCLUDED.config,
    updated_at = now();

CREATE TABLE IF NOT EXISTS public.auto_apply_discovery_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id text NOT NULL REFERENCES public.auto_apply_platform_registry(platform_id),
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN (
    'PENDING','PROCESSING','RETRY_SCHEDULED','COMPLETED','FAILED','DEAD_LETTER','CANCELLED'
  )),
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  retry_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 3 CHECK (max_attempts BETWEEN 1 AND 3),
  worker_id text,
  lease_expires_at timestamptz,
  page_token text,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code IN (
    'RATE_LIMITED','AUTHENTICATION','AUTHORIZATION','TEMPORARY_FAILURE',
    'INVALID_RESPONSE','REQUEST_FAILED','PROVIDER_DISABLED','CONFIGURATION_MISSING',
    'ELIGIBILITY_CHANGED','LEASE_EXPIRED','UNKNOWN'
  )),
  sanitized_error text CHECK (sanitized_error IS NULL OR length(sanitized_error) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

CREATE UNIQUE INDEX IF NOT EXISTS auto_apply_discovery_queue_one_active_candidate_idx
  ON public.auto_apply_discovery_queue(candidate_id)
  WHERE status IN ('PENDING','PROCESSING','RETRY_SCHEDULED');
CREATE INDEX IF NOT EXISTS auto_apply_discovery_queue_ready_idx
  ON public.auto_apply_discovery_queue(status, scheduled_at, retry_at)
  WHERE status IN ('PENDING','RETRY_SCHEDULED');
CREATE INDEX IF NOT EXISTS auto_apply_discovery_queue_lease_idx
  ON public.auto_apply_discovery_queue(lease_expires_at)
  WHERE status = 'PROCESSING';
CREATE INDEX IF NOT EXISTS auto_apply_settings_background_next_run_idx
  ON public.auto_apply_settings(background_discovery_next_run_at, background_discovery_last_run_at)
  WHERE background_discovery_enabled AND NOT background_discovery_paused;

CREATE TABLE IF NOT EXISTS public.auto_apply_discovery_daily_budget (
  provider_id text PRIMARY KEY REFERENCES public.auto_apply_platform_registry(platform_id),
  budget_date date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  request_count integer NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_discovery_candidate_state (
  candidate_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  paused_for_consent boolean NOT NULL DEFAULT false,
  pause_reason text CHECK (pause_reason IS NULL OR pause_reason IN ('DATA_CONSENT_WITHDRAWN')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.auto_apply_notifications
  ADD COLUMN IF NOT EXISTS dedupe_key text;
CREATE UNIQUE INDEX IF NOT EXISTS auto_apply_notifications_dedupe_key_idx
  ON public.auto_apply_notifications(candidate_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS auto_apply_discovery_activity_retention_idx
  ON public.auto_apply_activity_logs(created_at, action)
  WHERE entity_type IN ('auto_apply_discovery_task','auto_apply_discovery_provider');

ALTER TABLE public.auto_apply_scheduler_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_discovery_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_discovery_daily_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_discovery_candidate_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_apply_scheduler_config FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.auto_apply_discovery_queue FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.auto_apply_discovery_daily_budget FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.auto_apply_discovery_candidate_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auto_apply_scheduler_config TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auto_apply_discovery_queue TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auto_apply_discovery_daily_budget TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auto_apply_discovery_candidate_state TO service_role;
GRANT SELECT, UPDATE ON public.auto_apply_settings TO service_role;
GRANT SELECT ON public.auto_apply_feature_flags,
  public.auto_apply_platform_registry TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auto_apply_worker_runs TO service_role;
GRANT INSERT ON public.auto_apply_activity_logs TO service_role;
GRANT INSERT ON public.auto_apply_notifications TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_background_candidate_authorized(
  p_candidate_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_candidate_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.profiles profile
      JOIN auth.users auth_user ON auth_user.id = profile.id
      JOIN public.auto_apply_settings settings ON settings.candidate_id = profile.id
      WHERE profile.id = p_candidate_id
        AND profile.role = 'job_seeker'
        AND lower(COALESCE(profile.career_stage,'')) = 'experienced'
        AND (auth_user.banned_until IS NULL OR auth_user.banned_until <= now())
        AND settings.onboarding_completed
        AND EXISTS (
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
        )
        AND EXISTS (
          SELECT 1
          FROM public.auto_apply_consent_history consent
          WHERE consent.candidate_id = p_candidate_id
            AND consent.consent_type = 'data_processing'
            AND consent.consented
            AND consent.created_at = (
              SELECT max(latest.created_at)
              FROM public.auto_apply_consent_history latest
              WHERE latest.candidate_id = p_candidate_id
                AND latest.consent_type = 'data_processing'
            )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_background_discovery_eligible(
  p_candidate_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT public.auto_apply_background_candidate_authorized(p_candidate_id)
    AND EXISTS (
      SELECT 1
      FROM public.auto_apply_feature_flags global_flag
      JOIN public.auto_apply_feature_flags scheduler_flag
        ON scheduler_flag.key = 'background_discovery_scheduler'
      JOIN public.auto_apply_feature_flags worker_flag
        ON worker_flag.key = 'background_discovery_worker'
      JOIN public.auto_apply_feature_flags live_flag
        ON live_flag.key = 'live_discovery'
      JOIN public.auto_apply_feature_flags matching_flag
        ON matching_flag.key = 'deterministic_matching'
      JOIN public.auto_apply_scheduler_config scheduler_config ON scheduler_config.id = 1
      JOIN public.auto_apply_settings settings ON settings.candidate_id = p_candidate_id
      WHERE global_flag.key = 'global_module'
        AND global_flag.enabled
        AND scheduler_flag.enabled
        AND worker_flag.enabled
        AND live_flag.enabled
        AND matching_flag.enabled
        AND scheduler_config.enabled
        AND scheduler_config.cron_registered
        AND settings.background_discovery_enabled
        AND NOT settings.background_discovery_paused
        AND NOT EXISTS (
          SELECT 1
          FROM public.auto_apply_discovery_candidate_state candidate_state
          WHERE candidate_state.candidate_id = p_candidate_id
            AND candidate_state.paused_for_consent
        )
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements_text(settings.background_discovery_providers) selected(provider_id)
          JOIN public.auto_apply_platform_registry platform
            ON platform.platform_id = selected.provider_id
          JOIN public.auto_apply_feature_flags provider_flag
            ON provider_flag.key = 'discovery_' || selected.provider_id
          WHERE selected.provider_id IN ('adzuna','greenhouse','lever','ashby')
            AND provider_flag.enabled
            AND platform.platform_enabled
            AND platform.discovery_supported
            AND platform.integration_status = 'AVAILABLE'
            AND platform.capability_statuses->>'job_discovery' = 'VERIFIED_SUPPORTED'
            AND jsonb_typeof(platform.allowed_redirect_domains) = 'array'
            AND jsonb_array_length(platform.allowed_redirect_domains) > 0
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_get_background_discovery_profile(
  p_candidate_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile jsonb;
  v_settings public.auto_apply_settings%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(p_candidate_id);
  IF NOT public.auto_apply_background_discovery_eligible(p_candidate_id) THEN
    RAISE EXCEPTION 'Candidate is not eligible for background discovery';
  END IF;

  SELECT profile_data INTO v_profile
  FROM public.auto_apply_candidate_profiles
  WHERE candidate_id = p_candidate_id;
  SELECT * INTO v_settings
  FROM public.auto_apply_settings
  WHERE candidate_id = p_candidate_id;
  IF v_profile IS NULL OR NOT FOUND THEN
    RAISE EXCEPTION 'Candidate profile or settings are unavailable';
  END IF;

  RETURN jsonb_build_object(
    'profile',jsonb_strip_nulls(jsonb_build_object(
      'skills',v_profile->'skills',
      'education',v_profile->'education',
      'certifications',v_profile->'certifications',
      'qualifications',v_profile->'qualifications',
      'total_experience_years',v_profile->'total_experience_years',
      'relevant_experience_years',v_profile->'relevant_experience_years',
      'current_designation',v_profile->'current_designation',
      'work_authorization',v_profile->'work_authorization',
      'country',v_profile->'country',
      'city',v_profile->'city',
      'willing_to_relocate',v_profile->'willing_to_relocate',
      'notice_period',v_profile->'notice_period'
    )),
    'settings',jsonb_build_object(
      'background_discovery_providers',v_settings.background_discovery_providers,
      'preferred_job_titles',v_settings.preferred_job_titles,
      'preferred_locations',v_settings.preferred_locations,
      'preferred_skills',v_settings.preferred_skills,
      'excluded_locations','[]'::jsonb,
      'preferred_countries','[]'::jsonb,
      'work_modes',v_settings.work_modes,
      'employment_types',v_settings.employment_types,
      'salary_min',v_settings.salary_min,
      'salary_max',v_settings.salary_max,
      'salary_currency',v_settings.salary_currency,
      'notice_period',v_settings.notice_period,
      'minimum_match_score',v_settings.minimum_match_score,
      'preferred_companies',v_settings.preferred_companies,
      'excluded_companies',v_settings.excluded_companies,
      'preferred_industries',v_settings.preferred_industries,
      'excluded_industries',v_settings.excluded_industries,
      'strict_salary',false
    )
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_upsert_background_discovery_matches(
  p_candidate_id uuid,
  p_provider_id text,
  p_matches jsonb
)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(p_candidate_id);
  IF NOT public.auto_apply_background_discovery_eligible(p_candidate_id) THEN
    RAISE EXCEPTION 'Candidate or background discovery authorization is no longer active';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_platform_registry platform
    WHERE platform.platform_id = p_provider_id
      AND platform.integration_status = 'AVAILABLE'
      AND CASE
        WHEN jsonb_typeof(platform.allowed_redirect_domains) = 'array'
        THEN jsonb_array_length(platform.allowed_redirect_domains) > 0
          AND NOT EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(platform.allowed_redirect_domains) allowed_domain(value)
            WHERE allowed_domain.value !~ '^[A-Za-z0-9.-]{1,253}$'
              OR allowed_domain.value ~ '(^[.-]|[.-]$|\.\.)'
          )
        ELSE false
      END
  ) THEN
    RAISE EXCEPTION 'Provider redirect domains are invalid';
  END IF;
  RETURN public.auto_apply_upsert_external_matches(p_candidate_id,p_provider_id,p_matches);
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_set_background_discovery_preferences(
  p_enabled boolean,
  p_paused boolean,
  p_interval_minutes integer,
  p_provider_ids jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidate_id uuid := auth.uid();
  v_enabled boolean := COALESCE(p_enabled,false);
  v_paused boolean := COALESCE(p_paused,false);
  v_interval integer := COALESCE(p_interval_minutes,60);
  v_providers jsonb := COALESCE(p_provider_ids,'[]'::jsonb);
  v_old_paused boolean := false;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_candidate_id IS NULL THEN
    RAISE EXCEPTION 'Candidate authentication is required';
  END IF;
  IF p_enabled IS NULL OR p_paused IS NULL
     OR v_interval NOT BETWEEN 60 AND 1440
     OR jsonb_typeof(v_providers) IS DISTINCT FROM 'array'
  THEN
    RAISE EXCEPTION 'Background discovery preferences are invalid';
  END IF;
  IF jsonb_array_length(v_providers) > 4 OR EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_providers) provider(value)
    WHERE jsonb_typeof(provider.value) <> 'string'
       OR provider.value #>> '{}' NOT IN ('adzuna','greenhouse','lever','ashby')
  ) THEN
    RAISE EXCEPTION 'Background discovery providers are invalid';
  END IF;
  IF (SELECT count(DISTINCT value) FROM jsonb_array_elements_text(v_providers) providers(value))
       <> jsonb_array_length(v_providers)
  THEN
    RAISE EXCEPTION 'Duplicate providers are not allowed';
  END IF;

  PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
  SELECT background_discovery_paused INTO v_old_paused
  FROM public.auto_apply_settings
  WHERE candidate_id = v_candidate_id;
  IF v_enabled AND NOT v_paused
     AND NOT public.auto_apply_background_candidate_authorized(v_candidate_id)
  THEN
    RAISE EXCEPTION 'Active premium access, completed onboarding, and data-processing consent are required';
  END IF;

  UPDATE public.auto_apply_settings
  SET background_discovery_enabled = v_enabled,
      background_discovery_paused = CASE WHEN v_enabled THEN v_paused ELSE false END,
      background_discovery_interval_minutes = v_interval,
      background_discovery_providers = v_providers,
      background_discovery_next_run_at = CASE
        WHEN NOT v_enabled OR v_paused THEN NULL
        ELSE COALESCE(background_discovery_next_run_at, now())
      END,
      background_discovery_status = CASE
        WHEN NOT v_enabled THEN 'DISABLED'
        WHEN v_paused THEN 'PAUSED'
        ELSE 'UNAVAILABLE'
      END,
      updated_at = now()
  WHERE candidate_id = v_candidate_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Auto Apply settings are not initialized';
  END IF;
  IF NOT v_enabled OR v_paused THEN
    UPDATE public.auto_apply_discovery_queue
    SET status = 'CANCELLED',
        last_error_code = 'ELIGIBILITY_CHANGED',
        sanitized_error = CASE
          WHEN v_paused THEN 'Candidate paused background discovery'
          ELSE 'Candidate disabled background discovery'
        END,
        retry_at = NULL,
        worker_id = NULL,
        lease_expires_at = NULL,
        completed_at = now(),
        updated_at = now()
    WHERE candidate_id = v_candidate_id
      AND status IN ('PENDING','PROCESSING','RETRY_SCHEDULED');
  END IF;
  IF v_enabled AND NOT v_paused THEN
    INSERT INTO public.auto_apply_discovery_candidate_state (
      candidate_id,paused_for_consent,pause_reason,updated_at
    ) VALUES (v_candidate_id,false,NULL,now())
    ON CONFLICT (candidate_id) DO UPDATE
    SET paused_for_consent = false,pause_reason = NULL,updated_at = now();
  END IF;
  INSERT INTO public.auto_apply_activity_logs (
    candidate_id,actor_type,action,entity_type,entity_id,details
  ) VALUES (
    v_candidate_id,'candidate',
    CASE
      WHEN NOT v_enabled THEN 'AUTOMATION_DISABLED'
      WHEN v_paused THEN 'AUTOMATION_PAUSED'
      WHEN COALESCE(v_old_paused,false) THEN 'AUTOMATION_RESUMED'
      ELSE 'AUTOMATION_ENABLED'
    END,
    'auto_apply_discovery_preferences',v_candidate_id::text,
    jsonb_build_object('intervalMinutes',v_interval,'providers',v_providers)
  );

  RETURN jsonb_build_object(
    'enabled',v_enabled,
    'paused',CASE WHEN v_enabled THEN v_paused ELSE false END,
    'intervalMinutes',v_interval,
    'providers',v_providers,
    'status',CASE WHEN NOT v_enabled THEN 'DISABLED' WHEN v_paused THEN 'PAUSED' ELSE 'UNAVAILABLE' END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_discovery_provider_daily_budget(
  p_provider_id text,
  p_max_requests integer DEFAULT NULL
)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_budget public.auto_apply_scheduler_config%ROWTYPE;
  v_provider public.auto_apply_discovery_daily_budget%ROWTYPE;
  v_limit integer;
  v_today date := (now() AT TIME ZONE 'UTC')::date;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_provider_id IS NULL OR p_provider_id NOT IN ('adzuna','greenhouse','lever','ashby') THEN
    RAISE EXCEPTION 'Unsupported discovery provider';
  END IF;
  SELECT * INTO v_budget FROM public.auto_apply_scheduler_config WHERE id = 1;
  v_limit := LEAST(GREATEST(COALESCE(p_max_requests,v_budget.provider_daily_request_budget),1),10000);

  INSERT INTO public.auto_apply_discovery_daily_budget(provider_id,budget_date,request_count)
  VALUES (p_provider_id,v_today,0)
  ON CONFLICT (provider_id) DO NOTHING;

  SELECT * INTO v_provider
  FROM public.auto_apply_discovery_daily_budget
  WHERE provider_id = p_provider_id
  FOR UPDATE;

  IF v_provider.budget_date <> v_today THEN
    UPDATE public.auto_apply_discovery_daily_budget
    SET budget_date = v_today, request_count = 0, updated_at = now()
    WHERE provider_id = p_provider_id
    RETURNING * INTO v_provider;
  END IF;

  IF v_provider.request_count >= v_limit THEN
    RETURN QUERY SELECT false, GREATEST(
      1,
      CEIL(EXTRACT(EPOCH FROM ((date_trunc('day',now() AT TIME ZONE 'UTC') + interval '1 day') AT TIME ZONE 'UTC' - now())))::integer
    );
    RETURN;
  END IF;

  UPDATE public.auto_apply_discovery_daily_budget
  SET request_count = request_count + 1, updated_at = now()
  WHERE provider_id = p_provider_id;
  RETURN QUERY SELECT true, 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_schedule_discovery_tasks()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_config public.auto_apply_scheduler_config%ROWTYPE;
  v_candidate_id uuid;
  v_providers text[];
  v_provider_id text;
  v_cursor integer;
  v_page_token text;
  v_queue_id uuid;
  v_scheduled integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('auto_apply_discovery_scheduler',0)) THEN
    RETURN 0;
  END IF;

  SELECT * INTO v_config FROM public.auto_apply_scheduler_config WHERE id = 1;
  IF NOT FOUND OR NOT v_config.enabled OR NOT v_config.cron_registered OR NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_feature_flags global_flag
    JOIN public.auto_apply_feature_flags scheduler_flag
      ON scheduler_flag.key = 'background_discovery_scheduler'
    JOIN public.auto_apply_feature_flags worker_flag
      ON worker_flag.key = 'background_discovery_worker'
    JOIN public.auto_apply_feature_flags live_flag
      ON live_flag.key = 'live_discovery'
    JOIN public.auto_apply_feature_flags matching_flag
      ON matching_flag.key = 'deterministic_matching'
    WHERE global_flag.key = 'global_module'
      AND global_flag.enabled
      AND scheduler_flag.enabled
      AND worker_flag.enabled
      AND live_flag.enabled
      AND matching_flag.enabled
  ) THEN
    RETURN 0;
  END IF;

  FOR v_candidate_id IN
    SELECT settings.candidate_id
    FROM public.auto_apply_settings settings
    WHERE settings.background_discovery_enabled
      AND NOT settings.background_discovery_paused
      AND (settings.background_discovery_next_run_at IS NULL
        OR settings.background_discovery_next_run_at <= now())
      AND public.auto_apply_background_candidate_authorized(settings.candidate_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_apply_discovery_queue active_task
        WHERE active_task.candidate_id = settings.candidate_id
          AND active_task.status IN ('PENDING','PROCESSING','RETRY_SCHEDULED')
      )
    ORDER BY settings.background_discovery_next_run_at NULLS FIRST,
      settings.background_discovery_last_run_at NULLS FIRST,
      settings.candidate_id
    LIMIT v_config.batch_size
  LOOP
    PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
    PERFORM 1
    FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = v_candidate_id
      AND settings.background_discovery_enabled
      AND NOT settings.background_discovery_paused
      AND (settings.background_discovery_next_run_at IS NULL
        OR settings.background_discovery_next_run_at <= now())
      AND NOT EXISTS (
        SELECT 1 FROM public.auto_apply_discovery_queue active_task
        WHERE active_task.candidate_id = settings.candidate_id
          AND active_task.status IN ('PENDING','PROCESSING','RETRY_SCHEDULED')
      )
    FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;
    IF NOT public.auto_apply_background_candidate_authorized(v_candidate_id) THEN
      CONTINUE;
    END IF;

    SELECT array_agg(selected.provider_id ORDER BY selected.ordinality)
    INTO v_providers
    FROM public.auto_apply_settings settings
    CROSS JOIN LATERAL jsonb_array_elements_text(settings.background_discovery_providers)
      WITH ORDINALITY AS selected(provider_id,ordinality)
    JOIN public.auto_apply_platform_registry platform
      ON platform.platform_id = selected.provider_id
    JOIN public.auto_apply_feature_flags provider_flag
      ON provider_flag.key = 'discovery_' || selected.provider_id
    WHERE settings.candidate_id = v_candidate_id
      AND selected.provider_id IN ('adzuna','greenhouse','lever','ashby')
      AND provider_flag.enabled
      AND platform.platform_enabled
      AND platform.discovery_supported
      AND platform.integration_status = 'AVAILABLE'
      AND platform.capability_statuses->>'job_discovery' = 'VERIFIED_SUPPORTED'
      AND jsonb_typeof(platform.allowed_redirect_domains) = 'array'
      AND jsonb_array_length(platform.allowed_redirect_domains) > 0;

    IF COALESCE(cardinality(v_providers),0) = 0 THEN
      UPDATE public.auto_apply_settings
      SET background_discovery_status = 'UNAVAILABLE',
          background_discovery_next_run_at = now()
            + make_interval(mins => background_discovery_interval_minutes),
          updated_at = now()
      WHERE candidate_id = v_candidate_id;
      CONTINUE;
    END IF;

    SELECT background_discovery_provider_cursor
    INTO v_cursor
    FROM public.auto_apply_settings
    WHERE candidate_id = v_candidate_id;
    v_cursor := COALESCE(v_cursor,0) % cardinality(v_providers);
    v_provider_id := v_providers[v_cursor + 1];
    SELECT background_discovery_page_tokens->>v_provider_id
    INTO v_page_token
    FROM public.auto_apply_settings
    WHERE candidate_id = v_candidate_id;

    INSERT INTO public.auto_apply_discovery_queue (
      candidate_id,provider_id,idempotency_key,status,scheduled_at,
      max_attempts,page_token
    )
    VALUES (
      v_candidate_id,v_provider_id,
      v_candidate_id::text || ':' || COALESCE(
        (SELECT floor(extract(epoch FROM background_discovery_next_run_at))::bigint::text
         FROM public.auto_apply_settings WHERE candidate_id = v_candidate_id),
        floor(extract(epoch FROM now()))::bigint::text
      ),
      'PENDING',now(),v_config.max_retry_attempts,v_page_token
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_queue_id;
    IF v_queue_id IS NULL THEN
      CONTINUE;
    END IF;

    UPDATE public.auto_apply_settings
    SET background_discovery_provider_cursor = (v_cursor + 1) % cardinality(v_providers),
        background_discovery_last_run_at = now(),
        background_discovery_next_run_at = now()
          + make_interval(mins => background_discovery_interval_minutes)
          + make_interval(secs => floor(random() * (v_config.jitter_max_seconds + 1))::integer),
        background_discovery_status = 'SCHEDULED',
        updated_at = now()
    WHERE candidate_id = v_candidate_id;

    INSERT INTO public.auto_apply_activity_logs (
      candidate_id,actor_type,action,entity_type,entity_id,details
    ) VALUES (
      v_candidate_id,'system','DISCOVERY_SCHEDULED','auto_apply_discovery_task',
      v_queue_id::text,
      jsonb_build_object('providerId',v_provider_id,'scheduledAt',now())
    );
    v_scheduled := v_scheduled + 1;
  END LOOP;

  RETURN v_scheduled;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_recover_discovery_tasks()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_candidate_id uuid;
  v_candidate_ids uuid[] := ARRAY[]::uuid[];
  v_recovered integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;

  FOR v_candidate_id IN
    SELECT settings.candidate_id
    FROM public.auto_apply_settings settings
    WHERE EXISTS (
      SELECT 1 FROM public.auto_apply_discovery_queue stale
      WHERE stale.candidate_id = settings.candidate_id
        AND stale.status = 'PROCESSING'
        AND stale.lease_expires_at < now()
    )
    ORDER BY settings.candidate_id
    LIMIT 100
  LOOP
    PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
    PERFORM 1
    FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = v_candidate_id
      AND EXISTS (
        SELECT 1 FROM public.auto_apply_discovery_queue stale
        WHERE stale.candidate_id = settings.candidate_id
          AND stale.status = 'PROCESSING'
          AND stale.lease_expires_at < now()
      )
    FOR UPDATE SKIP LOCKED;
    IF FOUND THEN
      v_candidate_ids := array_append(v_candidate_ids,v_candidate_id);
    END IF;
  END LOOP;

  WITH recovered AS (
    UPDATE public.auto_apply_discovery_queue task
    SET status = CASE
          WHEN NOT public.auto_apply_background_discovery_eligible(task.candidate_id) THEN 'CANCELLED'
          WHEN task.attempt_count >= task.max_attempts THEN 'DEAD_LETTER'
          ELSE 'RETRY_SCHEDULED'
        END,
        retry_at = CASE
          WHEN public.auto_apply_background_discovery_eligible(task.candidate_id)
            AND task.attempt_count < task.max_attempts
          THEN now() + make_interval(
            secs => LEAST(3600,30 * power(2,GREATEST(task.attempt_count - 1,0))::integer)
          )
          ELSE NULL
        END,
        last_error_code = CASE
          WHEN public.auto_apply_background_discovery_eligible(task.candidate_id) THEN 'LEASE_EXPIRED'
          ELSE 'ELIGIBILITY_CHANGED'
        END,
        sanitized_error = CASE
          WHEN public.auto_apply_background_discovery_eligible(task.candidate_id)
            THEN 'Worker lease expired'
          ELSE 'Candidate is no longer eligible'
        END,
        worker_id = NULL,
        lease_expires_at = NULL,
        updated_at = now()
    WHERE task.status = 'PROCESSING'
      AND task.lease_expires_at < now()
      AND task.candidate_id = ANY(v_candidate_ids)
    RETURNING task.id,task.candidate_id,task.provider_id,task.status,task.last_error_code
  ), settings_updated AS (
    UPDATE public.auto_apply_settings settings
    SET background_discovery_status = CASE
          WHEN NOT settings.background_discovery_enabled THEN 'DISABLED'
          WHEN settings.background_discovery_paused THEN 'PAUSED'
          WHEN recovered.status = 'RETRY_SCHEDULED' THEN 'RETRY_SCHEDULED'
          ELSE 'FAILED'
        END,
        background_discovery_failed_count = background_discovery_failed_count
          + CASE WHEN recovered.status = 'DEAD_LETTER' THEN 1 ELSE 0 END,
        updated_at = now()
    FROM recovered
    WHERE settings.candidate_id = recovered.candidate_id
      AND public.auto_apply_background_candidate_authorized(settings.candidate_id)
    RETURNING settings.candidate_id
  ), logged AS (
    INSERT INTO public.auto_apply_activity_logs (
      candidate_id,actor_type,action,entity_type,entity_id,details
    )
    SELECT recovered.candidate_id,'worker',
      CASE recovered.status
        WHEN 'RETRY_SCHEDULED' THEN 'DISCOVERY_RETRY_SCHEDULED'
        WHEN 'DEAD_LETTER' THEN 'DISCOVERY_FAILED'
        ELSE 'DISCOVERY_CANCELLED'
      END,
      'auto_apply_discovery_task',recovered.id::text,
      jsonb_build_object(
        'providerId',recovered.provider_id,
        'status',recovered.status,
        'errorCode',recovered.last_error_code
      )
    FROM recovered
    WHERE public.auto_apply_background_candidate_authorized(recovered.candidate_id)
    RETURNING id
  )
  SELECT count(*)::integer INTO v_recovered FROM recovered;
  RETURN v_recovered;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_claim_discovery_tasks(
  p_worker_id text,
  p_limit integer DEFAULT 10
)
RETURNS SETOF public.auto_apply_discovery_queue
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit,10),1),10);
  v_candidate_id uuid;
  v_candidate_ids uuid[] := ARRAY[]::uuid[];
  v_worker_enabled boolean;
  v_global_enabled boolean;
  v_scheduler_enabled boolean;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  SELECT enabled INTO v_worker_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'background_discovery_worker';
  SELECT enabled INTO v_scheduler_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'background_discovery_scheduler';
  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'global_module';
  IF NOT COALESCE(v_worker_enabled,false)
     OR NOT COALESCE(v_scheduler_enabled,false)
     OR NOT COALESCE(v_global_enabled,false)
     OR NOT COALESCE((
       SELECT enabled AND cron_registered
       FROM public.auto_apply_scheduler_config
       WHERE id=1
     ),false)
  THEN
    RETURN;
  END IF;

  PERFORM public.auto_apply_recover_discovery_tasks();

  FOR v_candidate_id IN
    SELECT settings.candidate_id
    FROM public.auto_apply_settings settings
    WHERE EXISTS (
      SELECT 1 FROM public.auto_apply_discovery_queue task
      WHERE task.candidate_id = settings.candidate_id
        AND task.status IN ('PENDING','RETRY_SCHEDULED')
        AND task.scheduled_at <= now()
        AND (task.retry_at IS NULL OR task.retry_at <= now())
    )
    ORDER BY settings.background_discovery_last_run_at NULLS FIRST,
      settings.background_discovery_next_run_at NULLS FIRST,
      settings.candidate_id
    LIMIT v_limit
  LOOP
    PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);
    PERFORM 1
    FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = v_candidate_id
      AND EXISTS (
        SELECT 1 FROM public.auto_apply_discovery_queue task
        WHERE task.candidate_id = settings.candidate_id
          AND task.status IN ('PENDING','RETRY_SCHEDULED')
          AND task.scheduled_at <= now()
          AND (task.retry_at IS NULL OR task.retry_at <= now())
      )
    FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;
    IF public.auto_apply_background_discovery_eligible(v_candidate_id) THEN
      v_candidate_ids := array_append(v_candidate_ids,v_candidate_id);
    ELSE
      UPDATE public.auto_apply_discovery_queue
      SET status = 'CANCELLED',
          last_error_code = 'ELIGIBILITY_CHANGED',
          sanitized_error = 'Candidate is no longer eligible',
          updated_at = now()
      WHERE candidate_id = v_candidate_id
        AND status IN ('PENDING','RETRY_SCHEDULED');
      UPDATE public.auto_apply_settings
      SET background_discovery_status = CASE
        WHEN NOT background_discovery_enabled THEN 'DISABLED'
        WHEN background_discovery_paused THEN 'PAUSED'
        ELSE 'UNAVAILABLE'
      END,
      background_discovery_next_run_at = NULL,
      updated_at = now()
      WHERE candidate_id = v_candidate_id
        AND public.auto_apply_background_candidate_authorized(v_candidate_id);
    END IF;
  END LOOP;

  RETURN QUERY
  WITH ready AS (
    SELECT task.id
    FROM public.auto_apply_discovery_queue task
    WHERE task.candidate_id = ANY(v_candidate_ids)
      AND task.status IN ('PENDING','RETRY_SCHEDULED')
      AND task.scheduled_at <= now()
      AND (task.retry_at IS NULL OR task.retry_at <= now())
      AND public.auto_apply_background_discovery_eligible(task.candidate_id)
    ORDER BY task.scheduled_at,task.id
    FOR UPDATE SKIP LOCKED
    LIMIT v_limit
  )
  UPDATE public.auto_apply_discovery_queue task
  SET status = 'PROCESSING',
      worker_id = left(COALESCE(NULLIF(p_worker_id,''),'worker'),200),
      lease_expires_at = now() + make_interval(
        secs => COALESCE((SELECT lease_seconds FROM public.auto_apply_scheduler_config WHERE id=1),180)
      ),
      attempt_count = task.attempt_count + 1,
      retry_at = NULL,
      updated_at = now()
  FROM ready
  WHERE task.id = ready.id
  RETURNING task.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_finish_discovery_task(
  p_task_id uuid,
  p_worker_id text,
  p_outcome text,
  p_error_code text DEFAULT NULL,
  p_jobs_discovered integer DEFAULT 0,
  p_matches_found integer DEFAULT 0,
  p_retry_after_seconds integer DEFAULT NULL,
  p_next_page_token text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_task public.auto_apply_discovery_queue%ROWTYPE;
  v_candidate_id uuid;
  v_status text;
  v_error text;
  v_retry_seconds integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_task_id IS NULL OR NULLIF(p_worker_id,'') IS NULL
     OR p_outcome IS NULL
     OR p_outcome NOT IN ('SUCCEEDED','FAILED','RETRY')
     OR COALESCE(p_jobs_discovered,0) NOT BETWEEN 0 AND 50
     OR COALESCE(p_matches_found,0) NOT BETWEEN 0 AND 50
     OR (p_retry_after_seconds IS NOT NULL AND p_retry_after_seconds NOT BETWEEN 0 AND 3600)
     OR (p_error_code IS NOT NULL AND p_error_code NOT IN (
       'RATE_LIMITED','AUTHENTICATION','AUTHORIZATION','TEMPORARY_FAILURE',
       'INVALID_RESPONSE','REQUEST_FAILED','PROVIDER_DISABLED','CONFIGURATION_MISSING',
       'ELIGIBILITY_CHANGED','LEASE_EXPIRED','UNKNOWN'
     ))
  THEN
    RAISE EXCEPTION 'Discovery task result is invalid';
  END IF;

  SELECT candidate_id INTO v_candidate_id
  FROM public.auto_apply_discovery_queue
  WHERE id = p_task_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Discovery task does not exist';
  END IF;
  PERFORM public.auto_apply_lock_candidate_data(v_candidate_id);

  SELECT * INTO v_task
  FROM public.auto_apply_discovery_queue
  WHERE id = p_task_id
    AND status = 'PROCESSING'
    AND worker_id = p_worker_id
    AND lease_expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Discovery task lease is invalid or expired';
  END IF;

  IF NOT public.auto_apply_background_discovery_eligible(v_task.candidate_id) THEN
    UPDATE public.auto_apply_discovery_queue
    SET status = 'CANCELLED',
        last_error_code = 'ELIGIBILITY_CHANGED',
        sanitized_error = 'Candidate is no longer eligible',
        worker_id = NULL, lease_expires_at = NULL,
        updated_at = now(), completed_at = now()
    WHERE id = p_task_id;
    UPDATE public.auto_apply_settings
    SET background_discovery_status = CASE
      WHEN NOT background_discovery_enabled THEN 'DISABLED'
      WHEN background_discovery_paused THEN 'PAUSED'
      ELSE 'UNAVAILABLE'
    END,
    background_discovery_next_run_at = NULL,
    updated_at = now()
    WHERE candidate_id = v_task.candidate_id
      AND public.auto_apply_background_candidate_authorized(v_task.candidate_id);
    RETURN 'CANCELLED';
  END IF;

  IF p_outcome = 'SUCCEEDED' THEN
    v_status := 'COMPLETED';
    v_error := NULL;
  ELSIF p_outcome = 'RETRY'
    AND p_error_code IN ('RATE_LIMITED','TEMPORARY_FAILURE','REQUEST_FAILED')
    AND v_task.attempt_count < v_task.max_attempts
  THEN
    v_status := 'RETRY_SCHEDULED';
    v_retry_seconds := COALESCE(
      p_retry_after_seconds,
      LEAST(3600,30 * power(2,GREATEST(v_task.attempt_count - 1,0))::integer)
    );
    v_error := p_error_code;
  ELSIF p_outcome = 'RETRY' AND v_task.attempt_count >= v_task.max_attempts THEN
    v_status := 'DEAD_LETTER';
    v_error := COALESCE(p_error_code,'UNKNOWN');
  ELSE
    v_status := 'FAILED';
    v_error := COALESCE(p_error_code,'UNKNOWN');
  END IF;

  UPDATE public.auto_apply_discovery_queue
  SET status = v_status,
      retry_at = CASE WHEN v_status = 'RETRY_SCHEDULED'
        THEN now() + make_interval(secs => LEAST(3600,GREATEST(1,v_retry_seconds)))
        ELSE NULL
      END,
      last_error_code = v_error,
      sanitized_error = CASE v_status
        WHEN 'RETRY_SCHEDULED' THEN 'Provider request will be retried'
        WHEN 'FAILED' THEN 'Provider request failed'
        WHEN 'DEAD_LETTER' THEN 'Retry limit reached'
        ELSE NULL
      END,
      worker_id = NULL,
      lease_expires_at = NULL,
      updated_at = now(),
      completed_at = CASE WHEN v_status IN ('COMPLETED','FAILED','DEAD_LETTER') THEN now() ELSE NULL END
  WHERE id = p_task_id;

  UPDATE public.auto_apply_settings
  SET background_discovery_jobs_discovered = background_discovery_jobs_discovered
        + CASE WHEN v_status = 'COMPLETED' THEN COALESCE(p_jobs_discovered,0) ELSE 0 END,
      background_discovery_matches_found = background_discovery_matches_found
        + CASE WHEN v_status = 'COMPLETED' THEN COALESCE(p_matches_found,0) ELSE 0 END,
      background_discovery_failed_count = background_discovery_failed_count
        + CASE WHEN v_status IN ('FAILED','DEAD_LETTER') THEN 1 ELSE 0 END,
      background_discovery_last_success_at = CASE
        WHEN v_status = 'COMPLETED' THEN now()
        ELSE background_discovery_last_success_at
      END,
      background_discovery_page_tokens = CASE
        WHEN v_status <> 'COMPLETED' THEN background_discovery_page_tokens
        WHEN p_next_page_token IS NULL OR p_next_page_token = ''
          THEN background_discovery_page_tokens - v_task.provider_id
        ELSE jsonb_set(
          background_discovery_page_tokens,
          ARRAY[v_task.provider_id],
          to_jsonb(left(p_next_page_token,200)),
          true
        )
      END,
      background_discovery_status = CASE v_status
        WHEN 'COMPLETED' THEN 'SCHEDULED'
        WHEN 'RETRY_SCHEDULED' THEN 'RETRY_SCHEDULED'
        ELSE 'FAILED'
      END,
      updated_at = now()
  WHERE candidate_id = v_task.candidate_id;

  INSERT INTO public.auto_apply_activity_logs (
    candidate_id,actor_type,action,entity_type,entity_id,details
  ) VALUES (
    v_task.candidate_id,'worker',
    CASE v_status
      WHEN 'COMPLETED' THEN 'DISCOVERY_COMPLETED'
      WHEN 'RETRY_SCHEDULED' THEN 'DISCOVERY_RETRY_SCHEDULED'
      ELSE 'DISCOVERY_FAILED'
    END,
    'auto_apply_discovery_task',p_task_id::text,
    jsonb_build_object(
      'providerId',v_task.provider_id,
      'status',v_status,
      'jobsDiscovered',CASE WHEN v_status = 'COMPLETED' THEN COALESCE(p_jobs_discovered,0) ELSE 0 END,
      'matchesFound',CASE WHEN v_status = 'COMPLETED' THEN COALESCE(p_matches_found,0) ELSE 0 END,
      'errorCode',v_error
    )
  );

  IF v_status = 'COMPLETED' AND COALESCE(p_matches_found,0) > 0
     AND EXISTS (
       SELECT 1 FROM public.auto_apply_settings settings
       WHERE settings.candidate_id = v_task.candidate_id
         AND settings.notification_preferences->>'in_app' = 'true'
     )
  THEN
    INSERT INTO public.auto_apply_notifications (
      candidate_id,notification_type,title,body,dedupe_key
    ) VALUES (
      v_task.candidate_id,'AUTO_APPLY_NEW_MATCH',
      'New Auto Apply matches',
      'New matching jobs are ready for you to review.',
      'auto_apply_discovery:matches:' || p_task_id::text
    )
    ON CONFLICT (candidate_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  ELSIF v_status = 'DEAD_LETTER' AND EXISTS (
    SELECT 1 FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = v_task.candidate_id
      AND settings.notification_preferences->>'in_app' = 'true'
  ) THEN
    INSERT INTO public.auto_apply_notifications (
      candidate_id,notification_type,title,body,dedupe_key
    ) VALUES (
      v_task.candidate_id,'AUTO_APPLY_DISCOVERY_FAILED',
      'Background discovery needs attention',
      'A discovery task could not be completed after its retry limit.',
      'auto_apply_discovery:failed:' || p_task_id::text
    )
    ON CONFLICT (candidate_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END IF;

  RETURN v_status;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_cancel_discovery_after_consent_withdrawal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.consent_type = 'data_processing' AND NOT NEW.consented THEN
    PERFORM public.auto_apply_lock_candidate_data(NEW.candidate_id);
    INSERT INTO public.auto_apply_discovery_candidate_state (
      candidate_id,paused_for_consent,pause_reason,updated_at
    ) VALUES (
      NEW.candidate_id,true,'DATA_CONSENT_WITHDRAWN',now()
    )
    ON CONFLICT (candidate_id) DO UPDATE
    SET paused_for_consent = true,
        pause_reason = 'DATA_CONSENT_WITHDRAWN',
        updated_at = now();
    UPDATE public.auto_apply_discovery_queue
    SET status = 'CANCELLED',
        last_error_code = 'ELIGIBILITY_CHANGED',
        sanitized_error = 'Data-processing consent was withdrawn',
        retry_at = NULL,
        worker_id = NULL,
        lease_expires_at = NULL,
        completed_at = now(),
        updated_at = now()
    WHERE candidate_id = NEW.candidate_id
      AND status IN ('PENDING','PROCESSING','RETRY_SCHEDULED');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS auto_apply_cancel_discovery_after_consent_withdrawal
  ON public.auto_apply_consent_history;
CREATE TRIGGER auto_apply_cancel_discovery_after_consent_withdrawal
  AFTER INSERT ON public.auto_apply_consent_history
  FOR EACH ROW
  WHEN (NEW.consent_type = 'data_processing' AND NOT NEW.consented)
  EXECUTE FUNCTION public.auto_apply_cancel_discovery_after_consent_withdrawal();

CREATE OR REPLACE FUNCTION public.auto_apply_purge_discovery_history()
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_retention_days integer;
  v_deleted integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  SELECT retention_days INTO v_retention_days
  FROM public.auto_apply_scheduler_config WHERE id = 1;
  v_retention_days := LEAST(GREATEST(COALESCE(v_retention_days,30),1),365);

  DELETE FROM public.auto_apply_discovery_queue
  WHERE status IN ('COMPLETED','FAILED','DEAD_LETTER','CANCELLED')
    AND COALESCE(completed_at,updated_at) < now() - make_interval(days => v_retention_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  DELETE FROM public.auto_apply_activity_logs
  WHERE entity_type IN ('auto_apply_discovery_task','auto_apply_discovery_provider')
    AND created_at < now() - make_interval(days => v_retention_days);
  DELETE FROM public.auto_apply_notifications
  WHERE dedupe_key LIKE 'auto_apply_discovery:%'
    AND created_at < now() - make_interval(days => v_retention_days);
  DELETE FROM public.auto_apply_worker_runs
  WHERE worker_name = 'auto-apply-worker'
    AND started_at < now() - make_interval(days => v_retention_days);
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_apply_background_candidate_authorized(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_background_candidate_authorized(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_background_discovery_eligible(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_background_discovery_eligible(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_get_background_discovery_profile(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_get_background_discovery_profile(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_upsert_background_discovery_matches(uuid,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_upsert_background_discovery_matches(uuid,text,jsonb)
  TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_set_background_discovery_preferences(boolean,boolean,integer,jsonb)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_set_background_discovery_preferences(boolean,boolean,integer,jsonb)
  TO authenticated;
REVOKE ALL ON FUNCTION public.auto_apply_discovery_provider_daily_budget(text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_discovery_provider_daily_budget(text,integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_schedule_discovery_tasks()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_schedule_discovery_tasks() TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_recover_discovery_tasks()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_recover_discovery_tasks() TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_claim_discovery_tasks(text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_claim_discovery_tasks(text,integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_finish_discovery_task(uuid,text,text,text,integer,integer,integer,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_finish_discovery_task(uuid,text,text,text,integer,integer,integer,text)
  TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_cancel_discovery_after_consent_withdrawal()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_apply_purge_discovery_history()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_purge_discovery_history() TO service_role;

COMMIT;
