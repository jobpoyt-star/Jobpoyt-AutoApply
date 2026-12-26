BEGIN;

ALTER TABLE public.auto_apply_settings
  ADD COLUMN IF NOT EXISTS onboarding_status text NOT NULL DEFAULT 'NOT_STARTED'
    CHECK (onboarding_status IN ('NOT_STARTED','IN_PROGRESS','COMPLETED')),
  ADD COLUMN IF NOT EXISTS onboarding_step integer NOT NULL DEFAULT 0
    CHECK (onboarding_step BETWEEN 0 AND 5),
  ADD COLUMN IF NOT EXISTS onboarding_completed_steps jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(onboarding_completed_steps) = 'array'),
  ADD COLUMN IF NOT EXISTS onboarding_draft jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(onboarding_draft) = 'object'),
  ADD COLUMN IF NOT EXISTS onboarding_updated_at timestamptz;

ALTER TABLE public.auto_apply_candidate_profiles
  ADD COLUMN IF NOT EXISTS profile_data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(profile_data) = 'object');

ALTER TABLE public.auto_apply_consent_history
  DROP CONSTRAINT IF EXISTS auto_apply_consent_history_consent_type_check;
ALTER TABLE public.auto_apply_consent_history
  ADD CONSTRAINT auto_apply_consent_history_consent_type_check
  CHECK (consent_type IN (
    'automatic_application','profile_import','platform_connection','screening_answer','data_processing'
  ));

CREATE TABLE IF NOT EXISTS public.auto_apply_resumes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  object_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL CHECK (content_type IN (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  )),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REPLACED','DELETED')),
  imported_from_legacy boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (object_path LIKE candidate_id::text || '/%')
);
CREATE INDEX IF NOT EXISTS auto_apply_resumes_candidate_status_idx
  ON public.auto_apply_resumes(candidate_id,status,created_at DESC);
ALTER TABLE public.auto_apply_resumes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_apply_resumes FROM anon, authenticated;
GRANT SELECT ON public.auto_apply_resumes TO authenticated;
CREATE POLICY auto_apply_resumes_owner_read ON public.auto_apply_resumes
  FOR SELECT TO authenticated
  USING (candidate_id = auth.uid());

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES (
  'auto-apply-resumes',
  'auto-apply-resumes',
  false,
  2097152,
  ARRAY[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = 2097152,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public.auto_apply_has_data_processing_consent()
RETURNS boolean
LANGUAGE sql
STABLE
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

DROP POLICY IF EXISTS auto_apply_resume_storage_read ON storage.objects;
CREATE POLICY auto_apply_resume_storage_read ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'auto-apply-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.auto_apply_has_dashboard_access()
    AND public.auto_apply_has_data_processing_consent()
  );
DROP POLICY IF EXISTS auto_apply_resume_storage_insert ON storage.objects;
CREATE POLICY auto_apply_resume_storage_insert ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'auto-apply-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.auto_apply_has_dashboard_access()
    AND public.auto_apply_has_data_processing_consent()
  );
DROP POLICY IF EXISTS auto_apply_resume_storage_update ON storage.objects;
CREATE POLICY auto_apply_resume_storage_update ON storage.objects
  FOR UPDATE TO authenticated USING (
    bucket_id = 'auto-apply-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.auto_apply_has_dashboard_access()
    AND public.auto_apply_has_data_processing_consent()
  ) WITH CHECK (
    bucket_id = 'auto-apply-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.auto_apply_has_dashboard_access()
    AND public.auto_apply_has_data_processing_consent()
  );
