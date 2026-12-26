BEGIN;

CREATE TABLE public.auto_apply_test_candidate_allowlist (
  candidate_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(trim(reason)) BETWEEN 1 AND 500),
  CONSTRAINT auto_apply_test_candidate_allowlist_expiry_check
    CHECK (expires_at > granted_at)
);

ALTER TABLE public.auto_apply_test_candidate_allowlist ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_apply_test_candidate_allowlist FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auto_apply_test_candidate_allowlist TO service_role;

CREATE OR REPLACE FUNCTION public.auto_apply_is_restricted_test_candidate()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_global_enabled boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags
  WHERE key = 'global_module';
  IF NOT FOUND OR v_global_enabled IS DISTINCT FROM false THEN
    RETURN false;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.auto_apply_test_candidate_allowlist
    WHERE candidate_id = auth.uid()
      AND expires_at > now()
      AND expires_at <= now() + interval '30 days'
  );
END;
$$;
REVOKE ALL ON FUNCTION public.auto_apply_is_restricted_test_candidate() FROM PUBLIC, anon, authenticated;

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
  v_restricted_test_access boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('dashboard_access', false, 'reason', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();
  IF NOT FOUND OR v_profile.role <> 'job_seeker' OR v_profile.career_stage IS DISTINCT FROM 'experienced' THEN
    RETURN jsonb_build_object('dashboard_access', false, 'reason', 'INELIGIBLE_CANDIDATE');
  END IF;

  SELECT enabled INTO v_global_enabled
  FROM public.auto_apply_feature_flags
  WHERE key = 'global_module';
  IF NOT FOUND OR v_global_enabled IS DISTINCT FROM true THEN
    v_restricted_test_access := public.auto_apply_is_restricted_test_candidate();
    IF NOT v_restricted_test_access THEN
      RETURN jsonb_build_object('dashboard_access', false, 'reason', 'FEATURE_DISABLED');
    END IF;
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
    'reason', CASE WHEN v_restricted_test_access THEN 'RESTRICTED_TEST_CANDIDATE' ELSE 'AUTHORIZED' END,
    'restricted_test_access', v_restricted_test_access,
    'plan', v_subscription.plan,
    'end_date', v_subscription.end_date
  );
END;
$$;

REVOKE ALL ON FUNCTION public.auto_apply_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.auto_apply_entitlement() TO authenticated;

COMMIT;
