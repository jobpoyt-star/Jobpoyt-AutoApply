import { createClient } from 'npm:@supabase/supabase-js@2';
import {
  createCandidateMatchingProfile,
} from '../_shared/auto-apply/candidateMatchingProfile.ts';
import {
  authorizeBackgroundWorkerRequest,
  backgroundRetryDelaySeconds,
  clampWorkerBatchSize,
  isRetryableBackgroundFailure,
  type BackgroundDiscoveryErrorCode,
} from '../_shared/auto-apply/backgroundAutomation.ts';
import {
  calculateMatches,
  validateDiscoveryProvenance,
  type DiscoveryJob,
} from '../_shared/auto-apply/matching.ts';
import {
  createExternalDiscoveryAdapters,
  DiscoveryProviderError,
  isExternalDiscoveryProvider,
  type ExternalDiscoveryProviderId,
} from '../_shared/auto-apply/externalDiscovery.ts';

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};

const stringArray = (value: unknown, limit = 100): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim()).filter(Boolean).slice(0, limit)
    : [];

const numberValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const externalDiscoveryEnvironment = () => ({
  providerAllowlist: (Deno.env.get('AUTO_APPLY_PROVIDER_ALLOWLIST') || '')
    .split(',')
    .map((provider) => provider.trim())
    .filter(isExternalDiscoveryProvider),
  maxConfiguredBoards: 1,
  adzunaAppId: Deno.env.get('ADZUNA_APP_ID'),
  adzunaAppKey: Deno.env.get('ADZUNA_APP_KEY'),
  greenhouseBoardTokens: (Deno.env.get('AUTO_APPLY_GREENHOUSE_BOARD_TOKENS') || '').split(','),
  leverSiteNames: (Deno.env.get('AUTO_APPLY_LEVER_SITE_NAMES') || '').split(','),
  ashbyBoardNames: (Deno.env.get('AUTO_APPLY_ASHBY_BOARD_NAMES') || '').split(','),
});

const providerConfigurationExists = (
  providerId: ExternalDiscoveryProviderId,
  environment: ReturnType<typeof externalDiscoveryEnvironment>,
): boolean => {
  if (!environment.providerAllowlist.includes(providerId)) return false;
  if (providerId === 'adzuna') return Boolean(environment.adzunaAppId && environment.adzunaAppKey);
  const configuredValues = providerId === 'greenhouse'
    ? environment.greenhouseBoardTokens
    : providerId === 'lever'
      ? environment.leverSiteNames
      : environment.ashbyBoardNames;
  return configuredValues.some((value) => /^[a-zA-Z0-9_-]{1,80}$/.test(value.trim()));
};

const rpcFirstRow = (value: unknown): Record<string, unknown> =>
  Array.isArray(value) ? record(value[0]) : record(value);

const errorFromUnknown = (error: unknown): DiscoveryProviderError =>
  error instanceof DiscoveryProviderError
    ? error
    : new DiscoveryProviderError('REQUEST_FAILED');

type DiscoveryTask = {
  id: string;
  candidate_id: string;
  provider_id: string;
  attempt_count: number;
  page_token: string | null;
};

const isDiscoveryTask = (value: unknown): value is DiscoveryTask =>
  isRecord(value)
  && typeof value.id === 'string'
  && typeof value.candidate_id === 'string'
  && typeof value.provider_id === 'string'
  && typeof value.attempt_count === 'number'
  && Number.isInteger(value.attempt_count)
  && value.attempt_count >= 0
  && (value.page_token === null || typeof value.page_token === 'string');

const mapWithConcurrency = async <T>(
  items: readonly T[],
  concurrency: number,
  work: (item: T) => Promise<void>,
): Promise<void> => {
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIndex < items.length) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      await work(items[currentIndex]);
    }
  });
  const results = await Promise.allSettled(runners);
  if (results.some((result) => result.status === 'rejected')) {
    throw new Error('One or more discovery tasks could not be finalized');
  }
};

