import { createClient } from 'npm:@supabase/supabase-js@2';
import { authorizeBackgroundWorkerRequest } from '../_shared/auto-apply/backgroundAutomation.ts';
import { getSubmissionWorkerAvailability } from '../_shared/auto-apply/submissionWorkerPolicy.ts';
import {
  invokeIsolatedMockSubmissionAdapter,
  validateSubmissionPayload,
  type SubmissionPayload,
} from '../_shared/auto-apply/submissionAdapter.ts';

const response = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

Deno.serve(async (request) => {
  if (request.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const serviceUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const workerSecret = Deno.env.get('AUTO_APPLY_SUBMISSION_WORKER_SECRET');
  if (!serviceUrl || !serviceRoleKey || !workerSecret || workerSecret.length < 32) {
    return response({ error: 'Submission worker service configuration is unavailable' }, 503);
  }

  if (!await authorizeBackgroundWorkerRequest(
    request.headers.get('Authorization'),
    request.headers.get('x-auto-apply-worker-secret'),
    workerSecret,
  )) {
    return response({ error: 'Unauthorized worker request' }, 401);
  }

  let requestBody: Record<string, unknown> = {};
  try {
    const parsed: unknown = await request.json();
    if (!isRecord(parsed)) return response({ error: 'Worker request must be a JSON object' }, 400);
    requestBody = parsed;
  } catch {
    return response({ error: 'Invalid JSON body' }, 400);
  }

  const serviceClient = createClient(serviceUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const isolatedMockRequested = requestBody.mock === true;
  const isolatedMockEnabled = Deno.env.get('AUTO_APPLY_MOCK_SUBMISSION_ENABLED') === 'true';
  const isolatedTestEnvironment = Deno.env.get('AUTO_APPLY_ENVIRONMENT') === 'test'
    || serviceUrl.includes('127.0.0.1')
    || serviceUrl.includes('localhost');
  if (isolatedMockRequested) {
    if (!isolatedMockEnabled || !isolatedTestEnvironment) {
      return response({
        status: 'UNAVAILABLE',
        claimed: 0,
        reason: 'MOCK_ADAPTER_NOT_AUTHORIZED',
      }, 503);
    }
    const limit = Number.isInteger(requestBody.limit) ? Math.min(Math.max(Number(requestBody.limit), 1), 10) : 10;
    const workerId = `mock-submission-${crypto.randomUUID()}`;
    const { data: claimed, error: claimError } = await serviceClient.rpc(
      'auto_apply_claim_mock_submission_tasks',
      { p_worker_id: workerId, p_limit: limit, p_test_authorized: true },
    );
    if (claimError) return response({ error: 'Isolated mock submission tasks could not be claimed' }, 503);

    let finalized = 0;
    for (const queued of claimed || []) {
      if (!isRecord(queued) || typeof queued.application_id !== 'string') continue;
      const queueId = String(queued.id || '');
      const applicationId = String(queued.application_id);
      const { data: application, error: applicationError } = await serviceClient
        .from('auto_apply_applications')
        .select('*, external_job:auto_apply_external_jobs(*)')
        .eq('id', applicationId)
        .maybeSingle();
      if (applicationError || !application) continue;
      const externalJob = isRecord(application.external_job) ? application.external_job : null;
      if (!externalJob
        || String(externalJob.platform_id) !== 'fixture'
        || String(application.platform_id) !== 'fixture'
        || !String(externalJob.canonical_fingerprint).startsWith('fixture:')) continue;
      const payload: SubmissionPayload = {
        applicationId,
        candidateId: String(application.candidate_id),
        externalJobId: String(application.external_job_id),
        platformId: String(application.platform_id),
        canonicalFingerprint: String(application.canonical_job_fingerprint),
        idempotencyKey: String(queued.idempotency_key),
      };
      if (!validateSubmissionPayload(payload)) continue;
      const { data: reserveResult, error: reserveError } = await serviceClient.rpc(
        'auto_apply_reserve_daily_quota',
        {
          p_candidate_id: payload.candidateId,
          p_application_id: payload.applicationId,
          p_usage_date: new Date().toISOString().slice(0, 10),
          p_timezone: 'UTC',
        },
      );
      if (reserveError || !isRecord(reserveResult) || reserveResult.allowed !== true) continue;
      const simulatedOutcome = ['SUBMITTED','FAILED','AMBIGUOUS'].includes(String(requestBody.outcome))
        ? String(requestBody.outcome) as 'SUBMITTED' | 'FAILED' | 'AMBIGUOUS'
        : 'SUBMITTED';
      const adapterResult = invokeIsolatedMockSubmissionAdapter(payload, simulatedOutcome);
      const finalizeOutcome = adapterResult.outcome;
      const finalizeResult = await serviceClient.rpc('auto_apply_finalize_submission_task', {
        p_queue_id: queueId,
        p_application_id: applicationId,
        p_worker_id: workerId,
        p_outcome: finalizeOutcome,
        p_receipt: finalizeOutcome === 'SUBMITTED' ? adapterResult.receipt : null,
        p_sanitized_error: finalizeOutcome === 'SUBMITTED' ? null : adapterResult.sanitizedError,
      });
      if (!finalizeResult.error) finalized += 1;
    }
    return response({
      status: 'MOCK_COMPLETED',
      claimed: Array.isArray(claimed) ? claimed.length : 0,
      finalized,
    });
  }
  const { data: flags, error: flagsError } = await serviceClient
    .from('auto_apply_feature_flags')
    .select('key,enabled')
    .in('key', ['global_module','submission_worker','live_submission']);
  if (flagsError) return response({ error: 'Submission feature state could not be verified' }, 503);

  const enabled = new Set((flags || [])
    .filter((flag) => flag.enabled === true)
    .map((flag) => flag.key));
  if (!['global_module','submission_worker','live_submission'].every((key) => enabled.has(key))) {
    return response({ status: 'DISABLED', claimed: 0 });
  }

  await serviceClient.rpc('auto_apply_recover_stale_queue');

  const { data: platforms, error: platformsError } = await serviceClient
    .from('auto_apply_platform_registry')
    .select('platform_id,platform_enabled,automatic_submission_supported,integration_status,capability_statuses')
    .eq('platform_enabled', true)
    .eq('automatic_submission_supported', true)
    .eq('integration_status', 'AVAILABLE');
  if (platformsError) return response({ error: 'Submission platform authorization could not be verified' }, 503);

  const verifiedPlatforms = (platforms || []).filter((platform) =>
    isRecord(platform.capability_statuses)
    && platform.capability_statuses.candidate_application_submission === 'VERIFIED_SUPPORTED');

  const mockRequested = requestBody.mock === true;
  const mockEnabled = Deno.env.get('AUTO_APPLY_MOCK_SUBMISSION_ENABLED') === 'true';
  const testEnvironment = Deno.env.get('AUTO_APPLY_ENVIRONMENT') === 'test'
    || serviceUrl.includes('127.0.0.1')
    || serviceUrl.includes('localhost');
  const isolatedMockAdapters = mockRequested && mockEnabled && testEnvironment
    ? new Set(['fixture'])
    : new Set<string>();
  const availability = getSubmissionWorkerAvailability(
    enabled,
    verifiedPlatforms.map((platform) => String(platform.platform_id)),
    isolatedMockAdapters,
  );
  if (availability === 'NO_VERIFIED_SUBMISSION_PLATFORM') {
    return response({
      status: 'UNAVAILABLE',
      claimed: 0,
      reason: availability,
    }, 503);
  }

  if (mockRequested) {
    if (!mockEnabled || !testEnvironment) {
      return response({
        status: 'UNAVAILABLE',
        claimed: 0,
        reason: 'MOCK_ADAPTER_NOT_AUTHORIZED',
      }, 503);
    }

    const limit = Number.isInteger(requestBody.limit) ? Math.min(Math.max(Number(requestBody.limit), 1), 10) : 10;
    const workerId = `mock-submission-${crypto.randomUUID()}`;
    const { data: claimed, error: claimError } = await serviceClient.rpc(
      'auto_apply_claim_submission_tasks',
      { p_worker_id: workerId, p_limit: limit },
    );
    if (claimError) return response({ error: 'Submission tasks could not be claimed' }, 503);

    let finalized = 0;
    for (const queued of claimed || []) {
      if (!isRecord(queued) || typeof queued.application_id !== 'string') continue;
      const queueId = String(queued.id || '');
      const applicationId = String(queued.application_id);

      const { data: application, error: applicationError } = await serviceClient
        .from('auto_apply_applications')
        .select('*, external_job:auto_apply_external_jobs(*)')
        .eq('id', applicationId)
        .maybeSingle();
      if (applicationError || !application) continue;
      const externalJob = isRecord(application.external_job) ? application.external_job : null;
      if (!externalJob
        || String(externalJob.platform_id) !== 'fixture'
        || String(application.platform_id) !== 'fixture'
        || !String(externalJob.canonical_fingerprint).startsWith('fixture:')) {
        await serviceClient.rpc('auto_apply_finalize_submission_task', {
          p_queue_id: queueId,
          p_application_id: applicationId,
          p_worker_id: workerId,
          p_outcome: 'AMBIGUOUS',
          p_receipt: null,
          p_sanitized_error: 'Mock adapter rejected a non-synthetic application',
        });
        continue;
      }

      const payload: SubmissionPayload = {
        applicationId,
        candidateId: String(application.candidate_id),
        externalJobId: String(application.external_job_id),
        platformId: String(application.platform_id),
        canonicalFingerprint: String(application.canonical_job_fingerprint),
        idempotencyKey: String(queued.idempotency_key),
      };
      if (!validateSubmissionPayload(payload)) continue;

      const { data: reserveResult, error: reserveError } = await serviceClient.rpc(
        'auto_apply_reserve_daily_quota',
        {
          p_candidate_id: payload.candidateId,
          p_application_id: payload.applicationId,
          p_usage_date: new Date().toISOString().slice(0, 10),
          p_timezone: 'UTC',
        },
      );
      if (reserveError) continue;
      if (!isRecord(reserveResult) || reserveResult.allowed !== true) continue;

      const simulatedOutcome = ['SUBMITTED','FAILED','AMBIGUOUS'].includes(String(requestBody.outcome))
        ? String(requestBody.outcome) as 'SUBMITTED' | 'FAILED' | 'AMBIGUOUS'
        : 'SUBMITTED';
      const adapterResult = invokeIsolatedMockSubmissionAdapter(payload, simulatedOutcome);
      if (adapterResult.outcome === 'SUBMITTED') {
        const { error: finalizeError } = await serviceClient.rpc('auto_apply_finalize_submission_task', {
          p_queue_id: queueId,
          p_application_id: applicationId,
          p_worker_id: workerId,
          p_outcome: 'SUBMITTED',
          p_receipt: adapterResult.receipt,
          p_sanitized_error: null,
        });
        if (!finalizeError) finalized += 1;
      } else if (adapterResult.outcome === 'FAILED') {
        const { error: finalizeError } = await serviceClient.rpc('auto_apply_finalize_submission_task', {
          p_queue_id: queueId,
          p_application_id: applicationId,
          p_worker_id: workerId,
          p_outcome: 'FAILED',
          p_receipt: null,
          p_sanitized_error: adapterResult.sanitizedError,
        });
        if (!finalizeError) finalized += 1;
      } else {
        const { error: finalizeError } = await serviceClient.rpc('auto_apply_finalize_submission_task', {
          p_queue_id: queueId,
          p_application_id: applicationId,
          p_worker_id: workerId,
          p_outcome: 'AMBIGUOUS',
          p_receipt: null,
          p_sanitized_error: adapterResult.sanitizedError,
        });
        if (!finalizeError) finalized += 1;
      }
    }

    return response({
      status: 'MOCK_COMPLETED',
      claimed: Array.isArray(claimed) ? claimed.length : 0,
      finalized,
    });
  }

  return response({
    error: 'No approved submission adapter is installed; no tasks were claimed.',
    status: 'UNAVAILABLE',
    reason: availability,
    claimed: 0,
  }, 503);
});
