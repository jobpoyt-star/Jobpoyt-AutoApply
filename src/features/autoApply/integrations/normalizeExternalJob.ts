import {
  adapterFailure,
  type AdapterResult,
  type NormalizedExternalJob,
  type PlatformId,
} from './types.ts';
import { validatePlatformJobUrl } from './platformUrl.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const safeText = (value: unknown, limit: number): string | null => {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
  return text || null;
};

const safeNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

const safeDate = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
};

const safeStringArray = (value: unknown, maxItems: number, maxLength: number): string[] =>
  Array.isArray(value)
    ? value.slice(0, maxItems).map((item) => safeText(item, maxLength)).filter((item): item is string => Boolean(item))
    : [];

export const normalizeExternalJob = (
  platformId: PlatformId,
  allowedDomains: readonly string[],
  input: unknown,
  receivedAt = new Date().toISOString(),
): AdapterResult<NormalizedExternalJob> => {
  if (!isRecord(input)) {
    return { ok: false, error: adapterFailure('INVALID_REQUEST', 'External job data must be an object.') };
  }

  const externalJobId = safeText(input.externalJobId ?? input.platformJobId ?? input.id, 200);
  const title = safeText(input.title, 240);
  const canonicalUrl = validatePlatformJobUrl(
    input.canonicalJobUrl ?? input.jobUrl ?? input.url,
    allowedDomains,
  );
  if (!externalJobId || !title || !canonicalUrl.ok) {
    return {
      ok: false,
      error: canonicalUrl.ok
        ? adapterFailure('INVALID_REQUEST', 'The external job is missing its source ID or title.')
        : canonicalUrl.error,
    };
  }

  const applicationUrlValue = input.applicationUrl;
  let applicationUrl: string | null = null;
  if (applicationUrlValue !== null && applicationUrlValue !== undefined && applicationUrlValue !== '') {
    const safeApplicationUrl = validatePlatformJobUrl(applicationUrlValue, allowedDomains);
    if (!safeApplicationUrl.ok) return { ok: false, error: safeApplicationUrl.error };
    applicationUrl = safeApplicationUrl.value;
  }

  const minimumExperienceYears = safeNumber(input.minimumExperienceYears);
  const maximumExperienceYears = safeNumber(input.maximumExperienceYears);
  const salaryMin = safeNumber(input.salaryMin);
  const salaryMax = safeNumber(input.salaryMax);
  if ((minimumExperienceYears !== null && maximumExperienceYears !== null
      && maximumExperienceYears < minimumExperienceYears)
    || (salaryMin !== null && salaryMax !== null && salaryMax < salaryMin)) {
    return { ok: false, error: adapterFailure('INVALID_REQUEST', 'The external job contains inconsistent range values.') };
  }

  const applicationMethod = input.applicationMethod === 'API' || input.applicationMethod === 'REDIRECT'
    ? input.applicationMethod
    : 'UNKNOWN';

  return {
    ok: true,
    value: {
      platformId,
      externalJobId,
      canonicalJobUrl: canonicalUrl.value,
      applicationUrl,
      title,
      companyName: safeText(input.companyName, 240),
      companyLogoUrl: null,
      description: safeText(input.description, 20000),
      requiredSkills: safeStringArray(input.requiredSkills, 100, 120),
      preferredSkills: safeStringArray(input.preferredSkills, 100, 120),
      minimumExperienceYears,
      maximumExperienceYears,
      location: safeText(input.location, 300),
      workMode: safeText(input.workMode, 80),
      employmentType: safeText(input.employmentType, 100),
      salaryMin,
      salaryMax,
      salaryCurrency: safeText(input.salaryCurrency, 8)?.toUpperCase() ?? null,
      postedAt: safeDate(input.postedAt),
      expiresAt: safeDate(input.expiresAt),
      screeningRequirements: safeStringArray(input.screeningRequirements, 100, 500),
      applicationMethod,
      lastVerifiedAt: safeDate(input.lastVerifiedAt),
      sourceProvenance: {
        platformId,
        externalJobId,
        receivedAt,
      },
    },
  };
};