Deno.serve(async (request) => {
  if (request.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const serviceUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const workerSecret = Deno.env.get('AUTO_APPLY_WORKER_SECRET');
  if (!serviceUrl || !serviceRoleKey || !workerSecret || workerSecret.length < 32) {
    return response({ error: 'Worker service configuration is unavailable' }, 503);
  }
  const authorized = await authorizeBackgroundWorkerRequest(
    request.headers.get('Authorization'),
    request.headers.get('x-auto-apply-worker-secret'),
    workerSecret,
  );
  if (!authorized) return response({ error: 'Unauthorized worker request' }, 401);

  let body: Record<string, unknown> = {};
  try {
    const parsed: unknown = await request.json();
    if (!isRecord(parsed)) return response({ error: 'Worker request must be a JSON object' }, 400);
    body = parsed;
  } catch {
    return response({ error: 'Invalid JSON body' }, 400);
  }

  const serviceClient = createClient(serviceUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const workerId = crypto.randomUUID();
  const batchSize = clampWorkerBatchSize(body.batchSize);
  let runId = '';
  let started = 0;
  let completed = 0;
  let failed = 0;
  let tasksScheduled = 0;

  try {
    const { data: run, error: runError } = await serviceClient
      .from('auto_apply_worker_runs')
      .insert({
        worker_name: 'auto-apply-worker',
        worker_id: workerId,
        status: 'STARTED',
        sanitized_summary: { batchSize },
      })
      .select('id')
      .single();
    if (runError || !run?.id) throw new Error('Unable to register worker run');
    runId = String(run.id);

    const { data: scheduledData, error: scheduleError } = await serviceClient.rpc('auto_apply_schedule_discovery_tasks');
    if (scheduleError) throw new Error('Discovery scheduling failed');
    tasksScheduled = numberValue(scheduledData) ?? 0;

    const { data: tasksData, error: claimError } = await serviceClient.rpc(
      'auto_apply_claim_discovery_tasks',
      { p_worker_id: workerId, p_limit: batchSize },
    );
    if (claimError) throw new Error('Discovery task claim failed');
    const tasks = Array.isArray(tasksData) ? tasksData.filter(isDiscoveryTask) : [];
    started = tasks.length;

    const processTask = async (task: DiscoveryTask): Promise<void> => {
      const finish = async (
        outcome: 'SUCCEEDED' | 'FAILED' | 'RETRY',
        code: BackgroundDiscoveryErrorCode | null,
        discovered = 0,
        matchesFound = 0,
        retryAfter: number | null = null,
        nextPageToken: string | null = null,
      ): Promise<string> => {
        const { data, error } = await serviceClient.rpc('auto_apply_finish_discovery_task', {
          p_task_id: task.id,
          p_worker_id: workerId,
          p_outcome: outcome,
          p_error_code: code,
          p_jobs_discovered: discovered,
          p_matches_found: matchesFound,
          p_retry_after_seconds: retryAfter,
          p_next_page_token: nextPageToken,
        });
        if (error || typeof data !== 'string') throw new Error('Discovery task finalization failed');
        if (data === 'COMPLETED') completed += 1;
        if (['RETRY_SCHEDULED','FAILED','DEAD_LETTER'].includes(data)) failed += 1;
        return data;
      };

      try {
        const { data: eligible, error: eligibilityError } = await serviceClient.rpc(
          'auto_apply_background_discovery_eligible',
          { p_candidate_id: task.candidate_id },
        );
        if (eligibilityError) throw new Error('Candidate eligibility check failed');
        if (eligible !== true) {
          await finish('FAILED', 'ELIGIBILITY_CHANGED');
          return;
        }

        const { data: candidateData, error: candidateError } = await serviceClient.rpc(
          'auto_apply_get_background_discovery_profile',
          { p_candidate_id: task.candidate_id },
        );
        if (candidateError || !isRecord(candidateData)) {
          throw new Error('Authorized matching profile is unavailable');
        }
        const profile = record(candidateData.profile);
        const settings = record(candidateData.settings);
        const providerId = task.provider_id;
        if (!isExternalDiscoveryProvider(providerId)
          || !stringArray(settings.background_discovery_providers, 4).includes(providerId)) {
          await finish('FAILED', 'ELIGIBILITY_CHANGED');
          return;
        }

        const environment = externalDiscoveryEnvironment();
        if (!providerConfigurationExists(providerId, environment)) {
          await finish('FAILED', 'CONFIGURATION_MISSING');
          return;
        }

        const featureKeys = [
          'global_module',
          'background_discovery_scheduler',
          'background_discovery_worker',
          'live_discovery',
          'deterministic_matching',
          `discovery_${providerId}`,
        ];
        const [flagsResult, platformResult] = await Promise.all([
          serviceClient.from('auto_apply_feature_flags')
            .select('key,enabled,config')
            .in('key', featureKeys),
          serviceClient.from('auto_apply_platform_registry')
            .select('platform_id,platform_enabled,discovery_supported,integration_status,capability_statuses,allowed_redirect_domains')
            .eq('platform_id', providerId)
            .maybeSingle(),
        ]);
        if (flagsResult.error || platformResult.error || !platformResult.data) {
          throw new Error('Provider authorization configuration is unavailable');
        }
        const flags = new Map((flagsResult.data || []).map((flag) => [flag.key, flag]));
        if (featureKeys.some((key) => flags.get(key)?.enabled !== true)
          || platformResult.data.platform_enabled !== true
          || platformResult.data.discovery_supported !== true
          || platformResult.data.integration_status !== 'AVAILABLE'
          || record(platformResult.data.capability_statuses).job_discovery !== 'VERIFIED_SUPPORTED') {
          await finish('FAILED', 'PROVIDER_DISABLED');
          return;
        }

        const allowedDomains = stringArray(platformResult.data.allowed_redirect_domains, 100);
        if (!allowedDomains.length) {
          await finish('FAILED', 'PROVIDER_DISABLED');
          return;
        }
        const candidate = createCandidateMatchingProfile(profile, settings);
        const rateConfig = record(flags.get(`discovery_${providerId}`)?.config);
        const maxRequestsPerMinute = Math.min(
          100,
          Math.max(1, Math.floor(numberValue(rateConfig.max_requests_per_minute) ?? 5)),
        );
        const adapters = createExternalDiscoveryAdapters(environment, {
          allowedDomains: { [providerId]: allowedDomains },
          authorizeRequest: async (requestedProvider) => {
            const { data: stillEligible, error: currentEligibilityError } = await serviceClient.rpc(
              'auto_apply_background_discovery_eligible',
              { p_candidate_id: task.candidate_id },
            );
            if (currentEligibilityError) throw currentEligibilityError;
            if (stillEligible !== true) {
              throw new DiscoveryProviderError('PROVIDER_DISABLED');
            }
            const { data: minuteData, error: minuteError } = await serviceClient.rpc(
              'auto_apply_claim_discovery_provider_request',
              {
                p_provider_id: requestedProvider,
                p_window_seconds: 60,
                p_max_requests: maxRequestsPerMinute,
              },
            );
            if (minuteError) throw minuteError;
            const minute = rpcFirstRow(minuteData);
            if (minute.allowed !== true) {
              throw new DiscoveryProviderError(
                'RATE_LIMITED',
                null,
                numberValue(minute.retry_after_seconds),
              );
            }
            const { data: dailyData, error: dailyError } = await serviceClient.rpc(
              'auto_apply_discovery_provider_daily_budget',
              { p_provider_id: requestedProvider },
            );
            if (dailyError) throw dailyError;
            const daily = rpcFirstRow(dailyData);
            if (daily.allowed !== true) {
              throw new DiscoveryProviderError(
                'RATE_LIMITED',
                null,
                numberValue(daily.retry_after_seconds),
              );
            }
            return true;
          },
        });

        const { error: activityError } = await serviceClient.from('auto_apply_activity_logs').insert({
          candidate_id: task.candidate_id,
          actor_type: 'worker',
          action: 'DISCOVERY_STARTED',
          entity_type: 'auto_apply_discovery_task',
          entity_id: task.id,
          details: { providerId, attempt: task.attempt_count },
        });
        if (activityError) throw new Error('Discovery start activity could not be recorded');

        let page;
        try {
          page = await adapters[providerId].search({
            candidate,
            pageToken: task.page_token,
          });
        } catch (error) {
          const providerError = errorFromUnknown(error);
          const { error: stateError } = await serviceClient.rpc(
            'auto_apply_record_discovery_provider_result',
            {
              p_provider_id: providerId,
              p_success: false,
              p_error_code: providerError.code,
              p_http_status: providerError.httpStatus,
              p_retry_after_seconds: providerError.retryAfterSeconds,
            },
          );
          if (stateError) throw new Error('Provider failure status could not be recorded');
          const { error: providerLogError } = await serviceClient.from('auto_apply_activity_logs').insert({
            candidate_id: task.candidate_id,
            actor_type: 'worker',
            action: 'PROVIDER_PROCESSING',
            entity_type: 'auto_apply_discovery_provider',
            entity_id: task.id,
            details: { providerId, status: providerError.code, errorCode: providerError.code },
          });
          if (providerLogError) throw new Error('Provider failure activity could not be recorded');
          throw providerError;
        }

        const { error: providerSuccessError } = await serviceClient.rpc(
          'auto_apply_record_discovery_provider_result',
          {
            p_provider_id: providerId,
            p_success: true,
            p_error_code: null,
            p_http_status: null,
            p_retry_after_seconds: null,
          },
        );
        if (providerSuccessError) throw new Error('Provider success status could not be recorded');
        const { error: providerLogError } = await serviceClient.from('auto_apply_activity_logs').insert({
          candidate_id: task.candidate_id,
          actor_type: 'worker',
          action: 'PROVIDER_PROCESSING',
          entity_type: 'auto_apply_discovery_provider',
          entity_id: task.id,
          details: { providerId, status: 'SUCCESS', jobsFound: page.jobs.length },
        });
        if (providerLogError) throw new Error('Provider success activity could not be recorded');

        const jobs: DiscoveryJob[] = page.jobs.filter((job) =>
          validateDiscoveryProvenance(job, allowedDomains).valid
          && job.providerId === providerId
          && !job.sourceProvenance.synthetic
          && (!job.expiresAt || Date.parse(job.expiresAt) > Date.now()));
        const matches = calculateMatches(candidate, jobs);

        const { data: stillEligible, error: persistenceEligibilityError } = await serviceClient.rpc(
          'auto_apply_background_discovery_eligible',
          { p_candidate_id: task.candidate_id },
        );
        if (persistenceEligibilityError) throw new Error('Candidate persistence eligibility recheck failed');
        if (stillEligible !== true) {
          await finish('FAILED', 'ELIGIBILITY_CHANGED');
          return;
        }

        if (matches.length) {
          const { error: persistenceError } = await serviceClient.rpc(
            'auto_apply_upsert_background_discovery_matches',
            {
              p_candidate_id: task.candidate_id,
              p_provider_id: providerId,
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
            },
          );
          if (persistenceError) throw new Error('External matching persistence failed');
          const { error: decisionError } = await serviceClient.rpc(
            'auto_apply_evaluate_automatic_decisions',
            { p_candidate_id: task.candidate_id },
          );
          if (decisionError) throw new Error('Automatic application decision evaluation failed');
        }

        await finish(
          'SUCCEEDED',
          null,
          jobs.length,
          matches.length,
          null,
          page.nextPageToken,
        );
      } catch (error) {
        const providerError = errorFromUnknown(error);
        const retryable = isRetryableBackgroundFailure(providerError.code);
        const outcome = retryable ? 'RETRY' : 'FAILED';
        const retryAfter = retryable
          ? backgroundRetryDelaySeconds(task.attempt_count, providerError.retryAfterSeconds)
          : null;
        await finish(
          outcome,
          providerError.code,
          0,
          0,
          retryAfter,
        );
      }
    };

    await mapWithConcurrency(tasks, 3, processTask);
    const { error: purgeError } = await serviceClient.rpc('auto_apply_purge_discovery_history');
    if (purgeError) throw new Error('Discovery retention cleanup failed');

    const { error: finishRunError } = await serviceClient
      .from('auto_apply_worker_runs')
      .update({
        status: 'SUCCEEDED',
        completed_at: new Date().toISOString(),
        operation_count: started,
        sanitized_summary: { tasksClaimed: started, tasksCompleted: completed, tasksFailed: failed },
      })
      .eq('id', runId);
    if (finishRunError) throw new Error('Worker run completion could not be recorded');

    return response({
      success: true,
      tasksScheduled,
      tasksClaimed: started,
      tasksCompleted: completed,
      tasksFailed: failed,
    });
  } catch {
    if (runId) {
      const { error: runUpdateError } = await serviceClient.from('auto_apply_worker_runs').update({
        status: 'FAILED',
        completed_at: new Date().toISOString(),
        operation_count: started,
        sanitized_summary: { tasksClaimed: started, tasksCompleted: completed, tasksFailed: failed },
      }).eq('id', runId);
      if (runUpdateError) {
        console.error('[auto-apply-worker] failed to persist worker failure status');
      }
    }
    console.error('[auto-apply-worker] execution failed', { errorCode: 'REQUEST_FAILED' });
    return response({ error: 'Background discovery could not be completed' }, 500);
  }
});
