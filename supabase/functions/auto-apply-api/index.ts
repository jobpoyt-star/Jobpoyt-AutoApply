import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  calculateMatches,
  normalizeDiscoveryJob,
  validateDiscoveryProvenance,
  type DiscoveryJob,
} from '../_shared/auto-apply/matching.ts';
import { createCandidateMatchingProfile } from '../_shared/auto-apply/candidateMatchingProfile.ts';
import {
  createExternalDiscoveryAdapters,
  DiscoveryProviderError,
  EXTERNAL_DISCOVERY_PROVIDERS,
  isExternalDiscoveryProvider,
  type ExternalDiscoveryProviderId,
} from '../_shared/auto-apply/externalDiscovery.ts';
import { createSyntheticJobRecords } from '../../../src/features/autoApply/discovery/fixtureJobs.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: corsHeaders });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown, maxLength: number) =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

const stringArray = (value: unknown, maxItems = 100) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean).slice(0, maxItems)
    : [];

const isHttpUrl = (value: string) => {
  if (!value) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

const safeProfile = (value: unknown) => {
  if (!isRecord(value)) return null;
  const rows = (items: unknown, keys: string[]) => Array.isArray(items)
    ? items.slice(0, 50).filter(isRecord).map((item) =>
      Object.fromEntries(keys.map((key) => [key, text(item[key], 1000)])))
    : [];
  const numberOrNull = (item: unknown) => {
    if (item === null || item === undefined || item === '') return null;
    const number = Number(item);
    return Number.isFinite(number) && number >= 0 ? number : null;
  };
  return {
    full_name: text(value.full_name, 160),
    email: text(value.email, 254).toLowerCase(),
    phone: text(value.phone, 40),
    city: text(value.city, 120),
    state: text(value.state, 120),
    country: text(value.country, 120),
    current_designation: text(value.current_designation, 160),
    current_company: text(value.current_company, 160),
    professional_summary: text(value.professional_summary, 4000),
    total_experience_years: numberOrNull(value.total_experience_years),
    relevant_experience_years: numberOrNull(value.relevant_experience_years),
    salary_current: numberOrNull(value.salary_current),
    salary_expected: numberOrNull(value.salary_expected),
    notice_period: text(value.notice_period, 80),
    work_authorization: text(value.work_authorization, 120),
    willing_to_relocate: value.willing_to_relocate === true,
    skills: stringArray(value.skills, 100),
    education: rows(value.education, ['degree','institution','graduationYear']),
    employment_history: rows(value.employment_history, ['title','company','duration','description']),
    linkedin_url: text(value.linkedin_url, 500),
    portfolio_url: text(value.portfolio_url, 500),
    github_url: text(value.github_url, 500),
  };
};

const safePreferences = (value: unknown) => {
  if (!isRecord(value)) return null;
  const notificationPreferences = isRecord(value.notification_preferences) ? value.notification_preferences : {};
  const optionalNumber = (item: unknown) => {
    if (item === null || item === undefined || item === '') return null;
    const number = Number(item);
    return Number.isInteger(number) && number >= 0 ? number : null;
  };

  return {
    preferred_job_titles: stringArray(value.preferred_job_titles, 30),
    preferred_locations: stringArray(value.preferred_locations, 30),
    preferred_platforms: stringArray(value.preferred_platforms, 20),
    preferred_skills: stringArray(value.preferred_skills, 100),
    preferred_companies: stringArray(value.preferred_companies, 50),
    excluded_companies: stringArray(value.excluded_companies, 50),
    preferred_industries: stringArray(value.preferred_industries, 50),
    excluded_industries: stringArray(value.excluded_industries, 50),
    work_modes: stringArray(value.work_modes, 10),
    employment_types: stringArray(value.employment_types, 20),
    salary_min: optionalNumber(value.salary_min),
    salary_max: optionalNumber(value.salary_max),
    salary_currency: text(value.salary_currency, 5) || 'INR',
    notice_period: text(value.notice_period, 80),
    minimum_match_score: Number(value.minimum_match_score),
    daily_application_limit: Number(value.daily_application_limit),
    timezone: text(value.timezone, 80) || 'UTC',
    notification_preferences: {
      email: notificationPreferences.email === true,
      in_app: notificationPreferences.in_app === true,
    },
  };
};

const isFixtureEnvironment = () =>
  ['development', 'test'].includes(Deno.env.get('AUTO_APPLY_ENVIRONMENT') || '');

const asRecord = (value: unknown): Record<string, unknown> =>
  isRecord(value) ? value : {};

const numericValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const externalDiscoveryEnvironment = () => ({
  providerAllowlist: (Deno.env.get('AUTO_APPLY_PROVIDER_ALLOWLIST') || '')
    .split(',')
    .map((provider) => provider.trim())
    .filter(isExternalDiscoveryProvider),
  adzunaAppId: Deno.env.get('ADZUNA_APP_ID'),
  adzunaAppKey: Deno.env.get('ADZUNA_APP_KEY'),
  greenhouseBoardTokens: (Deno.env.get('AUTO_APPLY_GREENHOUSE_BOARD_TOKENS') || '').split(','),
  leverSiteNames: (Deno.env.get('AUTO_APPLY_LEVER_SITE_NAMES') || '').split(','),
  ashbyBoardNames: (Deno.env.get('AUTO_APPLY_ASHBY_BOARD_NAMES') || '').split(','),
});

const providerServerConfigurationExists = (
  providerId: ExternalDiscoveryProviderId,
  environment: ReturnType<typeof externalDiscoveryEnvironment>,
): boolean => {
  if (!environment.providerAllowlist.includes(providerId)) return false;
  if (providerId === 'adzuna') return Boolean(environment.adzunaAppId && environment.adzunaAppKey);
  if (providerId === 'greenhouse') return environment.greenhouseBoardTokens.some((value) => /^[a-zA-Z0-9_-]{1,80}$/.test(value.trim()));
  if (providerId === 'lever') return environment.leverSiteNames.some((value) => /^[a-zA-Z0-9_-]{1,80}$/.test(value.trim()));
  return environment.ashbyBoardNames.some((value) => /^[a-zA-Z0-9_-]{1,80}$/.test(value.trim()));
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const authHeader = request.headers.get('Authorization');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  if (!authHeader || !supabaseUrl || !anonKey) {
    return json({ error: 'Server configuration missing' }, 500);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: 'Unauthorized' }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }

  const operation = typeof body.operation === 'string' ? body.operation : '';
  try {
    const entitlement = await userClient.rpc('auto_apply_entitlement');
    if (entitlement.error) throw entitlement.error;
    const entitlementData = entitlement.data as Record<string, unknown>;

    const isConsentWithdrawal = operation === 'record_consent' && body.consented === false;
    const isBackgroundPauseOrDisable = operation === 'save_background_discovery_preferences'
      && (body.enabled === false || body.paused === true);
    if (!['get_entitlement','get_feature_availability'].includes(operation)
      && !isConsentWithdrawal
      && !isBackgroundPauseOrDisable) {
      if (entitlementData.dashboard_access !== true) {
        return json({ error: 'Premium AI Auto Apply access is required', code: entitlementData.reason }, 403);
      }
    }

    if (operation === 'get_entitlement') {
      return json({ success: true, entitlement: entitlementData });
    }

    if (operation === 'get_feature_availability') {
      const { data, error } = await userClient
        .from('auto_apply_feature_flags')
        .select('key,enabled,config')
        .in('key', [
          'global_module',
          'candidate_automation',
          'live_discovery',
          'live_submission',
          'background_worker',
          'background_discovery_scheduler',
          'background_discovery_worker',
          'fixture_discovery',
          'deterministic_matching',
          'semantic_ai_matching',
          ...EXTERNAL_DISCOVERY_PROVIDERS.map((providerId) => `discovery_${providerId}`),
        ]);
      if (error) throw error;
      const flags = new Map((data || []).map((flag) => [flag.key, flag.enabled === true]));
      const fixtureDiscoveryEnabled = isFixtureEnvironment()
        && flags.get('fixture_discovery') === true
        && flags.get('deterministic_matching') === true
        && flags.get('global_module') === true;
      const { data: providerRows, error: providerError } = await userClient
        .from('auto_apply_platform_registry')
        .select('platform_id,platform_enabled,discovery_supported,integration_status,capability_statuses,allowed_redirect_domains')
        .in('platform_id', EXTERNAL_DISCOVERY_PROVIDERS);
      if (providerError) throw providerError;
      const environment = externalDiscoveryEnvironment();
      const providerAvailability = EXTERNAL_DISCOVERY_PROVIDERS.map((providerId) => {
        const platform = (providerRows || []).find((row) => row.platform_id === providerId);
        const capabilities = asRecord(platform?.capability_statuses);
        const allowedDomains = Array.isArray(platform?.allowed_redirect_domains)
          ? platform.allowed_redirect_domains.filter((domain): domain is string =>
            typeof domain === 'string' && /^[a-zA-Z0-9.-]{1,253}$/.test(domain))
          : [];
        const approved = platform?.platform_enabled === true
          && platform.discovery_supported === true
          && platform.integration_status === 'AVAILABLE'
          && capabilities.job_discovery === 'VERIFIED_SUPPORTED';
        const providerApprovedForRequests = approved && allowedDomains.length > 0;
        const enabled = providerApprovedForRequests
          && flags.get('global_module') === true
          && flags.get('live_discovery') === true
          && flags.get('deterministic_matching') === true
          && flags.get(`discovery_${providerId}`) === true
          && providerServerConfigurationExists(providerId, environment);
        const status = !approved
          ? 'APPROVAL_REQUIRED'
          : !allowedDomains.length
            ? 'APPROVED_DOMAIN_REQUIRED'
          : !providerServerConfigurationExists(providerId, environment)
            ? 'SERVER_CONFIGURATION_MISSING'
            : enabled
              ? 'READY'
              : 'DISABLED';
        return { providerId, enabled, status };
      });
      const externalDiscoveryEnabled = providerAvailability.some((provider) => provider.enabled);
      const backgroundFlagsEnabled = [
        'global_module',
        'background_discovery_scheduler',
        'background_discovery_worker',
        'live_discovery',
        'deterministic_matching',
      ].every((key) => flags.get(key) === true);
      let schedulerConfigEnabled = false;
      if (backgroundFlagsEnabled && externalDiscoveryEnabled) {
        const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
        const workerSecret = Deno.env.get('AUTO_APPLY_WORKER_SECRET');
        if (serviceRoleKey && workerSecret && workerSecret.length >= 32) {
          const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          });
          const { data: schedulerConfig, error: schedulerConfigError } = await serviceClient
            .from('auto_apply_scheduler_config')
            .select('enabled,cron_registered')
            .eq('id', 1)
            .maybeSingle();
          if (schedulerConfigError) throw schedulerConfigError;
          schedulerConfigEnabled = schedulerConfig?.enabled === true
            && schedulerConfig.cron_registered === true;
        }
      }
      const backgroundDiscoveryAvailable = backgroundFlagsEnabled
        && schedulerConfigEnabled
        && providerAvailability.some((provider) => provider.enabled);
      return json({
        success: true,
        features: data || [],
        fixtureDiscoveryEnabled,
        deterministicMatchingEnabled: fixtureDiscoveryEnabled,
        semanticAiMatchingEnabled: false,
        liveDiscoveryEnabled: externalDiscoveryEnabled,
        externalDiscoveryEnabled,
        backgroundDiscoveryAvailable,
        providerAvailability,
        liveSubmissionEnabled: false,
        backgroundWorkerEnabled: false,
      });
    }

    if (operation === 'get_settings') {
      const { data, error } = await userClient
        .from('auto_apply_settings')
        .select('minimum_match_score,daily_application_limit,preferred_platforms,notification_preferences,work_modes,employment_types,preferred_job_titles,preferred_locations,preferred_skills,salary_min,salary_max,salary_currency,notice_period,preferred_companies,excluded_companies,excluded_job_titles,preferred_industries,excluded_industries,timezone,onboarding_completed,onboarding_status,background_discovery_enabled,background_discovery_paused,background_discovery_interval_minutes,background_discovery_providers,background_discovery_next_run_at,background_discovery_last_run_at,background_discovery_last_success_at,background_discovery_status,background_discovery_jobs_discovered,background_discovery_matches_found,background_discovery_failed_count,candidate_auto_apply_enabled,candidate_auto_apply_paused,automation_enabled,application_review_required,screening_answers_require_review')
        .eq('candidate_id', authData.user.id)
        .maybeSingle();
      if (error) throw error;
      return json({ success: true, settings: data });
    }

    if (operation === 'save_background_discovery_preferences') {
      if (typeof body.enabled !== 'boolean'
        || typeof body.paused !== 'boolean'
        || !Number.isInteger(body.intervalMinutes)
        || Number(body.intervalMinutes) < 60
        || Number(body.intervalMinutes) > 1440
        || !Array.isArray(body.providerIds)
        || body.providerIds.some((providerId) =>
          typeof providerId !== 'string' || !isExternalDiscoveryProvider(providerId))
        || body.providerIds.length > EXTERNAL_DISCOVERY_PROVIDERS.length
        || new Set(body.providerIds).size !== body.providerIds.length) {
        return json({ error: 'Valid background discovery settings are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_set_background_discovery_preferences', {
        p_enabled: body.enabled,
        p_paused: body.paused,
        p_interval_minutes: Number(body.intervalMinutes),
        p_provider_ids: body.providerIds,
      });
      if (error) throw error;
      return json({ success: true, settings: data });
    }

    if (operation === 'save_settings') {
      const settings = body.settings;
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
        return json({ error: 'Settings object is required' }, 400);
      }
      const { data: dataConsent, error: dataConsentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (dataConsentError) throw dataConsentError;
      if (dataConsent !== true) {
        return json({ error: 'Grant data-processing consent before saving Auto Apply settings' }, 403);
      }
      const { data, error } = await userClient.rpc('auto_apply_save_settings', {
        p_settings: settings,
      });
      if (error) throw error;
      return json({ success: true, settings: data });
    }

    if (operation === 'create_application_decision') {
      const externalJobId = text(body.externalJobId, 64);
      const decision = text(body.decision, 32);
      const requestId = text(body.requestId, 64);
      if (!/^[0-9a-f-]{36}$/i.test(externalJobId)
        || !['SKIP','MANUAL_APPLY','QUEUE_AUTOMATIC'].includes(decision)
        || !/^[0-9a-f-]{36}$/i.test(requestId)) {
        return json({ error: 'A valid job, decision, and request ID are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_create_application_decision', {
        p_external_job_id: externalJobId,
        p_decision: decision,
        p_idempotency_key: requestId,
      });
      if (error) throw error;
      return json({ success: true, application: data });
    }

    if (operation === 'resolve_pending_action') {
      const actionId = text(body.actionId, 64);
      const resolution = text(body.resolution, 32);
      const reason = text(body.reason, 2000);
      if (!/^[0-9a-f-]{36}$/i.test(actionId)
        || !['RESOLVED','DISMISSED','CANCELLED','SKIPPED'].includes(resolution)) {
        return json({ error: 'A valid pending action and resolution are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_resolve_pending_action', {
        p_action_id: actionId,
        p_resolution: resolution,
        p_reason: reason || null,
      });
      if (error) throw error;
      return json({ success: true, action: data });
    }

    if (operation === 'get_screening_state') {
      const applicationId = text(body.applicationId, 64);
      if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
        return json({ error: 'A valid application ID is required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_get_screening_state', {
        p_application_id: applicationId,
      });
      if (error) throw error;
      return json({ success: true, screening: data });
    }

    if (operation === 'save_screening_answer') {
      const questionId = text(body.questionId, 64);
      const answerText = text(body.answerText, 5000);
      if (!/^[0-9a-f-]{36}$/i.test(questionId) || !answerText) {
        return json({ error: 'A valid screening question and answer are required' }, 400);
      }
      const answerId = text(body.answerId, 64);
      const { data, error } = await userClient.rpc('auto_apply_save_screening_answer', {
        p_question_id: questionId,
        p_answer_text: answerText,
        p_sensitive_confirmed: body.sensitiveConfirmed === true,
        p_reusable: body.reusable === true,
        p_answer_id: /^[0-9a-f-]{36}$/i.test(answerId) ? answerId : null,
      });
      if (error) throw error;
      return json({ success: true, answer: data });
    }

    if (operation === 'resolve_missing_profile') {
      if (!isRecord(body.updates)) {
        return json({ error: 'Profile updates are required' }, 400);
      }
      const allowedProfileFields = new Set([
        'full_name','email','phone','city','state','country','current_designation','current_company',
        'professional_summary','total_experience_years','relevant_experience_years','salary_expected',
        'notice_period','work_authorization','willing_to_relocate','skills','education',
        'employment_history','linkedin_url','portfolio_url','github_url',
      ]);
      const updates = Object.fromEntries(Object.entries(body.updates).flatMap(([key, value]) => {
        if (!allowedProfileFields.has(key)) return [];
        if (typeof value === 'string') return [[key, value.trim().slice(0, key === 'email' ? 254 : 4000)]];
        if (typeof value === 'boolean') return [[key, value]];
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return [[key, value]];
        if (Array.isArray(value) && ['skills','education','employment_history'].includes(key)) {
          return [[key, value.slice(0, 100)]];
        }
        return [];
      }));
      if (!Object.keys(updates).length) {
        return json({ error: 'No supported profile updates were provided' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_resolve_missing_profile', {
        p_updates: updates,
      });
      if (error) throw error;
      return json({ success: true, profile: data });
    }

    if (operation === 'candidate_application_status') {
      const applicationId = text(body.applicationId, 64);
      const reportedStatus = text(body.reportedStatus, 32);
      const requestId = text(body.requestId, 64);
      if (!/^[0-9a-f-]{36}$/i.test(applicationId)
        || !['APPLIED','IN_PROGRESS','NOT_APPLIED'].includes(reportedStatus)
        || !/^[0-9a-f-]{36}$/i.test(requestId)) {
        return json({ error: 'A valid application, reported status, and request ID are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_candidate_application_status', {
        p_application_id: applicationId,
        p_reported_status: reportedStatus,
        p_request_id: requestId,
      });
      if (error) throw error;
      return json({ success: true, recorded: data === true });
    }

    if (operation === 'get_application_status_history') {
      const applicationId = text(body.applicationId, 64);
      if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
        return json({ error: 'A valid application ID is required' }, 400);
      }
      const { data, error } = await userClient
        .from('auto_apply_application_status_history')
        .select('*')
        .eq('application_id', applicationId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return json({ success: true, items: data || [] });
    }

    if (operation === 'mark_notification_read') {
      const notificationId = text(body.notificationId, 64);
      if (!/^[0-9a-f-]{36}$/i.test(notificationId) || typeof body.read !== 'boolean') {
        return json({ error: 'A valid notification and read state are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_mark_notification_read', {
        p_notification_id: notificationId,
        p_read: body.read,
      });
      if (error) throw error;
      return json({ success: true, updated: data === true });
    }

    if (operation === 'mark_all_notifications_read') {
      const { data, error } = await userClient.rpc('auto_apply_mark_all_notifications_read');
      if (error) throw error;
      return json({ success: true, updatedCount: Number(data || 0) });
    }

    if (operation === 'cancel_pending_submission') {
      const applicationId = text(body.applicationId, 64);
      if (!/^[0-9a-f-]{36}$/i.test(applicationId)) {
        return json({ error: 'A valid application ID is required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_cancel_pending_submission', {
        p_application_id: applicationId,
      });
      if (error) throw error;
      return json({ success: true, cancelled: data === true });
    }

    if (operation === 'get_onboarding') {
      const [settingsResult, profileResult, resumeResult] = await Promise.all([
        userClient.from('auto_apply_settings')
          .select('onboarding_status,onboarding_step,onboarding_completed_steps,onboarding_draft,preferred_job_titles,preferred_locations,preferred_platforms,preferred_skills,preferred_companies,excluded_companies,preferred_industries,excluded_industries,work_modes,employment_types,salary_min,salary_max,salary_currency,notice_period,minimum_match_score,daily_application_limit,timezone,notification_preferences')
          .eq('candidate_id', authData.user.id)
          .maybeSingle(),
        userClient.from('auto_apply_candidate_profiles')
          .select('profile_data')
          .eq('candidate_id', authData.user.id)
          .maybeSingle(),
        userClient.from('auto_apply_resumes')
          .select('id,file_name,content_type,size_bytes,status,imported_from_legacy,created_at')
          .eq('candidate_id', authData.user.id)
          .eq('status', 'ACTIVE')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      if (settingsResult.error) throw settingsResult.error;
      if (profileResult.error) throw profileResult.error;
      if (resumeResult.error) throw resumeResult.error;
      const { data: consentRows, error: consentError } = await userClient.from('auto_apply_consent_history')
        .select('consent_type,consented,created_at')
        .eq('candidate_id', authData.user.id)
        .in('consent_type', ['data_processing','automatic_application'])
        .order('created_at', { ascending: true });
      if (consentError) throw consentError;
      const consents = { data_processing: false, automatic_application: false };
      for (const consent of consentRows || []) {
        if (consent.consent_type === 'data_processing') consents.data_processing = consent.consented;
        if (consent.consent_type === 'automatic_application') consents.automatic_application = consent.consented;
      }
      return json({
        success: true,
        onboarding: {
          onboarding_status: settingsResult.data?.onboarding_status || 'NOT_STARTED',
          onboarding_step: settingsResult.data?.onboarding_step || 0,
          onboarding_completed_steps: settingsResult.data?.onboarding_completed_steps || [],
          onboarding_draft: settingsResult.data?.onboarding_draft || {},
          profile: profileResult.data?.profile_data || null,
          preferences: settingsResult.data ? safePreferences(settingsResult.data) : null,
          consents,
          resume: resumeResult.data || null,
        },
      });
    }

    if (operation === 'save_onboarding_draft') {
      const step = Number(body.step);
      const input = body.draft;
      if (!Number.isInteger(step) || step < 0 || step > 5 || !isRecord(input)) {
        return json({ error: 'Valid onboarding step and draft are required' }, 400);
      }
      const { data: dataConsent, error: dataConsentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (dataConsentError) throw dataConsentError;
      if (dataConsent !== true) {
        return json({ error: 'Grant data-processing consent before saving an onboarding draft' }, 403);
      }
      const draft = {
        profile: safeProfile(input.profile),
        preferences: safePreferences(input.preferences),
        dataProcessingConsent: isRecord(input) && input.dataProcessingConsent === true,
        automaticApplicationConsent: isRecord(input) && input.automaticApplicationConsent === true,
      };
      if (!draft.profile || !draft.preferences || JSON.stringify(draft).length > 65536) {
        return json({ error: 'Onboarding draft is invalid or too large' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_save_onboarding_draft', {
        p_step: step,
        p_draft: draft,
      });
      if (error) throw error;
      return json({ success: true, onboarding: data });
    }

    if (operation === 'import_existing_profile') {
      if (body.confirmed !== true) return json({ error: 'Explicit profile import confirmation is required' }, 400);
      const { data: dataConsent, error: dataConsentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (dataConsentError) throw dataConsentError;
      if (dataConsent !== true) return json({ error: 'Grant data-processing consent before importing profile fields' }, 403);
      const { error: consentError } = await userClient.rpc('auto_apply_record_consent', {
        p_consent_type: 'profile_import',
        p_consented: true,
        p_text_version: 'auto-apply-phase4-v1',
      });
      if (consentError) throw consentError;
      const { data, error } = await userClient.from('profiles')
        .select('name,email,phone,city,state,country,bio,current_designation,current_company,experience_years,notice_period,skills,education_details,work_experience,linkedin_url,portfolio_url,github_url')
        .eq('id', authData.user.id)
        .maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: 'Existing candidate profile was not found' }, 404);
      const importedProfile = safeProfile({
        full_name: data.name,
        email: data.email,
        phone: data.phone,
        city: data.city,
        state: data.state,
        country: data.country,
        current_designation: data.current_designation,
        current_company: data.current_company,
        professional_summary: data.bio,
        total_experience_years: data.experience_years,
        notice_period: data.notice_period,
        skills: data.skills,
        education: data.education_details,
        employment_history: data.work_experience,
        linkedin_url: data.linkedin_url,
        portfolio_url: data.portfolio_url,
        github_url: data.github_url,
      });
      return json({ success: true, profile: importedProfile });
    }

    if (operation === 'import_existing_resume') {
      if (body.confirmed !== true) return json({ error: 'Explicit resume import confirmation is required' }, 400);
      const { data: dataConsent, error: dataConsentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (dataConsentError) throw dataConsentError;
      if (dataConsent !== true) return json({ error: 'Grant data-processing consent before importing a resume' }, 403);
      const { error: consentError } = await userClient.rpc('auto_apply_record_consent', {
        p_consent_type: 'profile_import',
        p_consented: true,
        p_text_version: 'auto-apply-phase4-v1',
      });
      if (consentError) throw consentError;

      const { data: profile, error: profileError } = await userClient.from('profiles')
        .select('resume_url')
        .eq('id', authData.user.id)
        .maybeSingle();
      if (profileError) throw profileError;
      if (typeof profile?.resume_url !== 'string') return json({ error: 'No existing resume was found' }, 404);
      const projectUrl = new URL(supabaseUrl);
      const legacyUrl = new URL(profile.resume_url);
      const objectPrefix = '/storage/v1/object/public/resumes/';
      if (legacyUrl.origin !== projectUrl.origin || legacyUrl.search || legacyUrl.hash
        || !legacyUrl.pathname.startsWith(objectPrefix)) {
        return json({ error: 'Existing resume URL is not a trusted Jobpoyt resume object' }, 400);
      }
      let legacyPath = '';
      try {
        legacyPath = decodeURIComponent(legacyUrl.pathname.slice(objectPrefix.length));
      } catch {
        return json({ error: 'Existing resume path is invalid' }, 400);
      }
      if (!legacyPath.startsWith(`${authData.user.id}-`) || legacyPath.includes('/') || legacyPath.includes('..')) {
        return json({ error: 'Existing resume is not owned by this candidate' }, 403);
      }
      const extension = legacyPath.split('.').pop()?.toLowerCase();
      const contentType = extension === 'pdf'
        ? 'application/pdf'
        : extension === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : null;
      if (!contentType) return json({ error: 'Only existing PDF or DOCX resumes can be imported' }, 400);
      const { data: legacyFile, error: downloadError } = await userClient.storage.from('resumes').download(legacyPath);
      if (downloadError) throw downloadError;
      if (legacyFile.size < 1 || legacyFile.size > 2 * 1024 * 1024) {
        return json({ error: 'Existing resume must be 2 MB or smaller' }, 400);
      }
      const header = new Uint8Array(await legacyFile.slice(0, 5).arrayBuffer());
      const validFile = contentType === 'application/pdf'
        ? new TextDecoder().decode(header).startsWith('%PDF-')
        : header[0] === 0x50 && header[1] === 0x4b;
      if (!validFile) return json({ error: 'Existing resume file format is invalid' }, 400);

      const safeName = legacyPath.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120);
      const objectPath = `${authData.user.id}/${crypto.randomUUID()}-${safeName}`;
      const { data: previousResumes, error: previousResumeError } = await userClient.from('auto_apply_resumes')
        .select('id,object_path')
        .eq('candidate_id', authData.user.id)
        .eq('status', 'ACTIVE');
      if (previousResumeError) throw previousResumeError;
      const { error: uploadError } = await userClient.storage.from('auto-apply-resumes')
        .upload(objectPath, legacyFile, { contentType, upsert: false });
      if (uploadError) throw uploadError;
      const { data: resume, error: registerError } = await userClient.rpc('auto_apply_register_resume', {
        p_object_path: objectPath,
        p_file_name: safeName,
        p_content_type: contentType,
        p_size_bytes: legacyFile.size,
        p_imported_from_legacy: true,
      });
      if (registerError) {
        const { error: cleanupError } = await userClient.storage.from('auto-apply-resumes').remove([objectPath]);
        if (cleanupError) {
          console.error('[auto-apply-api] failed resume-import cleanup', cleanupError.message);
          return json({
            error: 'Resume import failed and its private copy could not be removed. Contact support.',
            code: 'RESUME_CLEANUP_FAILED',
          }, 500);
        }
        throw registerError;
      }
      let cleanupWarning: string | undefined;
      for (const previous of previousResumes || []) {
        const { error: cleanupError } = await userClient.storage.from('auto-apply-resumes').remove([previous.object_path]);
        if (cleanupError) {
          cleanupWarning = 'The new resume was saved, but an older private copy could not be removed.';
          console.error('[auto-apply-api] old resume cleanup failed', cleanupError.message);
          continue;
        }
        const { error: purgeError } = await userClient.rpc('auto_apply_purge_deleted_resume', {
          p_resume_id: previous.id,
        });
        if (purgeError) {
          cleanupWarning = 'The new resume was saved, but older resume metadata could not be removed.';
          console.error('[auto-apply-api] old resume metadata cleanup failed', purgeError.message);
        }
      }
      return json({ success: true, resume, warning: cleanupWarning });
    }

    if (operation === 'complete_onboarding') {
      const rawProfile = isRecord(body.profile) ? body.profile : {};
      const rawPreferences = isRecord(body.preferences) ? body.preferences : {};
      const profile = safeProfile(body.profile);
      const preferences = safePreferences(body.preferences);
      const consents = isRecord(body.consents) ? body.consents : {};
      const invalidExperience = ['total_experience_years','relevant_experience_years'].some((key) => {
        const value = rawProfile[key];
        return value !== null && value !== undefined && value !== ''
          && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 999.99);
      });
      const invalidSalary = ['salary_current','salary_expected'].some((key) => {
        const value = rawProfile[key];
        return value !== null && value !== undefined && value !== ''
          && (!Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 2147483647);
      });
      const invalidSalaryPreferences = ['salary_min','salary_max'].some((key) => {
        const value = rawPreferences[key];
        return value !== null && value !== undefined && value !== ''
          && (!Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 2147483647);
      });
      if (!profile || !preferences || consents.data_processing !== true
        || typeof consents.automatic_application !== 'boolean'
        || invalidExperience || invalidSalary || invalidSalaryPreferences
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)
        || profile.phone.replace(/\D/g, '').length < 7
        || !profile.full_name || !profile.city || !profile.country
        || !isHttpUrl(profile.linkedin_url) || !isHttpUrl(profile.portfolio_url) || !isHttpUrl(profile.github_url)
        || profile.skills.length > 100
        || !Number.isInteger(preferences.minimum_match_score)
        || preferences.minimum_match_score < 50 || preferences.minimum_match_score > 100
        || !Number.isInteger(preferences.daily_application_limit)
        || preferences.daily_application_limit < 1 || preferences.daily_application_limit > 100
        || (preferences.salary_min !== null && preferences.salary_max !== null && preferences.salary_max < preferences.salary_min)
        || preferences.preferred_job_titles.length === 0
        || preferences.preferred_locations.length === 0
        || preferences.preferred_platforms.length === 0
        || preferences.work_modes.length === 0
        || preferences.work_modes.some((mode) => !['remote','hybrid','onsite'].includes(mode))
        || preferences.employment_types.some((type) => !['full-time','contract','part-time','internship'].includes(type))
        || !['INR','USD','EUR','GBP','CAD','AUD'].includes(preferences.salary_currency)) {
        return json({ error: 'Complete required onboarding fields and consent choices' }, 400);
      }
      const { data: activeResume, error: activeResumeError } = await userClient.from('auto_apply_resumes')
        .select('id')
        .eq('candidate_id', authData.user.id)
        .eq('status', 'ACTIVE')
        .limit(1)
        .maybeSingle();
      if (activeResumeError) throw activeResumeError;
      if (profile.skills.length === 0 && !activeResume) {
        return json({ error: 'Add at least one skill or upload a resume' }, 400);
      }
      const { data: platformRows, error: platformError } = await userClient
        .from('auto_apply_platform_registry')
        .select('platform_id')
        .in('platform_id', preferences.preferred_platforms);
      if (platformError) throw platformError;
      if ((platformRows || []).length !== new Set(preferences.preferred_platforms).size) {
        return json({ error: 'One or more selected platforms are invalid' }, 400);
      }
      const { error: dataConsentError } = await userClient.rpc('auto_apply_record_consent', {
        p_consent_type: 'data_processing',
        p_consented: true,
        p_text_version: 'auto-apply-phase4-v1',
      });
      if (dataConsentError) throw dataConsentError;
      const { error: automationConsentError } = await userClient.rpc('auto_apply_record_consent', {
        p_consent_type: 'automatic_application',
        p_consented: consents.automatic_application,
        p_text_version: 'auto-apply-phase4-v1',
      });
      if (automationConsentError) throw automationConsentError;
      const { data, error } = await userClient.rpc('auto_apply_complete_onboarding', {
        p_profile: profile,
        p_preferences: preferences,
      });
      if (error) throw error;
      return json({ success: true, result: data });
    }

    if (operation === 'record_consent') {
      const allowedTypes = ['data_processing','automatic_application','profile_import'];
      if (!allowedTypes.includes(String(body.consentType)) || typeof body.consented !== 'boolean') {
        return json({ error: 'Valid consent type and choice are required' }, 400);
      }
      let resumesToPurge: Array<{ id: string; object_path: string }> = [];
      const { data, error } = await userClient.rpc('auto_apply_record_consent', {
        p_consent_type: body.consentType,
        p_consented: body.consented,
        p_text_version: 'auto-apply-phase4-v1',
      });
      if (error) throw error;
      if (body.consentType === 'data_processing' && body.consented === false) {
        const { data: resumes, error: resumeError } = await userClient.from('auto_apply_resumes')
          .select('id,object_path')
          .eq('candidate_id', authData.user.id);
        if (resumeError) throw resumeError;
        resumesToPurge = resumes || [];
      }
      let cleanupFailed = false;
      for (const resume of resumesToPurge) {
        const { error: removeError } = await userClient.storage.from('auto-apply-resumes').remove([resume.object_path]);
        if (removeError) {
          cleanupFailed = true;
          console.error('[auto-apply-api] consent revoked but resume object cleanup failed', {
            candidateId: authData.user.id,
            error: removeError.message,
          });
          continue;
        }
        const { error: purgeError } = await userClient.rpc('auto_apply_purge_deleted_resume', {
          p_resume_id: resume.id,
        });
        if (purgeError) {
          cleanupFailed = true;
          console.error('[auto-apply-api] consent revoked but resume metadata cleanup failed', {
            candidateId: authData.user.id,
            error: purgeError.message,
          });
        }
      }
      if (cleanupFailed) {
        return json({ error: 'Consent was revoked, but one or more private resume files could not be removed' }, 500);
      }
      return json({ success: true, consentId: data });
    }

    if (operation === 'register_resume') {
      const objectPath = text(body.objectPath, 300);
      const fileName = text(body.fileName, 255);
      const contentType = text(body.contentType, 100);
      const sizeBytes = Number(body.sizeBytes);
      const allowedMimeTypes = [
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      ];
      if (!objectPath.startsWith(`${authData.user.id}/`) || !fileName || !allowedMimeTypes.includes(contentType)
        || !Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > 2 * 1024 * 1024) {
        return json({ error: 'Resume metadata is invalid' }, 400);
      }
      const extension = fileName.split('.').pop()?.toLowerCase();
      if ((contentType === 'application/pdf' && extension !== 'pdf')
        || (contentType !== 'application/pdf' && extension !== 'docx')) {
        return json({ error: 'Resume filename and content type do not match' }, 400);
      }
      const { data: dataConsent, error: dataConsentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (dataConsentError) throw dataConsentError;
      if (dataConsent !== true) {
        return json({ error: 'Grant data-processing consent before registering a resume' }, 403);
      }
      const { data: uploaded, error: downloadError } = await userClient.storage.from('auto-apply-resumes').download(objectPath);
      if (downloadError) throw downloadError;
      if (uploaded.size !== sizeBytes) return json({ error: 'Uploaded resume size does not match' }, 400);
      const header = new Uint8Array(await uploaded.slice(0, 5).arrayBuffer());
      const validFile = contentType === 'application/pdf'
        ? new TextDecoder().decode(header).startsWith('%PDF-')
        : header[0] === 0x50 && header[1] === 0x4b;
      if (!validFile) return json({ error: 'Uploaded resume file format is invalid' }, 400);
      const { data: previousResumes, error: previousResumeError } = await userClient.from('auto_apply_resumes')
        .select('id,object_path')
        .eq('candidate_id', authData.user.id)
        .eq('status', 'ACTIVE');
      if (previousResumeError) throw previousResumeError;
      const { data, error } = await userClient.rpc('auto_apply_register_resume', {
        p_object_path: objectPath,
        p_file_name: fileName,
        p_content_type: contentType,
        p_size_bytes: sizeBytes,
        p_imported_from_legacy: body.importedFromLegacy === true,
      });
      if (error) throw error;
      let cleanupWarning: string | undefined;
      for (const previous of previousResumes || []) {
        const { error: cleanupError } = await userClient.storage.from('auto-apply-resumes').remove([previous.object_path]);
        if (cleanupError) {
          cleanupWarning = 'The new resume was saved, but an older private copy could not be removed.';
          console.error('[auto-apply-api] old resume cleanup failed', cleanupError.message);
          continue;
        }
        const { error: purgeError } = await userClient.rpc('auto_apply_purge_deleted_resume', {
          p_resume_id: previous.id,
        });
        if (purgeError) {
          cleanupWarning = 'The new resume was saved, but older resume metadata could not be removed.';
          console.error('[auto-apply-api] old resume metadata cleanup failed', purgeError.message);
        }
      }
      return json({ success: true, resume: data, warning: cleanupWarning });
    }

    if (operation === 'get_resume_url') {
      const resumeId = text(body.resumeId, 50);
      const { data: resume, error: resumeError } = await userClient.from('auto_apply_resumes')
        .select('object_path')
        .eq('id', resumeId)
        .eq('status', 'ACTIVE')
        .maybeSingle();
      if (resumeError) throw resumeError;
      if (!resume) return json({ error: 'Active resume not found' }, 404);
      const { data, error } = await userClient.storage.from('auto-apply-resumes')
        .createSignedUrl(resume.object_path, 60);
      if (error) throw error;
      return json({ success: true, signedUrl: data.signedUrl });
    }

    if (operation === 'delete_resume') {
      const resumeId = text(body.resumeId, 50);
      const { data: objectPath, error: markError } = await userClient.rpc('auto_apply_delete_resume', {
        p_resume_id: resumeId,
      });
      if (markError) throw markError;
      const { error: removeError } = await userClient.storage.from('auto-apply-resumes').remove([String(objectPath)]);
      if (removeError) {
        console.error('[auto-apply-api] resume removal cleanup failed', removeError.message);
        return json({ error: 'Resume was marked for removal, but its private file could not be deleted. Retry removal.' }, 500);
      }
      const { error: purgeError } = await userClient.rpc('auto_apply_purge_deleted_resume', {
        p_resume_id: resumeId,
      });
      if (purgeError) {
        console.error('[auto-apply-api] resume metadata cleanup failed', purgeError.message);
        return json({ error: 'Resume file was removed, but its metadata could not be deleted. Retry removal.' }, 500);
      }
      return json({ success: true });
    }

    if (operation === 'get_platform_registry') {
      const { data, error } = await userClient
        .from('auto_apply_platform_registry')
        .select('platform_id,name,logo_url,platform_enabled,discovery_supported,account_authorization_supported,screening_retrieval_supported,automatic_submission_supported,submission_verification_supported,status_tracking_supported,manual_redirect_supported,integration_status,capability_statuses,verification_sources,allowed_redirect_domains,last_verified_at,health_status,health_checked_at')
        .order('name');
      if (error) throw error;
      const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!serviceRoleKey) return json({ error: 'Provider health metadata is unavailable' }, 503);
      const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: providerStates, error: stateError } = await serviceClient
        .from('auto_apply_discovery_provider_state')
        .select('provider_id,last_success_at,last_failure_at,last_error_code,last_http_status,rate_window_started_at,rate_window_request_count,provider_retry_after_until,circuit_open_until');
      if (stateError) throw stateError;
      const stateByProvider = new Map((providerStates || []).map((state) => [state.provider_id, state]));
      return json({
        success: true,
        platforms: (data || []).map((platform) => ({
          ...platform,
          discovery_health: stateByProvider.get(platform.platform_id) || null,
        })),
      });
    }

    if (operation === 'get_platform_connections') {
      const { data, error } = await userClient.rpc('auto_apply_get_platform_connections');
      if (error) throw error;
      return json({ success: true, connections: data || [] });
    }

    if (operation === 'record_manual_redirect') {
      const applicationId = text(body.applicationId, 64);
      const targetUrl = text(body.targetUrl, 2048);
      const requestId = text(body.requestId, 64);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)
        || !/^https:\/\//i.test(targetUrl)
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
      ) {
        return json({ error: 'A valid application, HTTPS URL, and request ID are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_record_manual_redirect', {
        p_application_id: applicationId,
        p_target_url: targetUrl,
        p_request_id: requestId,
      });
      if (error) throw error;
      return json({ success: true, recorded: data === true });
    }

    if (operation === 'record_self_reported_application_status') {
      const applicationId = text(body.applicationId, 64);
      const reportedStatus = text(body.reportedStatus, 32);
      const requestId = text(body.requestId, 64);
      if (
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(applicationId)
        || !['APPLIED','IN_PROGRESS','NOT_APPLIED'].includes(reportedStatus)
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
      ) {
        return json({ error: 'A valid application, reported status, and request ID are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_record_self_reported_application_status', {
        p_application_id: applicationId,
        p_reported_status: reportedStatus,
        p_request_id: requestId,
      });
      if (error) throw error;
      return json({ success: true, recorded: data === true });
    }

    if (operation === 'get_dashboard_stats') {
      const { data, error } = await userClient.rpc('auto_apply_dashboard_stats');
      if (error) throw error;
      return json({ success: true, stats: data });
    }

    if (operation === 'discover_fixture_matches') {
      if (!isFixtureEnvironment()) {
        return json({ error: 'Synthetic discovery is available only in development or test environments' }, 403);
      }

      const { data: flags, error: flagsError } = await userClient
        .from('auto_apply_feature_flags')
        .select('key,enabled')
        .in('key', ['global_module','fixture_discovery','deterministic_matching']);
      if (flagsError) throw flagsError;
      const enabledFlags = new Set((flags || []).filter((flag) => flag.enabled).map((flag) => flag.key));
      if (!enabledFlags.has('global_module')
        || !enabledFlags.has('fixture_discovery')
        || !enabledFlags.has('deterministic_matching')) {
        return json({ error: 'Fixture discovery and deterministic matching are disabled' }, 403);
      }

      const { data: dataConsent, error: consentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (consentError) throw consentError;
      if (dataConsent !== true) {
        return json({ error: 'Grant data-processing consent before matching synthetic jobs' }, 403);
      }

      const [profileResult, settingsResult, applicationResult] = await Promise.all([
        userClient.from('auto_apply_candidate_profiles')
          .select('profile_data')
          .eq('candidate_id', authData.user.id)
          .maybeSingle(),
        userClient.from('auto_apply_settings')
          .select('onboarding_completed,preferred_job_titles,preferred_locations,work_modes,employment_types,salary_min,salary_max,salary_currency,notice_period,minimum_match_score,preferred_companies,excluded_companies,preferred_industries,excluded_industries')
          .eq('candidate_id', authData.user.id)
          .maybeSingle(),
        userClient.from('auto_apply_applications')
          .select('canonical_job_fingerprint')
          .eq('candidate_id', authData.user.id),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (settingsResult.error) throw settingsResult.error;
      if (applicationResult.error) throw applicationResult.error;
      if (!profileResult.data || !settingsResult.data?.onboarding_completed) {
        return json({ error: 'Complete Auto Apply onboarding before discovering matched jobs' }, 409);
      }

      const profile = asRecord(profileResult.data.profile_data);
      const observedAt = new Date().toISOString();
      const normalized = createSyntheticJobRecords(Date.now()).map((record) =>
        normalizeDiscoveryJob('fixture', record, { observedAt }));
      const invalidRecord = normalized.find((item) => !item.ok);
      if (invalidRecord && !invalidRecord.ok) {
        throw new Error(`Synthetic fixture normalization failed: ${invalidRecord.reason}`);
      }
      const jobs = normalized.flatMap((item) => item.ok ? [item.job] : []);
      const candidate = createCandidateMatchingProfile(
        profile,
        settingsResult.data as Record<string, unknown>,
        (applicationResult.data || []).map((item) => item as Record<string, unknown>),
      );
      const matches = calculateMatches(candidate, jobs, observedAt);

      const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!serviceRoleKey) {
        return json({ error: 'Synthetic match persistence is unavailable on this environment' }, 503);
      }
      const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { error: saveError } = await serviceClient.rpc('auto_apply_upsert_fixture_matches', {
        p_candidate_id: authData.user.id,
        p_matches: matches.map(({ job, ...match }) => ({
          job,
          match: {
            ...match,
            scoreBreakdown: {
              ...match.scoreBreakdown,
              metadata: {
                matchedSkills: match.matchedSkills,
                relatedSkills: match.relatedSkills,
                missingRequiredSkills: match.missingRequiredSkills,
                missingPreferredSkills: match.missingPreferredSkills,
              },
            },
          },
        })),
      });
      if (saveError) throw saveError;

      const { data, error } = await userClient
        .from('auto_apply_job_matches')
        .select('*, external_job:auto_apply_external_jobs(*)')
        .eq('candidate_id', authData.user.id)
        .order('match_score', { ascending: false })
        .order('evaluated_at', { ascending: false })
        .range(0, 99);
      if (error) throw error;
      return json({ success: true, items: data || [], synthetic: true });
    }

    if (operation === 'discover_external_matches') {
      const { data: consent, error: consentError } = await userClient.rpc('auto_apply_has_data_processing_consent');
      if (consentError) throw consentError;
      if (consent !== true) return json({ error: 'Grant data-processing consent before external discovery' }, 403);

      const [profileResult, settingsResult, applicationResult] = await Promise.all([
        userClient.from('auto_apply_candidate_profiles')
          .select('profile_data')
          .eq('candidate_id', authData.user.id)
          .maybeSingle(),
        userClient.from('auto_apply_settings')
          .select('onboarding_completed,preferred_platforms,preferred_job_titles,preferred_locations,preferred_skills,work_modes,employment_types,salary_min,salary_max,salary_currency,notice_period,minimum_match_score,preferred_companies,excluded_companies,preferred_industries,excluded_industries')
          .eq('candidate_id', authData.user.id)
          .maybeSingle(),
        userClient.from('auto_apply_applications')
          .select('canonical_job_fingerprint,platform_id,platform_job_id')
          .eq('candidate_id', authData.user.id),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (settingsResult.error) throw settingsResult.error;
      if (applicationResult.error) throw applicationResult.error;
      if (!profileResult.data || !settingsResult.data?.onboarding_completed) {
        return json({ error: 'Complete Auto Apply onboarding before external discovery' }, 409);
      }

      const environment = externalDiscoveryEnvironment();
      const preferredPlatforms = stringArray(settingsResult.data.preferred_platforms, 20)
        .filter(isExternalDiscoveryProvider);
      const providerIds = EXTERNAL_DISCOVERY_PROVIDERS.filter((providerId) =>
        preferredPlatforms.includes(providerId));
      if (!providerIds.length) {
        return json({ error: 'Choose an enabled external provider in Auto Apply preferences' }, 409);
      }

      const featureKeys = [
        'global_module',
        'live_discovery',
        'deterministic_matching',
        ...providerIds.map((providerId) => `discovery_${providerId}`),
      ];
      const [flagsResult, platformResult] = await Promise.all([
        userClient.from('auto_apply_feature_flags')
          .select('key,enabled,config')
          .in('key', featureKeys),
        userClient.from('auto_apply_platform_registry')
          .select('platform_id,platform_enabled,discovery_supported,capability_statuses,allowed_redirect_domains')
          .in('platform_id', providerIds),
      ]);
      if (flagsResult.error) throw flagsResult.error;
      if (platformResult.error) throw platformResult.error;
      const flags = new Map((flagsResult.data || []).map((flag) => [flag.key, flag]));
      const flagEnabled = (key: string) => flags.get(key)?.enabled === true;
      const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
      if (!serviceRoleKey) return json({ error: 'External discovery persistence is unavailable' }, 503);
      const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const candidate = discoveryProfile(
        asRecord(profileResult.data.profile_data),
        settingsResult.data as Record<string, unknown>,
        (applicationResult.data || []).map((item) => item as Record<string, unknown>),
      );
      const adapters = createExternalDiscoveryAdapters(environment, {
        allowedDomains: Object.fromEntries((platformResult.data || []).flatMap((platform) => {
          const providerId = platform.platform_id;
          if (!isExternalDiscoveryProvider(providerId)) return [];
          const domains = stringArray(platform.allowed_redirect_domains, 100);
          return domains.length ? [[providerId, domains]] : [];
        })),
        authorizeRequest: async (providerId) => {
          const rateConfig = asRecord(flags.get(`discovery_${providerId}`)?.config);
          const maxRequests = Math.min(100, Math.max(1, Math.floor(numericValue(rateConfig.max_requests_per_minute) ?? 5)));
          const { data, error } = await serviceClient.rpc('auto_apply_claim_discovery_provider_request', {
            p_provider_id: providerId,
            p_window_seconds: 60,
            p_max_requests: maxRequests,
          });
          if (error) throw error;
          const result = Array.isArray(data) ? data[0] : data;
          if (isRecord(result) && result.allowed === true) return true;
          const retryAfter = isRecord(result) ? numericValue(result.retry_after_seconds) : null;
          throw new DiscoveryProviderError(
            retryAfter ? 'RATE_LIMITED' : 'PROVIDER_DISABLED',
            null,
            retryAfter,
          );
        },
      });

      const providerResults: Array<Record<string, unknown>> = [];
      const discoveredJobs: DiscoveryJob[] = [];
      for (const providerId of providerIds) {
        const platform = (platformResult.data || []).find((row) => row.platform_id === providerId);
        const capabilityStatuses = asRecord(platform?.capability_statuses);
        const platformDomains = stringArray(platform?.allowed_redirect_domains, 100);
        const approved = flagEnabled('global_module')
          && flagEnabled('live_discovery')
          && flagEnabled('deterministic_matching')
          && flagEnabled(`discovery_${providerId}`)
          && platform?.platform_enabled === true
          && platform.discovery_supported === true
          && capabilityStatuses.job_discovery === 'VERIFIED_SUPPORTED'
          && platformDomains.length > 0
          && providerServerConfigurationExists(providerId, environment);
        if (!approved) {
          providerResults.push({ providerId, status: 'DISABLED', jobsFound: 0 });
          continue;
        }

        try {
          const pageTokens = asRecord(body.pageTokens);
          const requestedPageToken = typeof pageTokens[providerId] === 'string'
            ? text(pageTokens[providerId], 16)
            : null;
          const page = await adapters[providerId].search({ candidate, pageToken: requestedPageToken });
          const validJobs = page.jobs.filter((job) =>
            validateDiscoveryProvenance(job, platformDomains).valid
            && job.providerId === providerId
            && !job.sourceProvenance.synthetic);
          const nonExpiredJobs = validJobs.filter((job) =>
            !job.expiresAt || Date.parse(job.expiresAt) > Date.now());
          discoveredJobs.push(...nonExpiredJobs);
          const { error: stateError } = await serviceClient.rpc('auto_apply_record_discovery_provider_result', {
            p_provider_id: providerId,
            p_success: true,
            p_error_code: null,
            p_http_status: null,
            p_retry_after_seconds: null,
          });
          if (stateError) throw stateError;
          providerResults.push({
            providerId,
            status: 'SUCCESS',
            jobsFound: nonExpiredJobs.length,
            nextPageToken: page.nextPageToken,
          });
        } catch (error) {
          const providerError = error instanceof DiscoveryProviderError
            ? error
            : new DiscoveryProviderError('REQUEST_FAILED');
          const { error: stateError } = await serviceClient.rpc('auto_apply_record_discovery_provider_result', {
            p_provider_id: providerId,
            p_success: false,
            p_error_code: providerError.code,
            p_http_status: providerError.httpStatus,
            p_retry_after_seconds: providerError.retryAfterSeconds,
          });
          if (stateError) throw stateError;
          console.error('[auto-apply-api] external provider request failed', {
            providerId,
            code: providerError.code,
            status: providerError.httpStatus,
          });
          providerResults.push({
            providerId,
            status: providerError.code,
            jobsFound: 0,
            retryAfterSeconds: providerError.retryAfterSeconds,
          });
        }
      }

      const matches = calculateMatches(candidate, discoveredJobs);
      const matchesByProvider = new Map<ExternalDiscoveryProviderId, typeof matches>();
      for (const match of matches) {
        const providerId = match.job.providerId;
        if (!isExternalDiscoveryProvider(providerId)) continue;
        matchesByProvider.set(providerId, [...(matchesByProvider.get(providerId) ?? []), match]);
      }
      for (const [providerId, providerMatches] of matchesByProvider) {
        const { error: saveError } = await serviceClient.rpc('auto_apply_upsert_external_matches', {
          p_candidate_id: authData.user.id,
          p_provider_id: providerId,
          p_matches: providerMatches.map(({ job, ...match }) => ({
            job,
            match: {
              ...match,
              scoreBreakdown: {
                ...match.scoreBreakdown,
                metadata: {
                  matchedSkills: match.matchedSkills,
                  relatedSkills: match.relatedSkills,
                  missingRequiredSkills: match.missingRequiredSkills,
                  missingPreferredSkills: match.missingPreferredSkills,
                },
              },
            },
          })),
        });
        if (saveError) throw saveError;
      }

      const { data, error } = await userClient
        .from('auto_apply_job_matches')
        .select('*, external_job:auto_apply_external_jobs(*)')
        .eq('candidate_id', authData.user.id)
        .order('match_score', { ascending: false })
        .order('evaluated_at', { ascending: false })
        .range(0, 99);
      if (error) throw error;
      return json({
        success: true,
        items: data || [],
        synthetic: false,
        providers: providerResults,
        deterministicMatching: true,
      });
    }

    if (operation === 'set_saved_job') {
      const externalJobId = text(body.externalJobId, 80);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(externalJobId)
        || typeof body.saved !== 'boolean') {
        return json({ error: 'A valid job ID and saved state are required' }, 400);
      }
      const { data, error } = await userClient.rpc('auto_apply_set_saved_job', {
        p_external_job_id: externalJobId,
        p_saved: body.saved,
      });
      if (error) throw error;
      return json({ success: true, saved: data === true });
    }

    if ([
      'get_matched_jobs',
      'get_application_history',
      'get_pending_actions',
      'get_saved_jobs',
      'get_activity_history',
      'get_background_notifications',
    ].includes(operation)) {
      const limit = Math.min(Math.max(Number(body.limit || 50), 1), 100);
      const offset = Math.max(Number(body.offset || 0), 0);
      if (operation === 'get_matched_jobs') {
        const { data: flags, error: flagsError } = await userClient
          .from('auto_apply_feature_flags')
          .select('key,enabled')
          .in('key', ['global_module','fixture_discovery','deterministic_matching']);
        if (flagsError) throw flagsError;
        const enabledFlags = new Set((flags || []).filter((flag) => flag.enabled).map((flag) => flag.key));
        const restrictedTestFixturesVisible = isFixtureEnvironment()
          && entitlementData.restricted_test_access === true;
        const fixtureResultsVisible = isFixtureEnvironment()
          && enabledFlags.has('global_module')
          && enabledFlags.has('fixture_discovery')
          && enabledFlags.has('deterministic_matching');
        if (!enabledFlags.has('global_module') && !restrictedTestFixturesVisible) {
          return json({ success: true, items: [], synthetic: false });
        }
        let matchedJobsQuery = userClient
          .from('auto_apply_job_matches')
          .select('*, external_job:auto_apply_external_jobs!inner(*)')
          .eq('candidate_id', authData.user.id);
        if (restrictedTestFixturesVisible && !enabledFlags.has('global_module')) {
          matchedJobsQuery = matchedJobsQuery.eq('external_job.platform_id', 'fixture');
        } else if (!fixtureResultsVisible && !restrictedTestFixturesVisible) {
          matchedJobsQuery = matchedJobsQuery.neq('external_job.platform_id', 'fixture');
        }
        const { data, error } = await matchedJobsQuery
          .order('match_score', { ascending: false })
          .order('evaluated_at', { ascending: false })
          .range(offset, offset + limit - 1);
        if (error) throw error;
        return json({
          success: true,
          items: data || [],
          synthetic: fixtureResultsVisible || restrictedTestFixturesVisible,
        });
      }
      if (operation === 'get_application_history') {
        const { data, error } = await userClient
          .from('auto_apply_applications')
          .select('*, external_job:auto_apply_external_jobs(*), platform:auto_apply_platform_registry(*)')
          .eq('candidate_id', authData.user.id)
          .order('updated_at', { ascending: false })
          .range(offset, offset + limit - 1);
        if (error) throw error;
        return json({ success: true, items: data || [] });
      }
      if (operation === 'get_pending_actions') {
        const { data, error } = await userClient
          .from('auto_apply_pending_actions')
          .select('*, application:auto_apply_applications(*, external_job:auto_apply_external_jobs(*), platform:auto_apply_platform_registry(*))')
          .eq('candidate_id', authData.user.id)
          .in('status', ['OPEN','IN_PROGRESS'])
          .order('priority')
          .range(offset, offset + limit - 1);
        if (error) throw error;
        return json({ success: true, items: data || [] });
      }
      if (operation === 'get_saved_jobs') {
        const { data, error } = await userClient
          .from('auto_apply_saved_jobs')
          .select('*, external_job:auto_apply_external_jobs(*)')
          .eq('candidate_id', authData.user.id)
          .order('saved_at', { ascending: false })
          .range(offset, offset + limit - 1);
        if (error) throw error;
        return json({ success: true, items: data || [] });
      }
      if (operation === 'get_background_notifications') {
        const { data, error } = await userClient
          .from('auto_apply_notifications')
          .select('id,notification_type,title,body,read_at,created_at')
          .eq('candidate_id', authData.user.id)
          .like('notification_type', 'AUTO_APPLY_%')
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);
        if (error) throw error;
        return json({ success: true, items: data || [] });
      }
      const filter = typeof body.filter === 'string' ? body.filter : 'all';
      if (!['all','discovery','providers','automation'].includes(filter)) {
        return json({ error: 'Activity filter is invalid' }, 400);
      }
      let activityQuery = userClient
        .from('auto_apply_activity_logs')
        .select('*', { count: 'exact' })
        .eq('candidate_id', authData.user.id)
        .order('created_at', { ascending: false });
      if (filter === 'discovery') {
        activityQuery = activityQuery.in('action', [
          'DISCOVERY_SCHEDULED',
          'DISCOVERY_STARTED',
          'DISCOVERY_COMPLETED',
          'DISCOVERY_FAILED',
          'DISCOVERY_RETRY_SCHEDULED',
          'DISCOVERY_CANCELLED',
        ]);
      } else if (filter === 'providers') {
        activityQuery = activityQuery.eq('entity_type', 'auto_apply_discovery_provider');
      } else if (filter === 'automation') {
        activityQuery = activityQuery.in('action', [
          'AUTOMATION_ENABLED',
          'AUTOMATION_PAUSED',
          'AUTOMATION_RESUMED',
          'AUTOMATION_DISABLED',
        ]);
      }
      const { data, error, count } = await activityQuery.range(offset, offset + limit - 1);
      if (error) throw error;
      return json({ success: true, items: data || [], total: count ?? 0 });
    }

    return json({ error: 'Unknown operation' }, 400);
  } catch (error) {
    console.error('[auto-apply-api]', {
      operation,
      candidateId: authData.user.id,
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return json({ error: 'Request could not be completed' }, 400);
  }
});
