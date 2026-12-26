BEGIN;

CREATE TABLE IF NOT EXISTS public.auto_apply_feature_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.auto_apply_feature_flags (key, enabled, config) VALUES
  ('global_module', false, '{"allowed_roles":["job_seeker"]}'::jsonb),
  ('candidate_automation', false, '{}'::jsonb),
  ('live_discovery', false, '{}'::jsonb),
  ('live_submission', false, '{}'::jsonb),
  ('background_worker', false, '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.auto_apply_settings (
  candidate_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  automation_enabled boolean NOT NULL DEFAULT false,
  onboarding_completed boolean NOT NULL DEFAULT false,
  minimum_match_score integer NOT NULL DEFAULT 85 CHECK (minimum_match_score BETWEEN 50 AND 100),
  daily_application_limit integer NOT NULL DEFAULT 20 CHECK (daily_application_limit BETWEEN 1 AND 100),
  preferred_platforms jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preferred_platforms) = 'array'),
  preferred_job_titles jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preferred_job_titles) = 'array'),
  preferred_skills jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preferred_skills) = 'array'),
  preferred_locations jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preferred_locations) = 'array'),
  work_modes jsonb NOT NULL DEFAULT '["remote","hybrid","onsite"]'::jsonb CHECK (jsonb_typeof(work_modes) = 'array'),
  employment_types jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(employment_types) = 'array'),
  salary_min integer CHECK (salary_min IS NULL OR salary_min >= 0),
  salary_max integer CHECK (salary_max IS NULL OR salary_max >= 0),
  salary_currency text NOT NULL DEFAULT 'INR'
    CHECK (salary_currency IN ('INR','USD','EUR','GBP','CAD','AUD')),
  notice_period text,
  preferred_companies jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preferred_companies) = 'array'),
  excluded_companies jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(excluded_companies) = 'array'),
  preferred_industries jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(preferred_industries) = 'array'),
  excluded_industries jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(excluded_industries) = 'array'),
  notification_preferences jsonb NOT NULL DEFAULT '{"email":true,"in_app":true}'::jsonb CHECK (jsonb_typeof(notification_preferences) = 'object'),
  timezone text NOT NULL DEFAULT 'UTC',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (salary_max IS NULL OR salary_min IS NULL OR salary_max >= salary_min)
);

