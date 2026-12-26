import {
  isExpired,
  normalizeProviderRecord,
  retryAfterSeconds,
  validateApplicationUrl,
  validateProviderRecord,
  type DiscoveryPage,
  type DiscoveryProvider,
  type DiscoveryProviderResult,
} from './contracts.ts';
import { createSyntheticJobRecords } from './fixtureJobs.ts';

export type FixtureRuntime = 'development' | 'test' | 'production';

const error = <T>(
  code: 'INVALID_REQUEST' | 'JOB_NOT_FOUND' | 'PROVIDER_DISABLED',
  message: string,
): DiscoveryProviderResult<T> => ({
  ok: false,
  error: { code, message, retryAfterSeconds: null },
});

export const createFixtureDiscoveryProvider = (
  runtime: FixtureRuntime,
  now: () => number = Date.now,
): DiscoveryProvider => {
  if (runtime === 'production') {
    throw new Error('Synthetic discovery fixtures are unavailable in production.');
  }

  const records = createSyntheticJobRecords(now());
  const capabilities = {
    enabled: true,
    discovery: true,
    jobDetails: true,
    pagination: true,
    rateLimitMetadata: true,
    allowedDomains: [] as readonly string[],
  };

  return {
    providerId: 'fixture',
    capabilities,
    async discoverJobs(request): Promise<DiscoveryProviderResult<DiscoveryPage>> {
      const pageSize = Math.min(Math.max(Math.trunc(request.pageSize), 1), 50);
      const offset = request.cursor === null ? 0 : Number(request.cursor);
      if (!Number.isInteger(offset) || offset < 0) return error('INVALID_REQUEST', 'Invalid fixture cursor.');
      const query = request.query?.trim().toLowerCase();
      const filtered = query
        ? records.filter((record) =>
          [record.title, record.companyName, record.location, record.country]
            .some((value) => typeof value === 'string' && value.toLowerCase().includes(query)))
        : records;
      const pageRecords = filtered.slice(offset, offset + pageSize);
      const nextOffset = offset + pageRecords.length;
      return {
        ok: true,
        value: {
          records: pageRecords,
          nextCursor: nextOffset < filtered.length ? String(nextOffset) : null,
        },
      };
    },
    async getJobDetails(sourceJobId) {
      const record = records
        .filter((job) => job.id === sourceJobId)
        .sort((left, right) => String(right.lastVerifiedAt ?? '').localeCompare(String(left.lastVerifiedAt ?? '')))[0];
      return record
        ? { ok: true, value: record }
        : error('JOB_NOT_FOUND', 'Synthetic test job was not found.');
    },
    normalize(record, observedAt) {
      return normalizeProviderRecord('fixture', record, [], observedAt);
    },
    validateProvenance(job) {
      const result = validateProviderRecord(job, capabilities.allowedDomains);
      return result.ok ? { valid: true, reasons: [] } : { valid: false, reasons: [result.error.code] };
    },
    validateApplicationUrl(applicationUrl) {
      return validateApplicationUrl(applicationUrl, capabilities.allowedDomains);
    },
    isExpired(job, asOf) {
      return isExpired(job, asOf ?? now());
    },
    nextPage(page) {
      return page.nextCursor;
    },
    retryAfterSeconds,
  };
};
