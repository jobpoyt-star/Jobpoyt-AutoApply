BEGIN;

INSERT INTO public.auto_apply_feature_flags (key, enabled, config) VALUES
  ('fixture_discovery', false, '{"environment_allowlist":["development","test"]}'::jsonb),
  ('deterministic_matching', false, '{"algorithm_version":"deterministic-v1"}'::jsonb),
  ('semantic_ai_matching', false, '{"available":false}'::jsonb)
  ON CONFLICT (key) DO UPDATE
  SET enabled = false,
      config = EXCLUDED.config,
      updated_at = now();

INSERT INTO public.auto_apply_platform_registry (
  platform_id, name, platform_enabled, discovery_supported,
  automatic_submission_supported, manual_redirect_supported, integration_status
) VALUES (
  'fixture', 'Synthetic Auto Apply Fixtures', false, false,
  false, false, 'DISABLED'
)
ON CONFLICT (platform_id) DO UPDATE
SET name = EXCLUDED.name,
    platform_enabled = false,
    discovery_supported = false,
    automatic_submission_supported = false,
    manual_redirect_supported = false,
    integration_status = 'DISABLED',
    updated_at = now();

ALTER TABLE public.auto_apply_external_jobs
  ADD COLUMN IF NOT EXISTS country text,
  ADD COLUMN IF NOT EXISTS industry text,
  ADD COLUMN IF NOT EXISTS salary_period text,
  ADD COLUMN IF NOT EXISTS notice_period_max_days integer,
  ADD COLUMN IF NOT EXISTS mandatory_qualifications jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(mandatory_qualifications) = 'array'),
  ADD COLUMN IF NOT EXISTS required_work_authorization jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(required_work_authorization) = 'array');

ALTER TABLE public.auto_apply_job_matches
  ADD COLUMN IF NOT EXISTS eligibility_status text
    CHECK (eligibility_status IN ('ELIGIBLE','INELIGIBLE','REVIEW_REQUIRED','INSUFFICIENT_INFORMATION')),
  ADD COLUMN IF NOT EXISTS score_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(score_breakdown) = 'object'),
  ADD COLUMN IF NOT EXISTS algorithm_version text NOT NULL DEFAULT 'deterministic-v1',
  ADD COLUMN IF NOT EXISTS input_fingerprint text;

REVOKE INSERT, UPDATE, DELETE ON public.auto_apply_external_jobs FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.auto_apply_job_matches FROM authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_upsert_fixture_matches(
  p_candidate_id uuid,
  p_matches jsonb
)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_global_enabled boolean;
  v_fixture_enabled boolean;
  v_matching_enabled boolean;
  v_match jsonb;
  v_job jsonb;
  v_explanation jsonb;
  v_external_job_id uuid;
  v_count integer := 0;
  v_source_job_id text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_candidate_id IS NULL OR p_matches IS NULL OR jsonb_typeof(p_matches) <> 'array' THEN
    RAISE EXCEPTION 'A candidate and at most 50 fixture matches are required';
  END IF;
  IF jsonb_array_length(p_matches) > 50 THEN
    RAISE EXCEPTION 'A candidate and at most 50 fixture matches are required';
  END IF;

  PERFORM public.auto_apply_lock_candidate_data(p_candidate_id);

  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'global_module';
  SELECT enabled INTO v_fixture_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'fixture_discovery';
  SELECT enabled INTO v_matching_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'deterministic_matching';
  IF NOT COALESCE(v_global_enabled,false)
    OR NOT COALESCE(v_fixture_enabled,false)
    OR NOT COALESCE(v_matching_enabled,false)
  THEN
    RAISE EXCEPTION 'Fixture discovery and deterministic matching are disabled';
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
    IF jsonb_typeof(v_match) IS DISTINCT FROM 'object'
      OR jsonb_typeof(v_job) IS DISTINCT FROM 'object'
      OR jsonb_typeof(v_match->'match') IS DISTINCT FROM 'object'
      OR v_job->>'providerId' IS DISTINCT FROM 'fixture'
      OR v_source_job_id IS NULL
      OR v_source_job_id !~ '^fx-[0-9]{3}$'
      OR NULLIF(v_job->>'title','') IS NULL
      OR NULLIF(v_job->>'canonicalFingerprint','') IS NULL
      OR v_job->'sourceProvenance'->>'synthetic' IS DISTINCT FROM 'true'
      OR v_job->>'applicationUrl' IS NOT NULL
      OR v_job->>'canonicalJobUrl' IS NOT NULL
      OR (v_match->'match'->>'eligibilityStatus') NOT IN
        ('ELIGIBLE','INELIGIBLE','REVIEW_REQUIRED','INSUFFICIENT_INFORMATION')
      OR (v_match->'match'->>'matchScore') IS NULL
      OR (v_match->'match'->>'matchScore') !~ '^(100|[0-9]{1,2})$'
    THEN
      RAISE EXCEPTION 'Fixture job or match payload is invalid';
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
      'fixture', v_source_job_id, NULL, v_job->>'canonicalFingerprint',
      'https://fixture.invalid/jobs/' || v_source_job_id, NULL,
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
    SET canonical_fingerprint = EXCLUDED.canonical_fingerprint,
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
REVOKE ALL ON FUNCTION public.auto_apply_upsert_fixture_matches(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_upsert_fixture_matches(uuid,jsonb) TO service_role;

COMMIT;