DROP POLICY IF EXISTS auto_apply_resume_storage_delete ON storage.objects;
CREATE POLICY auto_apply_resume_storage_delete ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'auto-apply-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE OR REPLACE FUNCTION public.auto_apply_save_onboarding_draft(
  p_step integer,
  p_draft jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result public.auto_apply_settings%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF p_step NOT BETWEEN 0 AND 5
    OR p_draft IS NULL
    OR jsonb_typeof(p_draft) <> 'object'
    OR octet_length(p_draft::text) > 65536
  THEN
    RAISE EXCEPTION 'Invalid onboarding draft';
  END IF;
  IF NOT EXISTS (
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
  ) THEN
    RAISE EXCEPTION 'Data-processing consent is required to save an onboarding draft';
  END IF;

  INSERT INTO public.auto_apply_settings (
    candidate_id,onboarding_status,onboarding_step,onboarding_draft,
    onboarding_updated_at,updated_at
  )
  VALUES (
    auth.uid(),'IN_PROGRESS',p_step,p_draft,now(),now()
  )
  ON CONFLICT (candidate_id) DO UPDATE SET
    onboarding_status = CASE
      WHEN public.auto_apply_settings.onboarding_status = 'COMPLETED' THEN 'COMPLETED'
      ELSE 'IN_PROGRESS'
    END,
    onboarding_step = CASE
      WHEN public.auto_apply_settings.onboarding_status = 'COMPLETED'
        THEN public.auto_apply_settings.onboarding_step
      ELSE EXCLUDED.onboarding_step
    END,
    onboarding_draft = EXCLUDED.onboarding_draft,
    onboarding_updated_at = now(),
    updated_at = now()
  RETURNING * INTO v_result;

  RETURN jsonb_build_object(
    'onboarding_status',v_result.onboarding_status,
    'onboarding_step',v_result.onboarding_step,
    'onboarding_completed_steps',v_result.onboarding_completed_steps,
    'onboarding_draft',v_result.onboarding_draft
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_save_onboarding_draft(integer,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_save_onboarding_draft(integer,jsonb) TO authenticated;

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
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF p_consent_type NOT IN ('data_processing','automatic_application','profile_import')
    OR p_consented IS NULL
    OR length(COALESCE(p_text_version,'')) NOT BETWEEN 1 AND 50
  THEN
    RAISE EXCEPTION 'Invalid consent record';
  END IF;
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
    (candidate_id,consent_type,consented,text_version)
  VALUES (auth.uid(),p_consent_type,p_consented,p_text_version)
  RETURNING id INTO v_id;

  IF NOT p_consented AND p_consent_type IN ('data_processing','automatic_application') THEN
    UPDATE public.auto_apply_settings
    SET automation_enabled = false,
        onboarding_status = CASE
          WHEN p_consent_type = 'data_processing' THEN 'NOT_STARTED'
          ELSE onboarding_status
        END,
        onboarding_completed = CASE
          WHEN p_consent_type = 'data_processing' THEN false
          ELSE onboarding_completed
        END,
        onboarding_step = CASE
          WHEN p_consent_type = 'data_processing' THEN 0
          ELSE onboarding_step
        END,
        onboarding_completed_steps = CASE
          WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb
          ELSE onboarding_completed_steps
        END,
        onboarding_draft = CASE
          WHEN p_consent_type = 'data_processing' THEN '{}'::jsonb
          ELSE onboarding_draft
        END,
        preferred_platforms = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE preferred_platforms END,
        preferred_job_titles = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE preferred_job_titles END,
        preferred_skills = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE preferred_skills END,
        preferred_locations = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE preferred_locations END,
        preferred_companies = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE preferred_companies END,
        excluded_companies = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE excluded_companies END,
        preferred_industries = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE preferred_industries END,
        excluded_industries = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE excluded_industries END,
        work_modes = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE work_modes END,
        employment_types = CASE WHEN p_consent_type = 'data_processing' THEN '[]'::jsonb ELSE employment_types END,
        salary_min = CASE WHEN p_consent_type = 'data_processing' THEN NULL ELSE salary_min END,
        salary_max = CASE WHEN p_consent_type = 'data_processing' THEN NULL ELSE salary_max END,
        salary_currency = CASE WHEN p_consent_type = 'data_processing' THEN 'INR' ELSE salary_currency END,
        notice_period = CASE WHEN p_consent_type = 'data_processing' THEN NULL ELSE notice_period END,
        timezone = CASE WHEN p_consent_type = 'data_processing' THEN 'UTC' ELSE timezone END,
        notification_preferences = CASE
          WHEN p_consent_type = 'data_processing' THEN '{"email":false,"in_app":false}'::jsonb
          ELSE notification_preferences
        END,
        updated_at = now()
    WHERE candidate_id = auth.uid();
    IF p_consent_type = 'data_processing' THEN
      DELETE FROM public.auto_apply_candidate_profiles WHERE candidate_id = auth.uid();
      UPDATE public.auto_apply_resumes
      SET status = 'DELETED',updated_at = now()
      WHERE candidate_id = auth.uid() AND status <> 'DELETED';
    END IF;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_record_consent(text,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_record_consent(text,boolean,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_complete_onboarding(
  p_profile jsonb,
  p_preferences jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_profile public.auto_apply_candidate_profiles%ROWTYPE;
  v_preferences jsonb;
  v_profile_data jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF p_profile IS NULL OR jsonb_typeof(p_profile) <> 'object'
    OR octet_length(p_profile::text) > 65536
    OR length(trim(COALESCE(p_profile->>'full_name',''))) NOT BETWEEN 1 AND 160
    OR length(trim(COALESCE(p_profile->>'email',''))) NOT BETWEEN 3 AND 254
    OR length(trim(COALESCE(p_profile->>'phone',''))) NOT BETWEEN 7 AND 40
    OR length(trim(COALESCE(p_profile->>'city',''))) NOT BETWEEN 1 AND 120
    OR length(trim(COALESCE(p_profile->>'country',''))) NOT BETWEEN 1 AND 120
    OR jsonb_typeof(COALESCE(p_profile->'skills','[]'::jsonb)) <> 'array'
    OR p_preferences IS NULL OR jsonb_typeof(p_preferences) <> 'object'
    OR octet_length(p_preferences::text) > 32768
  THEN
    RAISE EXCEPTION 'Complete the required candidate profile and preferences';
  END IF;
  IF NOT EXISTS (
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
  ) THEN
    RAISE EXCEPTION 'Data-processing consent is required to complete onboarding';
  END IF;

  v_profile_data := jsonb_build_object(
    'full_name',trim(p_profile->>'full_name'),
    'email',lower(trim(p_profile->>'email')),
    'phone',trim(p_profile->>'phone'),
    'city',trim(p_profile->>'city'),
    'state',NULLIF(trim(p_profile->>'state'),''),
    'country',trim(p_profile->>'country'),
    'current_designation',NULLIF(trim(p_profile->>'current_designation'),''),
    'current_company',NULLIF(trim(p_profile->>'current_company'),''),
    'professional_summary',NULLIF(trim(p_profile->>'professional_summary'),''),
    'total_experience_years',NULLIF(p_profile->>'total_experience_years','')::numeric,
    'relevant_experience_years',NULLIF(p_profile->>'relevant_experience_years','')::numeric,
    'salary_current',NULLIF(p_profile->>'salary_current','')::integer,
    'salary_expected',NULLIF(p_profile->>'salary_expected','')::integer,
    'notice_period',NULLIF(trim(p_profile->>'notice_period'),''),
    'work_authorization',NULLIF(trim(p_profile->>'work_authorization'),''),
    'willing_to_relocate',COALESCE((p_profile->>'willing_to_relocate')::boolean,false),
    'skills',COALESCE(p_profile->'skills','[]'::jsonb),
    'education',COALESCE(p_profile->'education','[]'::jsonb),
    'employment_history',COALESCE(p_profile->'employment_history','[]'::jsonb),
    'linkedin_url',NULLIF(trim(p_profile->>'linkedin_url'),''),
    'portfolio_url',NULLIF(trim(p_profile->>'portfolio_url'),''),
    'github_url',NULLIF(trim(p_profile->>'github_url'),'')
  );

  INSERT INTO public.auto_apply_candidate_profiles (
    candidate_id,full_name,email,phone,resume_reference,
    professional_summary,skills,education,employment_history,
    total_experience_years,relevant_experience_years,current_designation,
    salary_current,salary_expected,notice_period,work_authorization,
    willing_to_relocate,profile_data,updated_at
  )
  VALUES (
    auth.uid(),
    trim(p_profile->>'full_name'),
    lower(trim(p_profile->>'email')),
    trim(p_profile->>'phone'),
    (SELECT resume.id::text FROM public.auto_apply_resumes resume
     WHERE resume.candidate_id = auth.uid() AND resume.status = 'ACTIVE'
     ORDER BY resume.created_at DESC LIMIT 1),
    NULLIF(trim(p_profile->>'professional_summary'),''),
    COALESCE(p_profile->'skills','[]'::jsonb),
    COALESCE(p_profile->'education','[]'::jsonb),
    COALESCE(p_profile->'employment_history','[]'::jsonb),
    NULLIF(p_profile->>'total_experience_years','')::numeric,
    NULLIF(p_profile->>'relevant_experience_years','')::numeric,
    NULLIF(trim(p_profile->>'current_designation'),''),
    NULLIF(p_profile->>'salary_current','')::integer,
    NULLIF(p_profile->>'salary_expected','')::integer,
    NULLIF(trim(p_profile->>'notice_period'),''),
    NULLIF(trim(p_profile->>'work_authorization'),''),
    COALESCE((p_profile->>'willing_to_relocate')::boolean,false),
    v_profile_data,
    now()
  )
  ON CONFLICT (candidate_id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    email = EXCLUDED.email,
    phone = EXCLUDED.phone,
    professional_summary = EXCLUDED.professional_summary,
    skills = EXCLUDED.skills,
    education = EXCLUDED.education,
    employment_history = EXCLUDED.employment_history,
    total_experience_years = EXCLUDED.total_experience_years,
    relevant_experience_years = EXCLUDED.relevant_experience_years,
    current_designation = EXCLUDED.current_designation,
    salary_current = EXCLUDED.salary_current,
    salary_expected = EXCLUDED.salary_expected,
    notice_period = EXCLUDED.notice_period,
    work_authorization = EXCLUDED.work_authorization,
    willing_to_relocate = EXCLUDED.willing_to_relocate,
    profile_data = EXCLUDED.profile_data,
    updated_at = now()
  RETURNING * INTO v_profile;

  v_preferences := p_preferences || jsonb_build_object(
    'preferred_platforms',COALESCE(p_preferences->'preferred_platforms','[]'::jsonb)
  );
  PERFORM public.auto_apply_save_settings(v_preferences);
  UPDATE public.auto_apply_settings
  SET onboarding_status = 'COMPLETED',
      onboarding_step = 5,
      onboarding_completed_steps = '[0,1,2,3,4,5]'::jsonb,
      onboarding_completed = true,
      onboarding_draft = '{}'::jsonb,
      automation_enabled = false,
      onboarding_updated_at = now(),
      updated_at = now()
  WHERE candidate_id = auth.uid();

  RETURN jsonb_build_object(
    'completed',true,
    'candidate_id',v_profile.candidate_id,
    'automation_enabled',false
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_complete_onboarding(jsonb,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_complete_onboarding(jsonb,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_register_resume(
  p_object_path text,
  p_file_name text,
  p_content_type text,
  p_size_bytes integer,
  p_imported_from_legacy boolean DEFAULT false
)
RETURNS public.auto_apply_resumes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_resume public.auto_apply_resumes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  IF NOT public.auto_apply_has_data_processing_consent() THEN
    RAISE EXCEPTION 'Data-processing consent is required to register a resume';
  END IF;
  IF p_object_path IS NULL
    OR p_object_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]+$')
    OR length(COALESCE(p_file_name,'')) NOT BETWEEN 1 AND 255
    OR p_content_type NOT IN (
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    )
    OR p_size_bytes NOT BETWEEN 1 AND 2097152
    OR NOT EXISTS (
      SELECT 1 FROM storage.objects object
      WHERE object.bucket_id = 'auto-apply-resumes'
        AND object.name = p_object_path
        AND object.owner_id = auth.uid()::text
    )
  THEN
    RAISE EXCEPTION 'Resume file is invalid or not owned by this candidate';
  END IF;

  UPDATE public.auto_apply_resumes
  SET status = 'REPLACED',updated_at = now()
  WHERE candidate_id = auth.uid() AND status = 'ACTIVE';

  INSERT INTO public.auto_apply_resumes
    (candidate_id,object_path,file_name,content_type,size_bytes,imported_from_legacy)
  VALUES
    (auth.uid(),p_object_path,p_file_name,p_content_type,p_size_bytes,COALESCE(p_imported_from_legacy,false))
  RETURNING * INTO v_resume;

  UPDATE public.auto_apply_candidate_profiles
  SET resume_reference = v_resume.id::text,updated_at = now()
  WHERE candidate_id = auth.uid();
  RETURN v_resume;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_register_resume(text,text,text,integer,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_register_resume(text,text,text,integer,boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_delete_resume(p_resume_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_object_path text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.auto_apply_has_dashboard_access() THEN
    RAISE EXCEPTION 'Premium AI Auto Apply access is required';
  END IF;
  SELECT object_path INTO v_object_path
  FROM public.auto_apply_resumes
  WHERE id = p_resume_id
    AND candidate_id = auth.uid()
    AND status IN ('ACTIVE','DELETED')
  FOR UPDATE;
  IF v_object_path IS NULL THEN RAISE EXCEPTION 'Active resume not found'; END IF;

  UPDATE public.auto_apply_resumes
  SET status = 'DELETED',updated_at = now()
  WHERE id = p_resume_id AND candidate_id = auth.uid();

  UPDATE public.auto_apply_candidate_profiles
  SET resume_reference = NULL,updated_at = now()
  WHERE candidate_id = auth.uid() AND resume_reference = p_resume_id::text;
  RETURN v_object_path;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_delete_resume(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_delete_resume(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.auto_apply_purge_deleted_resume(p_resume_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  DELETE FROM public.auto_apply_resumes AS resume
  WHERE resume.id = p_resume_id
    AND resume.candidate_id = auth.uid()
    AND resume.status IN ('DELETED','REPLACED')
    AND NOT EXISTS (
      SELECT 1 FROM storage.objects object
      WHERE object.bucket_id = 'auto-apply-resumes'
        AND object.name = resume.object_path
    );
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted = 1;
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_purge_deleted_resume(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_purge_deleted_resume(uuid) TO authenticated;

COMMIT;
