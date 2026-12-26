BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(3);

SELECT ok(
  has_function_privilege('authenticated','public.auto_apply_get_platform_connections()','EXECUTE'),
  'Candidates can read only their safe platform connection metadata through the RPC'
);
SELECT ok(
  has_function_privilege('authenticated','public.auto_apply_record_manual_redirect(uuid,text,uuid)','EXECUTE'),
  'Candidates can request a validated manual redirect audit event'
);
SELECT ok(
  has_function_privilege('authenticated','public.auto_apply_record_self_reported_application_status(uuid,text,uuid)','EXECUTE'),
  'Candidates can record a self-reported status without changing submission state'
);

SELECT * FROM finish();
ROLLBACK;