CREATE TABLE IF NOT EXISTS public.auto_apply_candidate_profiles (
  candidate_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  email text,
  phone text,
  resume_reference text,
  professional_summary text,
  skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  education jsonb NOT NULL DEFAULT '[]'::jsonb,
  employment_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_experience_years numeric(5,2) CHECK (total_experience_years IS NULL OR total_experience_years >= 0),
  relevant_experience_years numeric(5,2) CHECK (relevant_experience_years IS NULL OR relevant_experience_years >= 0),
  current_designation text,
  salary_current integer,
  salary_expected integer,
  notice_period text,
  work_authorization text,
  willing_to_relocate boolean,
  consent_confirmed boolean NOT NULL DEFAULT false,
  consent_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_consent_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (consent_type IN ('automatic_application','profile_import','platform_connection','screening_answer')),
  consented boolean NOT NULL,
  text_version text NOT NULL,
  source_ip text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_platform_registry (
  platform_id text PRIMARY KEY,
  name text NOT NULL,
  logo_url text,
  platform_enabled boolean NOT NULL DEFAULT false,
  discovery_supported boolean NOT NULL DEFAULT false,
  account_authorization_supported boolean NOT NULL DEFAULT false,
  screening_retrieval_supported boolean NOT NULL DEFAULT false,
  automatic_submission_supported boolean NOT NULL DEFAULT false,
  submission_verification_supported boolean NOT NULL DEFAULT false,
  status_tracking_supported boolean NOT NULL DEFAULT false,
  manual_redirect_supported boolean NOT NULL DEFAULT false,
  integration_status text NOT NULL DEFAULT 'UNVERIFIED'
    CHECK (integration_status IN ('UNVERIFIED','VERIFICATION_REQUIRED','AVAILABLE','TEMPORARILY_DISABLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.auto_apply_platform_registry
  (platform_id, name, platform_enabled, manual_redirect_supported, integration_status)
VALUES
  ('linkedin','LinkedIn',false,false,'VERIFICATION_REQUIRED'),
  ('naukri','Naukri',false,false,'VERIFICATION_REQUIRED'),
  ('indeed','Indeed',false,false,'VERIFICATION_REQUIRED'),
  ('shine','Shine',false,false,'VERIFICATION_REQUIRED'),
  ('glassdoor','Glassdoor',false,false,'VERIFICATION_REQUIRED'),
  ('foundit','foundit',false,false,'VERIFICATION_REQUIRED'),
  ('wellfound','Wellfound',false,false,'VERIFICATION_REQUIRED')
ON CONFLICT (platform_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.auto_apply_platform_connections (
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform_id text NOT NULL REFERENCES public.auto_apply_platform_registry(platform_id),
  status text NOT NULL DEFAULT 'NOT_CONNECTED'
    CHECK (status IN ('NOT_CONNECTED','CONNECTED','AUTHORIZATION_EXPIRED','MANUAL_APPLY_ONLY','INTEGRATION_UNAVAILABLE','TEMPORARILY_DISABLED','DISCONNECTED')),
  authorized_at timestamptz,
  expires_at timestamptz,
  last_sync_at timestamptz,
  enabled boolean NOT NULL DEFAULT false,
  credential_reference text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (candidate_id, platform_id)
);

CREATE TABLE IF NOT EXISTS public.auto_apply_external_job_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_id text NOT NULL REFERENCES public.auto_apply_platform_registry(platform_id),
  source_name text NOT NULL,
  source_url text,
  provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_external_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES public.auto_apply_external_job_sources(id) ON DELETE SET NULL,
  platform_id text NOT NULL REFERENCES public.auto_apply_platform_registry(platform_id),
  platform_job_id text NOT NULL,
  canonical_url text,
  canonical_fingerprint text NOT NULL,
  original_job_url text NOT NULL,
  external_application_url text,
  title text NOT NULL,
  company_name text,
  company_logo_url text,
  description text,
  required_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  preferred_skills jsonb NOT NULL DEFAULT '[]'::jsonb,
  minimum_experience numeric(5,2),
  maximum_experience numeric(5,2),
  location text,
  employment_type text,
  work_mode text,
  salary_min numeric(12,2),
  salary_max numeric(12,2),
  salary_currency text,
  posted_at timestamptz,
  discovered_at timestamptz NOT NULL DEFAULT now(),
  last_verified_at timestamptz,
  expires_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  source_provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (platform_id, platform_job_id)
);

CREATE INDEX IF NOT EXISTS auto_apply_external_jobs_fingerprint_idx ON public.auto_apply_external_jobs(canonical_fingerprint);
CREATE INDEX IF NOT EXISTS auto_apply_external_jobs_active_posted_idx ON public.auto_apply_external_jobs(active, posted_at DESC);

CREATE TABLE IF NOT EXISTS public.auto_apply_job_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  external_job_id uuid NOT NULL REFERENCES public.auto_apply_external_jobs(id) ON DELETE CASCADE,
  match_score integer CHECK (match_score BETWEEN 0 AND 100),
  mandatory_requirements_met boolean,
  explanation jsonb NOT NULL DEFAULT '{}'::jsonb,
  model text,
  evaluated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(candidate_id, external_job_id)
);

CREATE TABLE IF NOT EXISTS public.auto_apply_saved_jobs (
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  external_job_id uuid NOT NULL REFERENCES public.auto_apply_external_jobs(id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(candidate_id, external_job_id)
);

CREATE TABLE IF NOT EXISTS public.auto_apply_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  external_job_id uuid NOT NULL REFERENCES public.auto_apply_external_jobs(id) ON DELETE CASCADE,
  platform_id text NOT NULL REFERENCES public.auto_apply_platform_registry(platform_id),
  canonical_job_fingerprint text NOT NULL,
  status text NOT NULL DEFAULT 'DISCOVERED',
  idempotency_key text NOT NULL,
  submission_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(candidate_id, external_job_id),
  UNIQUE(candidate_id, canonical_job_fingerprint),
  UNIQUE(idempotency_key),
  CHECK (status IN (
    'DISCOVERED','MATCHED','NOT_ELIGIBLE','QUEUED','PROCESSING',
    'SCREENING_PENDING','MISSING_DETAILS','AUTHORIZATION_REQUIRED',
    'MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED','SUBMITTED',
    'VERIFICATION_REQUIRED','FAILED','SKIPPED','EXPIRED',
    'INTERVIEW_SCHEDULED','REJECTED','WITHDRAWN','CANCELLED'
  ))
);

CREATE TABLE IF NOT EXISTS public.auto_apply_application_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  application_id uuid NOT NULL REFERENCES public.auto_apply_applications(id) ON DELETE CASCADE,
  previous_status text,
  new_status text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('candidate','worker','system','admin')),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text,
  correlation_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_screening_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  external_job_id uuid NOT NULL REFERENCES public.auto_apply_external_jobs(id) ON DELETE CASCADE,
  question_key text,
  question_text text NOT NULL,
  answer_type text,
  required boolean NOT NULL DEFAULT false,
  sensitive boolean NOT NULL DEFAULT false,
  source_provenance jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_screening_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id uuid REFERENCES public.auto_apply_screening_questions(id) ON DELETE CASCADE,
  answer_text text NOT NULL,
  sensitive_confirmed boolean NOT NULL DEFAULT false,
  reusable boolean NOT NULL DEFAULT false,
  provenance text,
  candidate_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_pending_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  application_id uuid REFERENCES public.auto_apply_applications(id) ON DELETE CASCADE,
  action_type text NOT NULL CHECK (action_type IN (
    'MISSING_DETAILS','SCREENING_QUESTION','DOCUMENT_REQUIRED','AUTHORIZATION_REQUIRED',
    'CANDIDATE_CONFIRMATION','MANUAL_APPLICATION','EXTERNAL_REDIRECT',
    'VERIFICATION_REQUIRED'
  )),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','SKIPPED','EXPIRED')),
  priority integer NOT NULL DEFAULT 100 CHECK (priority BETWEEN 1 AND 1000),
  reason text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operation_type text NOT NULL CHECK (operation_type IN ('DISCOVER','MATCH','SUBMIT','VERIFY','NOTIFY','EXPIRE','SUSPEND')),
  candidate_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  platform_id text REFERENCES public.auto_apply_platform_registry(platform_id),
  application_id uuid REFERENCES public.auto_apply_applications(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','LEASED','PROCESSING','RETRY','DEAD_LETTER','SUCCEEDED','CANCELLED')),
  priority integer NOT NULL DEFAULT 100,
  scheduled_at timestamptz NOT NULL DEFAULT now(),
  attempt_count integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  retry_at timestamptz,
  worker_id text,
  lease_expires_at timestamptz,
  error_category text,
  sanitized_error text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_failed_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id uuid NOT NULL UNIQUE REFERENCES public.auto_apply_queue(id) ON DELETE CASCADE,
  error_category text,
  sanitized_error text,
  payload_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  failed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_daily_usage (
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  timezone text NOT NULL,
  limit_snapshot integer NOT NULL CHECK (limit_snapshot BETWEEN 1 AND 100),
  reserved_count integer NOT NULL DEFAULT 0,
  submitted_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(candidate_id, usage_date)
);

CREATE TABLE IF NOT EXISTS public.auto_apply_worker_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  worker_name text NOT NULL,
  worker_id text,
  status text NOT NULL CHECK (status IN ('STARTED','SUCCEEDED','FAILED','STOPPED')),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  operation_count integer NOT NULL DEFAULT 0,
  sanitized_summary jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.auto_apply_activity_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  candidate_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  actor_type text NOT NULL CHECK (actor_type IN ('candidate','worker','system','admin')),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.auto_apply_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.auto_apply_feature_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_candidate_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_consent_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_platform_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_platform_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_external_job_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_external_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_job_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_saved_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_application_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_screening_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_screening_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_pending_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_failed_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_daily_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_worker_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auto_apply_notifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.auto_apply_feature_flags,
  public.auto_apply_settings,
  public.auto_apply_candidate_profiles,
  public.auto_apply_consent_history,
  public.auto_apply_platform_registry,
  public.auto_apply_platform_connections,
  public.auto_apply_external_job_sources,
  public.auto_apply_external_jobs,
  public.auto_apply_job_matches,
  public.auto_apply_saved_jobs,
  public.auto_apply_applications,
  public.auto_apply_application_status_history,
  public.auto_apply_screening_questions,
  public.auto_apply_screening_answers,
  public.auto_apply_pending_actions,
  public.auto_apply_queue,
  public.auto_apply_failed_jobs,
  public.auto_apply_daily_usage,
  public.auto_apply_worker_runs,
  public.auto_apply_activity_logs,
  public.auto_apply_notifications
FROM anon, authenticated;
GRANT SELECT ON public.auto_apply_feature_flags, public.auto_apply_platform_registry,
  public.auto_apply_external_jobs, public.auto_apply_saved_jobs,
  public.auto_apply_job_matches TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.auto_apply_feature_flags,
  public.auto_apply_platform_registry TO authenticated;
GRANT SELECT ON public.auto_apply_settings,
  public.auto_apply_pending_actions,
  public.auto_apply_notifications TO authenticated;
GRANT SELECT ON public.auto_apply_candidate_profiles,
  public.auto_apply_consent_history TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.auto_apply_screening_answers,
  public.auto_apply_saved_jobs TO authenticated;
GRANT SELECT ON public.auto_apply_applications,
  public.auto_apply_application_status_history,
  public.auto_apply_screening_questions,
  public.auto_apply_activity_logs TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;
REVOKE ALL ON FUNCTION public.auto_apply_is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_is_admin() TO authenticated;

DROP POLICY IF EXISTS auto_apply_feature_flags_read ON public.auto_apply_feature_flags;
CREATE POLICY auto_apply_feature_flags_read ON public.auto_apply_feature_flags
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS auto_apply_feature_flags_admin ON public.auto_apply_feature_flags;
CREATE POLICY auto_apply_feature_flags_admin ON public.auto_apply_feature_flags
  FOR ALL TO authenticated USING (public.auto_apply_is_admin()) WITH CHECK (public.auto_apply_is_admin());

DROP POLICY IF EXISTS auto_apply_platform_registry_read ON public.auto_apply_platform_registry;
CREATE POLICY auto_apply_platform_registry_read ON public.auto_apply_platform_registry
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS auto_apply_settings_owner ON public.auto_apply_settings;
CREATE POLICY auto_apply_settings_owner ON public.auto_apply_settings
  FOR ALL TO authenticated USING (candidate_id = auth.uid()) WITH CHECK (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_candidate_profile_owner ON public.auto_apply_candidate_profiles;
CREATE POLICY auto_apply_candidate_profile_owner ON public.auto_apply_candidate_profiles
  FOR ALL TO authenticated USING (candidate_id = auth.uid()) WITH CHECK (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_consent_owner_read ON public.auto_apply_consent_history;
CREATE POLICY auto_apply_consent_owner_read ON public.auto_apply_consent_history
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_consent_owner_insert ON public.auto_apply_consent_history;
CREATE POLICY auto_apply_consent_owner_insert ON public.auto_apply_consent_history
  FOR INSERT TO authenticated WITH CHECK (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_platform_connections_owner ON public.auto_apply_platform_connections;
CREATE POLICY auto_apply_platform_connections_owner ON public.auto_apply_platform_connections
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_saved_jobs_owner ON public.auto_apply_saved_jobs;
CREATE POLICY auto_apply_saved_jobs_owner ON public.auto_apply_saved_jobs
  FOR ALL TO authenticated USING (candidate_id = auth.uid()) WITH CHECK (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_screening_answers_owner ON public.auto_apply_screening_answers;
CREATE POLICY auto_apply_screening_answers_owner ON public.auto_apply_screening_answers
  FOR ALL TO authenticated USING (candidate_id = auth.uid()) WITH CHECK (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_pending_actions_owner_read ON public.auto_apply_pending_actions;
CREATE POLICY auto_apply_pending_actions_owner_read ON public.auto_apply_pending_actions
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_notifications_owner_read ON public.auto_apply_notifications;
CREATE POLICY auto_apply_notifications_owner_read ON public.auto_apply_notifications
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_applications_owner_read ON public.auto_apply_applications;
CREATE POLICY auto_apply_applications_owner_read ON public.auto_apply_applications
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_status_history_owner_read ON public.auto_apply_application_status_history;
CREATE POLICY auto_apply_status_history_owner_read ON public.auto_apply_application_status_history
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.auto_apply_applications application
    WHERE application.id = application_id AND application.candidate_id = auth.uid()
  ));
DROP POLICY IF EXISTS auto_apply_screening_questions_read ON public.auto_apply_screening_questions;
CREATE POLICY auto_apply_screening_questions_read ON public.auto_apply_screening_questions
  FOR SELECT TO authenticated USING (EXISTS (
    SELECT 1 FROM public.auto_apply_applications application
    WHERE application.external_job_id = auto_apply_screening_questions.external_job_id
      AND application.candidate_id = auth.uid()
  ));
DROP POLICY IF EXISTS auto_apply_activity_owner_read ON public.auto_apply_activity_logs;
CREATE POLICY auto_apply_activity_owner_read ON public.auto_apply_activity_logs
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_match_owner_read ON public.auto_apply_job_matches;
CREATE POLICY auto_apply_match_owner_read ON public.auto_apply_job_matches
  FOR SELECT TO authenticated USING (candidate_id = auth.uid());
DROP POLICY IF EXISTS auto_apply_external_jobs_read ON public.auto_apply_external_jobs;
CREATE POLICY auto_apply_external_jobs_read ON public.auto_apply_external_jobs
  FOR SELECT TO authenticated USING (active = true);
DROP POLICY IF EXISTS auto_apply_platform_registry_admin ON public.auto_apply_platform_registry;
CREATE POLICY auto_apply_platform_registry_admin ON public.auto_apply_platform_registry
  FOR ALL TO authenticated USING (public.auto_apply_is_admin()) WITH CHECK (public.auto_apply_is_admin());

CREATE OR REPLACE FUNCTION public.auto_apply_entitlement()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.profiles%ROWTYPE;
  v_subscription public.subscriptions%ROWTYPE;
  v_global_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('dashboard_access', false, 'reason', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.role <> 'job_seeker' OR v_profile.career_stage IS DISTINCT FROM 'experienced' THEN
    RETURN jsonb_build_object('dashboard_access', false, 'reason', 'INELIGIBLE_CANDIDATE');
  END IF;

  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'global_module';
  IF COALESCE(v_global_enabled, false) = false THEN
    RETURN jsonb_build_object('dashboard_access', false, 'reason', 'FEATURE_DISABLED');
  END IF;

  SELECT * INTO v_subscription
  FROM public.subscriptions
  WHERE user_id = auth.uid()
    AND (
      (
        audience = 'candidate'
        AND (
          lower(COALESCE(plan, '')) IN ('premium','pro','enterprise')
          OR EXISTS (
            SELECT 1
            FROM public.subscription_plan_prices plan_price
            WHERE plan_price.plan_id = public.subscriptions.plan
              AND plan_price.audience = 'candidate'
          )
        )
      )
      OR (
        audience IS NULL
        AND lower(COALESCE(plan, '')) IN ('premium','pro','enterprise')
        AND NOT EXISTS (
        SELECT 1 FROM public.subscriptions legacy_other
        WHERE legacy_other.user_id = auth.uid()
          AND legacy_other.audience IS NOT NULL
        )
      )
    )
  ORDER BY (status = 'active' AND end_date > now()) DESC, end_date DESC NULLS LAST
  LIMIT 1;

  IF NOT FOUND
    OR v_subscription.status <> 'active'
    OR v_subscription.end_date IS NULL
    OR v_subscription.end_date <= now()
    OR lower(COALESCE(v_subscription.plan, '')) NOT IN
      ('premium','pro','enterprise','premium_monthly','premium_3_month')
  THEN
    RETURN jsonb_build_object('dashboard_access', false, 'reason', 'PREMIUM_REQUIRED');
  END IF;

  RETURN jsonb_build_object(
    'dashboard_access', true,
    'reason', 'AUTHORIZED',
    'plan', v_subscription.plan,
    'end_date', v_subscription.end_date
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_entitlement() TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_has_dashboard_access()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(
    (public.auto_apply_entitlement()->>'dashboard_access')::boolean,
    false
  );
$$;
REVOKE ALL ON FUNCTION public.auto_apply_has_dashboard_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_has_dashboard_access() TO authenticated;

DROP POLICY IF EXISTS auto_apply_feature_flags_read ON public.auto_apply_feature_flags;
CREATE POLICY auto_apply_feature_flags_read ON public.auto_apply_feature_flags
  FOR SELECT TO authenticated
  USING (public.auto_apply_has_dashboard_access() OR public.auto_apply_is_admin());
DROP POLICY IF EXISTS auto_apply_platform_registry_read ON public.auto_apply_platform_registry;
CREATE POLICY auto_apply_platform_registry_read ON public.auto_apply_platform_registry
  FOR SELECT TO authenticated
  USING (public.auto_apply_has_dashboard_access() OR public.auto_apply_is_admin());
DROP POLICY IF EXISTS auto_apply_settings_owner ON public.auto_apply_settings;
CREATE POLICY auto_apply_settings_owner ON public.auto_apply_settings
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_candidate_profile_owner ON public.auto_apply_candidate_profiles;
CREATE POLICY auto_apply_candidate_profile_owner ON public.auto_apply_candidate_profiles
  FOR ALL TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access())
  WITH CHECK (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_consent_owner_read ON public.auto_apply_consent_history;
DROP POLICY IF EXISTS auto_apply_consent_owner_insert ON public.auto_apply_consent_history;
CREATE POLICY auto_apply_consent_owner_read ON public.auto_apply_consent_history
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_platform_connections_owner ON public.auto_apply_platform_connections;
CREATE POLICY auto_apply_platform_connections_owner ON public.auto_apply_platform_connections
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_saved_jobs_owner ON public.auto_apply_saved_jobs;
CREATE POLICY auto_apply_saved_jobs_owner ON public.auto_apply_saved_jobs
  FOR ALL TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access())
  WITH CHECK (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_screening_answers_owner ON public.auto_apply_screening_answers;
CREATE POLICY auto_apply_screening_answers_owner ON public.auto_apply_screening_answers
  FOR ALL TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access())
  WITH CHECK (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_pending_actions_owner_read ON public.auto_apply_pending_actions;
CREATE POLICY auto_apply_pending_actions_owner_read ON public.auto_apply_pending_actions
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_notifications_owner_read ON public.auto_apply_notifications;
CREATE POLICY auto_apply_notifications_owner_read ON public.auto_apply_notifications
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_applications_owner_read ON public.auto_apply_applications;
CREATE POLICY auto_apply_applications_owner_read ON public.auto_apply_applications
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_status_history_owner_read ON public.auto_apply_application_status_history;
CREATE POLICY auto_apply_status_history_owner_read ON public.auto_apply_application_status_history
  FOR SELECT TO authenticated USING (
    public.auto_apply_has_dashboard_access()
    AND EXISTS (
      SELECT 1 FROM public.auto_apply_applications application
      WHERE application.id = application_id AND application.candidate_id = auth.uid()
    )
  );
DROP POLICY IF EXISTS auto_apply_screening_questions_read ON public.auto_apply_screening_questions;
CREATE POLICY auto_apply_screening_questions_read ON public.auto_apply_screening_questions
  FOR SELECT TO authenticated USING (
    public.auto_apply_has_dashboard_access()
    AND EXISTS (
      SELECT 1 FROM public.auto_apply_applications application
      WHERE application.external_job_id = auto_apply_screening_questions.external_job_id
        AND application.candidate_id = auth.uid()
    )
  );
DROP POLICY IF EXISTS auto_apply_activity_owner_read ON public.auto_apply_activity_logs;
CREATE POLICY auto_apply_activity_owner_read ON public.auto_apply_activity_logs
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_match_owner_read ON public.auto_apply_job_matches;
CREATE POLICY auto_apply_match_owner_read ON public.auto_apply_job_matches
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid() AND public.auto_apply_has_dashboard_access());
DROP POLICY IF EXISTS auto_apply_external_jobs_read ON public.auto_apply_external_jobs;
CREATE POLICY auto_apply_external_jobs_read ON public.auto_apply_external_jobs
  FOR SELECT TO authenticated
  USING (active = true AND public.auto_apply_has_dashboard_access());

CREATE OR REPLACE FUNCTION public.auto_apply_save_settings(p_settings jsonb)
RETURNS public.auto_apply_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_entitlement jsonb;
  v_result public.auto_apply_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  v_entitlement := public.auto_apply_entitlement();
  IF COALESCE((v_entitlement->>'dashboard_access')::boolean, false) = false THEN
    RAISE EXCEPTION 'Premium dashboard access is not authorized';
  END IF;

  IF COALESCE((p_settings->>'minimum_match_score')::integer, 85) NOT BETWEEN 50 AND 100 THEN
    RAISE EXCEPTION 'Minimum matching score must be between 50 and 100';
  END IF;
  IF COALESCE((p_settings->>'daily_application_limit')::integer, 20) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Daily application limit must be between 1 and 100';
  END IF;

  INSERT INTO public.auto_apply_settings (
    candidate_id, minimum_match_score, daily_application_limit,
    preferred_platforms, preferred_job_titles, preferred_skills,
    preferred_locations, work_modes, employment_types,
    salary_min, salary_max, salary_currency, notice_period, preferred_companies,
    excluded_companies, preferred_industries, excluded_industries,
    notification_preferences, timezone, updated_at
  ) VALUES (
    auth.uid(),
    COALESCE((p_settings->>'minimum_match_score')::integer, 85),
    COALESCE((p_settings->>'daily_application_limit')::integer, 20),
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
    COALESCE(p_settings->'preferred_industries','[]'::jsonb),
    COALESCE(p_settings->'excluded_industries','[]'::jsonb),
    COALESCE(p_settings->'notification_preferences','{"email":true,"in_app":true}'::jsonb),
    COALESCE(NULLIF(p_settings->>'timezone',''),'UTC'),
    now()
  )
  ON CONFLICT (candidate_id) DO UPDATE SET
    minimum_match_score = EXCLUDED.minimum_match_score,
    daily_application_limit = EXCLUDED.daily_application_limit,
    preferred_platforms = EXCLUDED.preferred_platforms,
    preferred_job_titles = EXCLUDED.preferred_job_titles,
    preferred_skills = EXCLUDED.preferred_skills,
    preferred_locations = EXCLUDED.preferred_locations,
    work_modes = EXCLUDED.work_modes,
    employment_types = EXCLUDED.employment_types,
    salary_min = EXCLUDED.salary_min,
    salary_max = EXCLUDED.salary_max,
    salary_currency = EXCLUDED.salary_currency,
    notice_period = EXCLUDED.notice_period,
    preferred_companies = EXCLUDED.preferred_companies,
    excluded_companies = EXCLUDED.excluded_companies,
    preferred_industries = EXCLUDED.preferred_industries,
    excluded_industries = EXCLUDED.excluded_industries,
    notification_preferences = EXCLUDED.notification_preferences,
    timezone = EXCLUDED.timezone,
    updated_at = now()
  RETURNING * INTO v_result;

  RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_save_settings(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_save_settings(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_dashboard_stats()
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
  RETURN jsonb_build_object(
    'discovered_jobs', 0,
    'matched_jobs', (SELECT count(*) FROM public.auto_apply_job_matches WHERE candidate_id = auth.uid()),
    'applications_submitted', (SELECT count(*) FROM public.auto_apply_applications WHERE candidate_id = auth.uid() AND status = 'SUBMITTED'),
    'pending_actions', (SELECT count(*) FROM public.auto_apply_pending_actions WHERE candidate_id = auth.uid() AND status IN ('OPEN','IN_PROGRESS')),
    'manual_apply_required', (SELECT count(*) FROM public.auto_apply_applications WHERE candidate_id = auth.uid() AND status IN ('MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED')),
    'failed_applications', (SELECT count(*) FROM public.auto_apply_applications WHERE candidate_id = auth.uid() AND status = 'FAILED')
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_dashboard_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_dashboard_stats() TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_transition_application(
  p_application_id uuid,
  p_new_status text,
  p_reason text DEFAULT NULL,
  p_correlation_id text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_application public.auto_apply_applications%ROWTYPE;
  v_valid boolean;
  v_quota_result jsonb;
BEGIN
  IF auth.role() <> 'service_role' AND NOT COALESCE(public.auto_apply_is_admin(), false) THEN
    RAISE EXCEPTION 'Only trusted backend or administrator operations may transition applications';
  END IF;
  SELECT * INTO v_application FROM public.auto_apply_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found'; END IF;

  v_valid := CASE v_application.status
    WHEN 'DISCOVERED' THEN p_new_status IN ('MATCHED','NOT_ELIGIBLE','EXPIRED','SKIPPED','CANCELLED')
    WHEN 'MATCHED' THEN p_new_status IN ('QUEUED','NOT_ELIGIBLE','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'QUEUED' THEN p_new_status IN ('PROCESSING','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'PROCESSING' THEN p_new_status IN ('SCREENING_PENDING','MISSING_DETAILS','AUTHORIZATION_REQUIRED','MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED','SUBMITTED','VERIFICATION_REQUIRED','FAILED','CANCELLED')
    WHEN 'SCREENING_PENDING' THEN p_new_status IN ('QUEUED','PROCESSING','MISSING_DETAILS','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'MISSING_DETAILS' THEN p_new_status IN ('QUEUED','SCREENING_PENDING','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'AUTHORIZATION_REQUIRED' THEN p_new_status IN ('QUEUED','PROCESSING','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'MANUAL_APPLY_REQUIRED' THEN p_new_status IN ('VERIFICATION_REQUIRED','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'REDIRECT_REQUIRED' THEN p_new_status IN ('VERIFICATION_REQUIRED','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'VERIFICATION_REQUIRED' THEN p_new_status IN ('SUBMITTED','FAILED','EXPIRED','CANCELLED')
    WHEN 'FAILED' THEN p_new_status IN ('QUEUED','VERIFICATION_REQUIRED','SKIPPED','EXPIRED','CANCELLED')
    WHEN 'SUBMITTED' THEN p_new_status IN ('INTERVIEW_SCHEDULED','REJECTED','WITHDRAWN','EXPIRED','CANCELLED')
    ELSE p_new_status IN ('CANCELLED','EXPIRED')
  END;
  IF NOT v_valid THEN RAISE EXCEPTION 'Invalid application state transition: % -> %', v_application.status, p_new_status; END IF;

  IF p_new_status = 'SUBMITTED' THEN
    IF auth.role() <> 'service_role'
      OR COALESCE(p_metadata->>'confirmation_status','') <> 'confirmed'
      OR COALESCE(p_metadata->>'verification_method','') NOT IN ('platform_confirmation','verified_receipt')
      OR NULLIF(p_metadata->>'evidence_reference','') IS NULL
      OR COALESCE(p_metadata->>'submission_origin','') NOT IN ('automation','manual')
      OR (
        p_metadata->>'submission_origin' = 'manual'
        AND v_application.status <> 'VERIFICATION_REQUIRED'
      )
    THEN
      RAISE EXCEPTION 'Submission requires trusted confirmation evidence';
    END IF;
    IF p_metadata->>'submission_origin' = 'automation' THEN
      v_quota_result := public.auto_apply_settle_daily_quota(p_application_id,'SUBMITTED');
      IF v_quota_result->>'status' <> 'CONSUMED' THEN
        RAISE EXCEPTION 'Confirmed automated submission requires a reserved quota';
      END IF;
    END IF;
  ELSIF p_new_status = 'FAILED'
    AND auth.role() = 'service_role'
    AND p_metadata->>'submission_origin' = 'automation'
    AND p_metadata->>'submission_outcome' = 'confirmed_failure'
  THEN
    v_quota_result := public.auto_apply_settle_daily_quota(p_application_id,'FAILED');
    IF v_quota_result->>'status' <> 'RELEASED' THEN
      RAISE EXCEPTION 'Confirmed failed submission requires a reserved quota';
    END IF;
  END IF;

  UPDATE public.auto_apply_applications SET status = p_new_status, updated_at = now(),
    submission_confirmed_at = CASE WHEN p_new_status = 'SUBMITTED' THEN now() ELSE submission_confirmed_at END
  WHERE id = p_application_id;
  INSERT INTO public.auto_apply_application_status_history
    (application_id,previous_status,new_status,actor_type,actor_id,reason,correlation_id,metadata)
  VALUES
    (p_application_id,v_application.status,p_new_status,
     CASE WHEN auth.role() = 'service_role' THEN 'worker' ELSE 'admin' END,
     auth.uid(),left(COALESCE(p_reason,''),2000),p_correlation_id,COALESCE(p_metadata,'{}'::jsonb));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_transition_application(uuid,text,text,text,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_transition_application(uuid,text,text,text,jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_transition_application(uuid,text,text,text,jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_worker_candidate_eligible(
  p_candidate_id uuid,
  p_operation_type text,
  p_platform_id text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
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
    SELECT 1
    FROM public.profiles profile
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

  IF p_operation_type IN ('DISCOVER','MATCH','SUBMIT') THEN
    IF NOT COALESCE(v_automation_enabled,false) THEN RETURN false; END IF;
  END IF;

  IF p_operation_type = 'SUBMIT' THEN
    IF NOT EXISTS (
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
  END IF;

  IF p_operation_type = 'DISCOVER' AND NOT COALESCE(v_live_discovery,false) THEN RETURN false; END IF;
  IF p_operation_type = 'SUBMIT' AND NOT COALESCE(v_live_submission,false) THEN RETURN false; END IF;

  IF p_operation_type IN ('DISCOVER','SUBMIT') THEN
    IF p_platform_id IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.auto_apply_platform_registry platform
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
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  SELECT enabled INTO v_worker_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'background_worker';
  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags WHERE key = 'global_module';
  IF NOT COALESCE(v_worker_enabled, false) OR NOT COALESCE(v_global_enabled,false) THEN
    RETURN;
  END IF;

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
        OR public.auto_apply_worker_candidate_eligible(
          queue.candidate_id,queue.operation_type,queue.platform_id
        )
      )
    ORDER BY queue.priority ASC, queue.scheduled_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT GREATEST(1, LEAST(COALESCE(p_limit,10),100))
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

CREATE TABLE IF NOT EXISTS public.auto_apply_quota_reservations (
  application_id uuid PRIMARY KEY REFERENCES public.auto_apply_applications(id) ON DELETE CASCADE,
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('RESERVED','CONSUMED','RELEASED','UNCERTAIN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz
);
ALTER TABLE public.auto_apply_quota_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_apply_quota_reservations FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_reserve_daily_quota(
  p_candidate_id uuid,
  p_application_id uuid,
  p_usage_date date DEFAULT (now()::date),
  p_timezone text DEFAULT 'UTC'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_settings public.auto_apply_settings%ROWTYPE;
  v_usage public.auto_apply_daily_usage%ROWTYPE;
  v_reservation public.auto_apply_quota_reservations%ROWTYPE;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_application_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.auto_apply_applications application
    WHERE application.id = p_application_id
      AND application.candidate_id = p_candidate_id
      AND application.status IN ('QUEUED','PROCESSING')
      AND public.auto_apply_worker_candidate_eligible(
        p_candidate_id,'SUBMIT',application.platform_id
      )
  ) THEN
    RETURN jsonb_build_object('allowed',false,'reason','AUTOMATION_NOT_ELIGIBLE');
  END IF;
  SELECT * INTO v_settings
  FROM public.auto_apply_settings
  WHERE candidate_id = p_candidate_id
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('allowed',false,'reason','SETTINGS_NOT_FOUND'); END IF;
  IF v_settings.onboarding_completed = false
    OR v_settings.automation_enabled = false
  THEN
    RETURN jsonb_build_object('allowed',false,'reason','AUTOMATION_NOT_ELIGIBLE');
  END IF;

  SELECT * INTO v_reservation
  FROM public.auto_apply_quota_reservations
  WHERE application_id = p_application_id
  FOR UPDATE;
  IF FOUND THEN
    RETURN jsonb_build_object(
      'allowed',v_reservation.status = 'RESERVED',
      'reason',CASE WHEN v_reservation.status = 'RESERVED' THEN 'ALREADY_RESERVED' ELSE 'RESERVATION_SETTLED' END,
      'status',v_reservation.status
    );
  END IF;

  INSERT INTO public.auto_apply_daily_usage
    (candidate_id, usage_date, timezone, limit_snapshot)
  VALUES
    (p_candidate_id,p_usage_date,COALESCE(p_timezone,v_settings.timezone,'UTC'),v_settings.daily_application_limit)
  ON CONFLICT (candidate_id,usage_date) DO UPDATE
  SET timezone = EXCLUDED.timezone,
      limit_snapshot = v_settings.daily_application_limit,
      updated_at = now()
  RETURNING * INTO v_usage;

  IF v_usage.reserved_count + v_usage.submitted_count >= v_usage.limit_snapshot THEN
    RETURN jsonb_build_object('allowed',false,'reason','DAILY_LIMIT_REACHED');
  END IF;

  INSERT INTO public.auto_apply_quota_reservations
    (application_id,candidate_id,usage_date,status)
  VALUES (p_application_id,p_candidate_id,p_usage_date,'RESERVED')
  ON CONFLICT (application_id) DO NOTHING;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('allowed',false,'reason','QUOTA_ALREADY_RESERVED');
  END IF;

  UPDATE public.auto_apply_daily_usage
  SET reserved_count = reserved_count + 1, updated_at = now()
  WHERE candidate_id = p_candidate_id AND usage_date = p_usage_date
  RETURNING * INTO v_usage;
  RETURN jsonb_build_object('allowed',true,'reserved_count',v_usage.reserved_count,'submitted_count',v_usage.submitted_count);
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_reserve_daily_quota(uuid,uuid,date,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_reserve_daily_quota(uuid,uuid,date,text) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_settle_daily_quota(
  p_application_id uuid,
  p_outcome text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_reservation public.auto_apply_quota_reservations%ROWTYPE;
  v_next_status text;
  v_usage_rows integer;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'Service role is required';
  END IF;
  IF p_outcome NOT IN ('SUBMITTED','FAILED','UNCERTAIN') THEN
    RAISE EXCEPTION 'Invalid quota outcome';
  END IF;

  SELECT * INTO v_reservation
  FROM public.auto_apply_quota_reservations
  WHERE application_id = p_application_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('settled',false,'reason','RESERVATION_NOT_FOUND');
  END IF;
  IF v_reservation.status IN ('CONSUMED','RELEASED')
    OR (v_reservation.status = 'UNCERTAIN' AND p_outcome = 'UNCERTAIN')
  THEN
    RETURN jsonb_build_object('settled',true,'status',v_reservation.status);
  END IF;

  v_next_status := CASE p_outcome
    WHEN 'SUBMITTED' THEN 'CONSUMED'
    WHEN 'FAILED' THEN 'RELEASED'
    ELSE 'UNCERTAIN'
  END;

  IF p_outcome IN ('SUBMITTED','FAILED') THEN
    UPDATE public.auto_apply_daily_usage
    SET reserved_count = greatest(0,reserved_count - 1),
        submitted_count = submitted_count + CASE WHEN p_outcome = 'SUBMITTED' THEN 1 ELSE 0 END,
        failed_count = failed_count + CASE WHEN p_outcome = 'FAILED' THEN 1 ELSE 0 END,
        updated_at = now()
    WHERE candidate_id = v_reservation.candidate_id
      AND usage_date = v_reservation.usage_date;
    GET DIAGNOSTICS v_usage_rows = ROW_COUNT;
    IF v_usage_rows <> 1 THEN
      RAISE EXCEPTION 'Quota usage row is missing for the application reservation';
    END IF;
  END IF;

  UPDATE public.auto_apply_quota_reservations
  SET status = v_next_status, settled_at = now()
  WHERE application_id = p_application_id;
  RETURN jsonb_build_object('settled',true,'status',v_next_status);
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_settle_daily_quota(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_settle_daily_quota(uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_recover_stale_queue()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_recovered integer;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'Service role is required'; END IF;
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

  INSERT INTO public.auto_apply_pending_actions
    (candidate_id,application_id,action_type,priority,reason,details)
  SELECT application.candidate_id,application.id,'VERIFICATION_REQUIRED',1,
    'Submission result is uncertain; verify the application manually',
    '{"source":"stale_submission_lease"}'::jsonb
  FROM public.auto_apply_applications application
  JOIN public.auto_apply_queue queue ON queue.application_id = application.id
  WHERE queue.operation_type = 'SUBMIT'
    AND queue.status = 'DEAD_LETTER'
    AND queue.error_category = 'SUBMISSION_UNCERTAIN'
    AND application.status = 'VERIFICATION_REQUIRED'
    AND NOT EXISTS (
      SELECT 1 FROM public.auto_apply_pending_actions action
      WHERE action.application_id = application.id
        AND action.action_type = 'VERIFICATION_REQUIRED'
        AND action.status IN ('OPEN','IN_PROGRESS')
    );

  INSERT INTO public.auto_apply_failed_jobs(queue_id,error_category,sanitized_error,payload_summary)
  SELECT id,error_category,COALESCE(sanitized_error,'Worker lease expired without completion'),
    jsonb_build_object('reason',CASE WHEN error_category = 'SUBMISSION_UNCERTAIN' THEN 'submission verification required' ELSE 'stale lease' END)
  FROM public.auto_apply_queue
  WHERE status = 'DEAD_LETTER'
  ON CONFLICT (queue_id) DO NOTHING;
  RETURN v_recovered;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_recover_stale_queue() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auto_apply_recover_stale_queue() TO service_role;

COMMIT;
