CREATE TABLE IF NOT EXISTS public.candidate_auto_apply_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  auto_apply_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.candidate_auto_apply_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS candidate_auto_apply_preferences_owner_select
  ON public.candidate_auto_apply_preferences;
CREATE POLICY candidate_auto_apply_preferences_owner_select
  ON public.candidate_auto_apply_preferences
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS candidate_auto_apply_preferences_owner_insert
  ON public.candidate_auto_apply_preferences;
CREATE POLICY candidate_auto_apply_preferences_owner_insert
  ON public.candidate_auto_apply_preferences
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS candidate_auto_apply_preferences_owner_update
  ON public.candidate_auto_apply_preferences;
CREATE POLICY candidate_auto_apply_preferences_owner_update
  ON public.candidate_auto_apply_preferences
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE ON public.candidate_auto_apply_preferences TO authenticated;
REVOKE ALL ON public.candidate_auto_apply_preferences FROM anon;
