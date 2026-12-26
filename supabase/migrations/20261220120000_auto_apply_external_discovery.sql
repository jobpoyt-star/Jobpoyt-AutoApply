BEGIN;

INSERT INTO public.auto_apply_feature_flags (key, enabled, config)
VALUES
  ('live_discovery', false, '{"approval_required":true}'::jsonb),
  ('discovery_adzuna', false, '{"approval_required":true,"max_requests_per_minute":5,"documentation":"https://developer.adzuna.com/docs/search"}'::jsonb),
  ('discovery_greenhouse', false, '{"approval_required":true,"max_requests_per_minute":5,"documentation":"https://docs.greenhouse.io/job-board.html"}'::jsonb),
  ('discovery_lever', false, '{"approval_required":true,"max_requests_per_minute":5,"documentation":"https://github.com/Lever/postings-api"}'::jsonb),
  ('discovery_ashby', false, '{"approval_required":true,"max_requests_per_minute":5,"documentation":"https://developers.ashbyhq.com/docs/public-job-posting-api"}'::jsonb),
  ('discovery_linkedin', false, '{"approval_required":true}'::jsonb),
  ('discovery_naukri', false, '{"approval_required":true}'::jsonb),
  ('discovery_indeed', false, '{"approval_required":true}'::jsonb),
  ('discovery_shine', false, '{"approval_required":true}'::jsonb),
  ('discovery_glassdoor', false, '{"approval_required":true}'::jsonb),
  ('discovery_foundit', false, '{"approval_required":true}'::jsonb),
  ('discovery_wellfound', false, '{"approval_required":true}'::jsonb)
ON CONFLICT (key) DO UPDATE
SET enabled = false,
    config = EXCLUDED.config,
    updated_at = now();

INSERT INTO public.auto_apply_platform_registry (
  platform_id, name, platform_enabled, discovery_supported,
  account_authorization_supported, screening_retrieval_supported,
  automatic_submission_supported, submission_verification_supported,
  status_tracking_supported, manual_redirect_supported, integration_status,
  capability_statuses, verification_sources, allowed_redirect_domains,
  health_status, health_checked_at, updated_at
)
VALUES
  (
    'adzuna', 'Adzuna', false, false, false, false, false, false, false, false,
    'COMMERCIAL_AGREEMENT_REQUIRED',
    '{"job_discovery":"COMMERCIAL_AGREEMENT_REQUIRED","job_search":"COMMERCIAL_AGREEMENT_REQUIRED"}'::jsonb,
    '["https://developer.adzuna.com/overview","https://developer.adzuna.com/docs/search"]'::jsonb,
    '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'greenhouse', 'Greenhouse', false, false, false, false, false, false, false, false,
    'PARTNER_APPROVAL_REQUIRED',
    '{"job_discovery":"PARTNER_APPROVAL_REQUIRED","job_search":"PARTNER_APPROVAL_REQUIRED"}'::jsonb,
    '["https://docs.greenhouse.io/job-board.html"]'::jsonb,
    '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'lever', 'Lever', false, false, false, false, false, false, false, false,
    'PARTNER_APPROVAL_REQUIRED',
    '{"job_discovery":"PARTNER_APPROVAL_REQUIRED","job_search":"PARTNER_APPROVAL_REQUIRED"}'::jsonb,
    '["https://github.com/Lever/postings-api"]'::jsonb,
    '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'ashby', 'Ashby', false, false, false, false, false, false, false, false,
    'PARTNER_APPROVAL_REQUIRED',
    '{"job_discovery":"PARTNER_APPROVAL_REQUIRED","job_search":"PARTNER_APPROVAL_REQUIRED"}'::jsonb,
    '["https://developers.ashbyhq.com/docs/public-job-posting-api"]'::jsonb,
    '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'linkedin', 'LinkedIn', false, false, false, false, false, false, false, false,
    'PARTNER_APPROVAL_REQUIRED',
    '{"job_discovery":"PARTNER_APPROVAL_REQUIRED"}'::jsonb,
    '["https://learn.microsoft.com/en-us/linkedin/talent/job-postings/api/overview"]'::jsonb,
    '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'naukri', 'Naukri', false, false, false, false, false, false, false, false,
    'UNVERIFIED',
    '{"job_discovery":"UNVERIFIED"}'::jsonb,
    '[]'::jsonb, '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'indeed', 'Indeed', false, false, false, false, false, false, false, false,
    'PARTNER_APPROVAL_REQUIRED',
    '{"job_discovery":"PARTNER_APPROVAL_REQUIRED"}'::jsonb,
    '["https://docs.indeed.com/legal-terms/indeed-apply"]'::jsonb,
    '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'shine', 'Shine', false, false, false, false, false, false, false, false,
    'UNVERIFIED',
    '{"job_discovery":"UNVERIFIED"}'::jsonb,
    '[]'::jsonb, '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'glassdoor', 'Glassdoor', false, false, false, false, false, false, false, false,
    'UNVERIFIED',
    '{"job_discovery":"UNVERIFIED"}'::jsonb,
    '[]'::jsonb, '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'foundit', 'foundit', false, false, false, false, false, false, false, false,
    'UNVERIFIED',
    '{"job_discovery":"UNVERIFIED"}'::jsonb,
    '[]'::jsonb, '[]'::jsonb, 'UNKNOWN', NULL, now()
  ),
  (
    'wellfound', 'Wellfound', false, false, false, false, false, false, false, false,
    'UNVERIFIED',
    '{"job_discovery":"UNVERIFIED"}'::jsonb,
    '[]'::jsonb, '[]'::jsonb, 'UNKNOWN', NULL, now()
  )
ON CONFLICT (platform_id) DO UPDATE
SET name = EXCLUDED.name,
    platform_enabled = false,
    discovery_supported = false,
    account_authorization_supported = false,
    screening_retrieval_supported = false,
    automatic_submission_supported = false,
    submission_verification_supported = false,
    status_tracking_supported = false,
    manual_redirect_supported = false,
    integration_status = EXCLUDED.integration_status,
    capability_statuses = EXCLUDED.capability_statuses,
    verification_sources = EXCLUDED.verification_sources,
    allowed_redirect_domains = '[]'::jsonb,
    health_status = 'UNKNOWN',
    health_checked_at = NULL,
    updated_at = now();

CREATE TABLE IF NOT EXISTS public.auto_apply_discovery_provider_state (
  provider_id text PRIMARY KEY REFERENCES public.auto_apply_platform_registry(platform_id),
  rate_window_started_at timestamptz,
  rate_window_request_count integer NOT NULL DEFAULT 0 CHECK (rate_window_request_count >= 0),
  provider_retry_after_until timestamptz,
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  circuit_open_until timestamptz,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  last_error_code text CHECK (last_error_code IS NULL OR last_error_code IN (
    'RATE_LIMITED','AUTHENTICATION','AUTHORIZATION','TEMPORARY_FAILURE',
    'INVALID_RESPONSE','REQUEST_FAILED','PROVIDER_DISABLED'
  )),
  last_http_status integer CHECK (last_http_status IS NULL OR last_http_status BETWEEN 100 AND 599),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.auto_apply_discovery_provider_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_apply_discovery_provider_state FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.auto_apply_discovery_provider_state TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_claim_discovery_provider_request(
  p_provider_id text,
  p_window_seconds integer DEFAULT 60,
  p_max_requests integer DEFAULT 5
)
RETURNS TABLE (allowed boolean, retry_after_seconds integer)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_state public.auto_apply_discovery_provider_state%ROWTYPE;
  v_window_seconds integer := LEAST(GREATEST(COALESCE(p_window_seconds, 60), 1), 3600);
  v_max_requests integer := LEAST(GREATEST(COALESCE(p_max_requests, 5), 1), 100);
  v_wait_until timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_provider_id IS NULL OR p_provider_id NOT IN ('adzuna','greenhouse','lever','ashby') THEN
    RAISE EXCEPTION 'Unsupported discovery provider';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_feature_flags global_flag
    JOIN public.auto_apply_feature_flags live_flag ON live_flag.key = 'live_discovery'
    JOIN public.auto_apply_feature_flags match_flag ON match_flag.key = 'deterministic_matching'
    JOIN public.auto_apply_feature_flags provider_flag ON provider_flag.key = 'discovery_' || p_provider_id
    JOIN public.auto_apply_platform_registry platform
      ON platform.platform_id = p_provider_id
    WHERE global_flag.key = 'global_module'
      AND global_flag.enabled
      AND live_flag.enabled
      AND match_flag.enabled
      AND provider_flag.enabled
      AND platform.platform_enabled
      AND platform.discovery_supported
      AND platform.capability_statuses->>'job_discovery' = 'VERIFIED_SUPPORTED'
  ) THEN
    RETURN QUERY SELECT false, 0;
    RETURN;
  END IF;

  INSERT INTO public.auto_apply_discovery_provider_state (provider_id)
  VALUES (p_provider_id)
  ON CONFLICT (provider_id) DO NOTHING;

  SELECT * INTO v_state
  FROM public.auto_apply_discovery_provider_state
  WHERE provider_id = p_provider_id
  FOR UPDATE;

  IF v_state.circuit_open_until IS NOT NULL AND v_state.circuit_open_until > now() THEN
    RETURN QUERY SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_state.circuit_open_until - now())))::integer);
    RETURN;
  END IF;
  IF v_state.provider_retry_after_until IS NOT NULL AND v_state.provider_retry_after_until > now() THEN
    RETURN QUERY SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_state.provider_retry_after_until - now())))::integer);
    RETURN;
  END IF;

  IF v_state.rate_window_started_at IS NULL
     OR v_state.rate_window_started_at + make_interval(secs => v_window_seconds) <= now()
  THEN
    UPDATE public.auto_apply_discovery_provider_state
    SET rate_window_started_at = now(),
        rate_window_request_count = 0,
        circuit_open_until = NULL,
        updated_at = now()
    WHERE provider_id = p_provider_id
    RETURNING * INTO v_state;
  END IF;

  IF v_state.rate_window_request_count >= v_max_requests THEN
    v_wait_until := v_state.rate_window_started_at + make_interval(secs => v_window_seconds);
    RETURN QUERY SELECT false, GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_wait_until - now())))::integer);
    RETURN;
  END IF;

  UPDATE public.auto_apply_discovery_provider_state
  SET rate_window_request_count = rate_window_request_count + 1,
      updated_at = now()
  WHERE provider_id = p_provider_id;
  RETURN QUERY SELECT true, 0;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_record_discovery_provider_result(
  p_provider_id text,
  p_success boolean,
  p_error_code text DEFAULT NULL,
  p_http_status integer DEFAULT NULL,
  p_retry_after_seconds integer DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_provider_id IS NULL
     OR p_provider_id NOT IN ('adzuna','greenhouse','lever','ashby')
     OR p_success IS NULL
     OR (p_error_code IS NOT NULL AND p_error_code NOT IN (
       'RATE_LIMITED','AUTHENTICATION','AUTHORIZATION','TEMPORARY_FAILURE',
       'INVALID_RESPONSE','REQUEST_FAILED','PROVIDER_DISABLED'
     ))
     OR (p_http_status IS NOT NULL AND p_http_status NOT BETWEEN 100 AND 599)
     OR (p_retry_after_seconds IS NOT NULL AND p_retry_after_seconds NOT BETWEEN 0 AND 3600)
  THEN
    RAISE EXCEPTION 'Provider result is invalid';
  END IF;

  INSERT INTO public.auto_apply_discovery_provider_state (provider_id)
  VALUES (p_provider_id)
  ON CONFLICT (provider_id) DO NOTHING;

  UPDATE public.auto_apply_discovery_provider_state
  SET last_success_at = CASE WHEN p_success THEN now() ELSE last_success_at END,
      last_failure_at = CASE WHEN p_success THEN last_failure_at ELSE now() END,
      last_error_code = CASE WHEN p_success THEN NULL ELSE p_error_code END,
      last_http_status = p_http_status,
      provider_retry_after_until = CASE
        WHEN p_success THEN NULL
        WHEN p_error_code = 'RATE_LIMITED' AND COALESCE(p_retry_after_seconds,0) > 0
          THEN now() + make_interval(secs => p_retry_after_seconds)
        ELSE provider_retry_after_until
      END,
      consecutive_failures = CASE WHEN p_success THEN 0 ELSE consecutive_failures + 1 END,
      circuit_open_until = CASE
        WHEN p_success THEN NULL
        WHEN consecutive_failures + 1 >= 5 THEN now() + interval '5 minutes'
        ELSE circuit_open_until
      END,
      updated_at = now()
  WHERE provider_id = p_provider_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.auto_apply_upsert_external_matches(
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
DECLARE
  v_match jsonb;
  v_job jsonb;
  v_explanation jsonb;
  v_external_job_id uuid;
  v_count integer := 0;
  v_source_job_id text;
  v_canonical_url text;
  v_application_url text;
  v_canonical_host text;
  v_application_host text;
  v_allowed_domains jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_candidate_id IS NULL
     OR p_provider_id IS NULL
     OR p_provider_id NOT IN ('adzuna','greenhouse','lever','ashby')
     OR p_matches IS NULL
     OR jsonb_typeof(p_matches) <> 'array'
     OR jsonb_array_length(p_matches) > 50
  THEN
    RAISE EXCEPTION 'Candidate, supported provider, and at most 50 matches are required';
  END IF;

  PERFORM public.auto_apply_lock_candidate_data(p_candidate_id);

  IF NOT EXISTS (
    SELECT 1
    FROM public.auto_apply_feature_flags global_flag
    JOIN public.auto_apply_feature_flags live_flag ON live_flag.key = 'live_discovery'
    JOIN public.auto_apply_feature_flags match_flag ON match_flag.key = 'deterministic_matching'
    JOIN public.auto_apply_feature_flags provider_flag ON provider_flag.key = 'discovery_' || p_provider_id
    JOIN public.auto_apply_platform_registry platform ON platform.platform_id = p_provider_id
    WHERE global_flag.key = 'global_module'
      AND global_flag.enabled
      AND live_flag.enabled
      AND match_flag.enabled
      AND provider_flag.enabled
      AND platform.platform_enabled
      AND platform.discovery_supported
      AND platform.capability_statuses->>'job_discovery' = 'VERIFIED_SUPPORTED'
  ) THEN
    RAISE EXCEPTION 'External discovery is disabled or not approved for this provider';
  END IF;

  SELECT allowed_redirect_domains INTO v_allowed_domains
  FROM public.auto_apply_platform_registry
  WHERE platform_id = p_provider_id;
  IF jsonb_typeof(v_allowed_domains) IS DISTINCT FROM 'array'
     OR jsonb_array_length(v_allowed_domains) = 0
  THEN
    RAISE EXCEPTION 'Verified provider domains are required';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles profile
    WHERE profile.id = p_candidate_id
      AND profile.role = 'job_seeker'
      AND lower(COALESCE(profile.career_stage,'')) = 'experienced'
  ) THEN
    RAISE EXCEPTION 'Experienced candidate access is required';
  END IF;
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
  ) THEN
    RAISE EXCEPTION 'Active premium candidate access is required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.auto_apply_settings settings
    WHERE settings.candidate_id = p_candidate_id
      AND settings.onboarding_completed
  ) THEN
    RAISE EXCEPTION 'Completed Auto Apply onboarding is required';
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
    RAISE EXCEPTION 'Active data-processing consent is required';
  END IF;

  FOR v_match IN SELECT value FROM jsonb_array_elements(p_matches)
  LOOP
    v_job := v_match->'job';
    v_source_job_id := v_job->>'sourceJobId';
    v_canonical_url := v_job->>'canonicalJobUrl';
    v_application_url := NULLIF(v_job->>'applicationUrl','');
    v_canonical_host := lower(substring(v_canonical_url from '^https://([A-Za-z0-9.-]+)'));
    v_application_host := lower(substring(v_application_url from '^https://([A-Za-z0-9.-]+)'));

    IF jsonb_typeof(v_match) IS DISTINCT FROM 'object'
      OR jsonb_typeof(v_job) IS DISTINCT FROM 'object'
      OR jsonb_typeof(v_match->'match') IS DISTINCT FROM 'object'
      OR v_job->>'providerId' IS DISTINCT FROM p_provider_id
      OR v_source_job_id IS NULL
      OR length(v_source_job_id) NOT BETWEEN 1 AND 200
      OR NULLIF(v_job->>'title','') IS NULL
      OR NULLIF(v_job->>'canonicalFingerprint','') IS NULL
      OR v_job->'sourceProvenance'->>'synthetic' IS DISTINCT FROM 'false'
      OR jsonb_typeof(v_job->'sourceProvenance'->'references') IS DISTINCT FROM 'array'
      OR NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(v_job->'sourceProvenance'->'references') reference
        WHERE reference->>'providerId' = p_provider_id
          AND reference->>'sourceJobId' = v_source_job_id
      )
      OR (v_match->'match'->>'eligibilityStatus') NOT IN
        ('ELIGIBLE','INELIGIBLE','REVIEW_REQUIRED','INSUFFICIENT_INFORMATION')
      OR (v_match->'match'->>'matchScore') IS NULL
      OR (v_match->'match'->>'matchScore') !~ '^(100|[0-9]{1,2})$'
      OR v_canonical_url IS NULL
      OR v_canonical_url !~ '^https://[A-Za-z0-9.-]+(/[^[:space:]]*)?$'
      OR v_canonical_host IS NULL
      OR NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements_text(v_allowed_domains) domain
        WHERE v_canonical_host = lower(domain)
           OR v_canonical_host LIKE '%.' || lower(domain)
      )
      OR (v_application_url IS NOT NULL AND (
        v_application_url !~ '^https://[A-Za-z0-9.-]+(/[^[:space:]]*)?$'
        OR v_application_host IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements_text(v_allowed_domains) domain
          WHERE v_application_host = lower(domain)
             OR v_application_host LIKE '%.' || lower(domain)
        )
      ))
    THEN
      RAISE EXCEPTION 'External job or match payload is invalid';
    END IF;

    INSERT INTO public.auto_apply_external_jobs (
      platform_id, platform_job_id, canonical_url, canonical_fingerprint,
      original_job_url, external_application_url, title, company_name, description,
      required_skills, preferred_skills, minimum_experience, maximum_experience,
      location, employment_type, work_mode, salary_min, salary_max, salary_currency,
      posted_at, discovered_at, last_verified_at, expires_at, active, source_provenance,
      country, industry, salary_period, notice_period_max_days,
      mandatory_qualifications, required_work_authorization
    ) VALUES (
      p_provider_id, v_source_job_id, v_canonical_url, v_job->>'canonicalFingerprint',
      v_canonical_url, v_application_url,
      left(v_job->>'title',250), NULLIF(left(v_job->>'companyName',250),''),
      NULLIF(left(v_job->>'description',20000),''),
      COALESCE(v_job->'requiredSkills','[]'::jsonb),
      COALESCE(v_job->'preferredSkills','[]'::jsonb),
      NULLIF(v_job->>'minimumExperienceYears','')::numeric,
      NULLIF(v_job->>'maximumExperienceYears','')::numeric,
      NULLIF(left(v_job->>'location',250),''),
      v_job->>'employmentType', v_job->>'workMode',
      NULLIF(v_job->>'salaryMin','')::numeric,
      NULLIF(v_job->>'salaryMax','')::numeric,
      NULLIF(v_job->>'salaryCurrency',''),
      NULLIF(v_job->>'postedAt','')::timestamptz, now(),
      NULLIF(v_job->>'lastVerifiedAt','')::timestamptz,
      NULLIF(v_job->>'expiresAt','')::timestamptz, true,
      COALESCE(v_job->'sourceProvenance','{}'::jsonb),
      NULLIF(left(v_job->>'country',120),''),
      NULLIF(left(v_job->>'industry',120),''),
      v_job->>'salaryPeriod',
      NULLIF(v_job->>'noticePeriodMaxDays','')::integer,
      COALESCE(v_job->'mandatoryQualifications','[]'::jsonb),
      COALESCE(v_job->'requiredWorkAuthorization','[]'::jsonb)
    )
    ON CONFLICT (platform_id,platform_job_id) DO UPDATE
    SET canonical_url = EXCLUDED.canonical_url,
        canonical_fingerprint = EXCLUDED.canonical_fingerprint,
        original_job_url = EXCLUDED.original_job_url,
        external_application_url = EXCLUDED.external_application_url,
        title = EXCLUDED.title,
        company_name = EXCLUDED.company_name,
        description = EXCLUDED.description,
        required_skills = EXCLUDED.required_skills,
        preferred_skills = EXCLUDED.preferred_skills,
        minimum_experience = EXCLUDED.minimum_experience,
        maximum_experience = EXCLUDED.maximum_experience,
        location = EXCLUDED.location,
        employment_type = EXCLUDED.employment_type,
        work_mode = EXCLUDED.work_mode,
        salary_min = EXCLUDED.salary_min,
        salary_max = EXCLUDED.salary_max,
        salary_currency = EXCLUDED.salary_currency,
        posted_at = EXCLUDED.posted_at,
        last_verified_at = EXCLUDED.last_verified_at,
        expires_at = EXCLUDED.expires_at,
        active = true,
        source_provenance = EXCLUDED.source_provenance,
        country = EXCLUDED.country,
        industry = EXCLUDED.industry,
        salary_period = EXCLUDED.salary_period,
        notice_period_max_days = EXCLUDED.notice_period_max_days,
        mandatory_qualifications = EXCLUDED.mandatory_qualifications,
        required_work_authorization = EXCLUDED.required_work_authorization,
        updated_at = now()
    RETURNING id INTO v_external_job_id;

    v_explanation := jsonb_build_object(
      'reasons', COALESCE(v_match->'match'->'reasons','[]'::jsonb),
      'reviewReasons', COALESCE(v_match->'match'->'reviewReasons','[]'::jsonb),
      'eligibilityStatus', v_match->'match'->>'eligibilityStatus',
      'algorithmVersion', v_match->'match'->>'algorithmVersion',
      'inputFingerprint', v_match->'match'->>'inputFingerprint'
    );
    INSERT INTO public.auto_apply_job_matches (
      candidate_id, external_job_id, match_score, mandatory_requirements_met,
      explanation, model, evaluated_at, eligibility_status, score_breakdown,
      algorithm_version, input_fingerprint
    ) VALUES (
      p_candidate_id, v_external_job_id,
      (v_match->'match'->>'matchScore')::integer,
      v_match->'match'->>'eligibilityStatus' = 'ELIGIBLE',
      v_explanation, 'deterministic-v1', now(),
      v_match->'match'->>'eligibilityStatus',
      COALESCE(v_match->'match'->'scoreBreakdown','{}'::jsonb),
      'deterministic-v1',
      v_match->'match'->>'inputFingerprint'
    )
    ON CONFLICT (candidate_id,external_job_id) DO UPDATE
    SET match_score = EXCLUDED.match_score,
        mandatory_requirements_met = EXCLUDED.mandatory_requirements_met,
        explanation = EXCLUDED.explanation,
        model = EXCLUDED.model,
        evaluated_at = EXCLUDED.evaluated_at,
        eligibility_status = EXCLUDED.eligibility_status,
        score_breakdown = EXCLUDED.score_breakdown,
        algorithm_version = EXCLUDED.algorithm_version,
        input_fingerprint = EXCLUDED.input_fingerprint;
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.auto_apply_claim_discovery_provider_request(text,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_claim_discovery_provider_request(text,integer,integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_record_discovery_provider_result(text,boolean,text,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_record_discovery_provider_result(text,boolean,text,integer,integer)
  TO service_role;
REVOKE ALL ON FUNCTION public.auto_apply_upsert_external_matches(uuid,text,jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_upsert_external_matches(uuid,text,jsonb)
  TO service_role;

COMMIT;
