import {
  normalizeDiscoveryJob,
  type CandidateMatchingProfile,
  type DiscoveryJob,
  type DiscoveryProviderId,
} from './matching.ts';

export const EXTERNAL_DISCOVERY_PROVIDERS = [
  'adzuna',
  'greenhouse',
  'lever',
  'ashby',
] as const satisfies readonly DiscoveryProviderId[];

export type ExternalDiscoveryProviderId = typeof EXTERNAL_DISCOVERY_PROVIDERS[number];

export type DiscoveryProviderQuery = {
  candidate: CandidateMatchingProfile;
  pageToken?: string | null;
};

export type DiscoveryProviderPage = {
  jobs: DiscoveryJob[];
  nextPageToken: string | null;
  requestsMade: number;
};

export type DiscoveryProviderErrorCode =
  | 'PROVIDER_DISABLED'
  | 'RATE_LIMITED'
  | 'AUTHENTICATION'
  | 'AUTHORIZATION'
  | 'TEMPORARY_FAILURE'
  | 'INVALID_RESPONSE'
  | 'REQUEST_FAILED';

export class DiscoveryProviderError extends Error {
  readonly code: DiscoveryProviderErrorCode;
  readonly httpStatus: number | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    code: DiscoveryProviderErrorCode,
    httpStatus: number | null = null,
    retryAfterSeconds: number | null = null,
  ) {
    super(code);
    this.name = 'DiscoveryProviderError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export type ExternalDiscoveryConfig = {
  providerAllowlist: readonly string[];
  allowedDomains?: Partial<Record<ExternalDiscoveryProviderId, readonly string[]>>;
  maxConfiguredBoards?: number;
  adzunaAppId?: string;
  adzunaAppKey?: string;
  greenhouseBoardTokens?: readonly string[];
  leverSiteNames?: readonly string[];
  ashbyBoardNames?: readonly string[];
};

export type ExternalDiscoveryDependencies = {
  fetcher?: typeof fetch;
  authorizeRequest: (providerId: ExternalDiscoveryProviderId) => Promise<boolean>;
  maxAttempts?: number;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => string;
};

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_PROVIDER_JOBS = 50;
const PAGE_SIZE = 50;
const MAX_CONFIGURED_BOARDS = 5;

const providerDomains: Record<ExternalDiscoveryProviderId, string[]> = {
  adzuna: ['adzuna.com', 'adzuna.co.in', 'adzuna.in', 'adzuna.co.uk'],
  greenhouse: ['boards.greenhouse.io'],
  lever: ['jobs.lever.co', 'jobs.eu.lever.co'],
  ashby: ['jobs.ashbyhq.com'],
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};

const stringValue = (value: unknown, limit = 500): string | null =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null;

const sourceIdentifier = (value: unknown): string | null => {
  if (typeof value === 'string' && value.trim()) return value.trim().slice(0, 200);
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
};

const finiteNumber = (value: unknown): number | null => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const normalizeEmploymentInput = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const normalized = value.toLowerCase().replace(/[\s_-]+/g, '');
  if (['fulltime', 'permanent'].includes(normalized)) return 'full_time';
  if (normalized === 'parttime') return 'part_time';
  if (['intern', 'internship'].includes(normalized)) return 'internship';
  if (['temporary', 'temp'].includes(normalized)) return 'temporary';
  if (normalized === 'contract') return 'contract';
  return null;
};

const parsePage = (pageToken: string | null | undefined): number => {
  if (!pageToken || !/^[1-9]\d{0,3}$/.test(pageToken)) return 1;
  return Math.min(Number(pageToken), 1000);
};

const normalizedList = (values: readonly string[]): string[] =>
  [...new Set(values.map((value) => value.trim()).filter(Boolean))].slice(0, 20);

const searchTerms = (candidate: CandidateMatchingProfile): string[] =>
  normalizedList([
    ...candidate.preferredJobTitles.slice(0, 5),
    ...candidate.primarySkills.slice(0, 8),
    ...(candidate.skills ?? []).slice(0, 8),
  ]).slice(0, 12);

const searchText = (candidate: CandidateMatchingProfile): string => {
  const terms = searchTerms(candidate);
  if (terms.length) return terms.join(' ').slice(0, 240);
  return stringValue(candidate.currentDesignation, 120) ?? '';
};

const includesSearchTerm = (job: Record<string, unknown>, candidate: CandidateMatchingProfile): boolean => {
  const terms = searchTerms(candidate).map((term) => term.toLowerCase());
  if (!terms.length) return true;
  const text = [
    stringValue(job.title, 240),
    stringValue(job.descriptionPlain, 12000),
    stringValue(job.description, 12000),
    stringValue(job.content, 12000),
  ].filter(Boolean).join(' ').toLowerCase();
  return terms.some((term) => text.includes(term.toLowerCase()));
};

const normalizeJobs = (
  providerId: ExternalDiscoveryProviderId,
  rows: readonly unknown[],
  mapJob: (value: Record<string, unknown>) => Record<string, unknown> | null,
  now: string,
  allowedDomains: readonly string[],
): DiscoveryJob[] => {
  const jobs: DiscoveryJob[] = [];
  for (const row of rows.slice(0, MAX_PROVIDER_JOBS * 2)) {
    if (!isRecord(row)) continue;
    const mapped = mapJob(row);
    if (!mapped) continue;
    mapped.sourceJobId = sourceIdentifier(mapped.sourceJobId);
    if (!mapped.sourceJobId) continue;
    mapped.lastVerifiedAt ??= now;
    const normalized = normalizeDiscoveryJob(providerId, mapped, {
      allowedDomains,
      observedAt: now,
    });
    if (normalized.ok && normalized.job.canonicalJobUrl) jobs.push(normalized.job);
    if (jobs.length >= MAX_PROVIDER_JOBS) break;
  }
  return jobs;
};

const retryAfterSeconds = (value: string | null, nowMilliseconds: number): number | null => {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - nowMilliseconds) / 1000)) : null;
};

const fetchJson = async (
  providerId: ExternalDiscoveryProviderId,
  url: string,
  dependencies: ExternalDiscoveryDependencies,
): Promise<unknown> => {
  const fetcher = dependencies.fetcher ?? fetch;
  const sleep = dependencies.sleep ?? ((milliseconds: number) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)));
  let lastError = new DiscoveryProviderError('REQUEST_FAILED');
  const maxAttempts = Math.min(3, Math.max(1, Math.floor(dependencies.maxAttempts ?? 3)));
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (!await dependencies.authorizeRequest(providerId)) {
      throw new DiscoveryProviderError('RATE_LIMITED');
    }

    let response: Response;
    try {
      response = await fetcher(url, {
        headers: { Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      lastError = new DiscoveryProviderError('TEMPORARY_FAILURE');
      if (attempt < maxAttempts - 1) await sleep(250 * (2 ** attempt));
      continue;
    }

    if (!response.ok) {
      const retryAfter = retryAfterSeconds(response.headers.get('retry-after'), Date.now());
      const retryable = response.status === 429 || response.status >= 500;
      const code: DiscoveryProviderErrorCode = response.status === 429
        ? 'RATE_LIMITED'
        : response.status === 401
          ? 'AUTHENTICATION'
          : response.status === 403
            ? 'AUTHORIZATION'
            : response.status >= 500
              ? 'TEMPORARY_FAILURE'
              : 'REQUEST_FAILED';
      lastError = new DiscoveryProviderError(code, response.status, retryAfter);
      if (retryable && attempt < maxAttempts - 1) {
        const delay = Math.min(5000, Math.max(250 * (2 ** attempt), (retryAfter ?? 0) * 1000));
        if (delay < 5000 || (retryAfter ?? 0) <= 5) await sleep(delay);
        else break;
        continue;
      }
      break;
    }

    const body = await response.text();
    if (body.length > MAX_RESPONSE_BYTES) {
      throw new DiscoveryProviderError('INVALID_RESPONSE', response.status);
    }
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new DiscoveryProviderError('INVALID_RESPONSE', response.status);
    }
  }
  throw lastError;
};

const mapAdzunaJob = (value: Record<string, unknown>): Record<string, unknown> | null => {
  const location = record(value.location);
  const company = record(value.company);
  const category = record(value.category);
  const areas = Array.isArray(location.area) ? location.area : [];
  const country = areas.find((area) => typeof area === 'string') as string | undefined;
  return {
    sourceJobId: value.id,
    title: value.title,
    companyName: company.display_name,
    description: value.description,
    location: location.display_name,
    country,
    canonicalJobUrl: value.redirect_url,
    applicationUrl: value.redirect_url,
    sourceUrl: value.redirect_url,
    postedAt: value.created,
    salaryMin: value.salary_min,
    salaryMax: value.salary_max,
    employmentType: normalizeEmploymentInput(value.contract_time ?? value.contract_type),
    industry: category.label,
  };
};

const mapGreenhouseJob = (value: Record<string, unknown>): Record<string, unknown> | null => ({
  sourceJobId: value.id,
  title: value.title,
  description: value.content,
  location: record(value.location).name,
  canonicalJobUrl: value.absolute_url,
  applicationUrl: value.absolute_url,
  sourceUrl: value.absolute_url,
  postedAt: value.first_published,
});

const mapLeverJob = (value: Record<string, unknown>): Record<string, unknown> | null => {
  const categories = record(value.categories);
  const salary = record(value.salaryRange);
  const allLocations = Array.isArray(categories.allLocations)
    ? categories.allLocations.filter((location): location is string => typeof location === 'string').join(', ')
    : categories.location;
  return {
    sourceJobId: value.id,
    title: value.text,
    description: value.descriptionPlain ?? value.description,
    location: allLocations,
    country: value.country,
    canonicalJobUrl: value.hostedUrl,
    applicationUrl: value.applyUrl,
    sourceUrl: value.hostedUrl,
    postedAt: value.createdAt,
    salaryMin: salary.min,
    salaryMax: salary.max,
    salaryCurrency: salary.currency,
    salaryPeriod: salary.interval,
    workMode: value.workplaceType,
    employmentType: normalizeEmploymentInput(categories.commitment),
  };
};

const mapAshbyJob = (
  value: Record<string, unknown>,
  responseCompensation?: Record<string, unknown>,
): Record<string, unknown> | null => {
  const address = record(record(value.address).postalAddress);
  const secondaryLocations = Array.isArray(value.secondaryLocations) ? value.secondaryLocations : [];
  const secondaryAddress = record(record(secondaryLocations[0]).address);
  const compensation = record(value.compensation ?? responseCompensation);
  const components = Array.isArray(compensation.summaryComponents) ? compensation.summaryComponents : [];
  const salary = components.find((component) =>
    isRecord(component) && component.compensationType === 'Salary') as Record<string, unknown> | undefined;
  const country = stringValue(address.addressCountry)
    ?? stringValue(secondaryAddress.addressCountry);
  return {
    sourceJobId: value.jobUrl,
    title: value.title,
    description: value.descriptionPlain ?? value.descriptionHtml,
    location: value.location,
    country,
    canonicalJobUrl: value.jobUrl,
    applicationUrl: value.applyUrl,
    sourceUrl: value.jobUrl,
    postedAt: value.publishedAt,
    workMode: value.workplaceType,
    employmentType: normalizeEmploymentInput(value.employmentType),
    salaryMin: salary?.minValue,
    salaryMax: salary?.maxValue,
    salaryCurrency: salary?.currencyCode,
    salaryPeriod: stringValue(salary?.interval)?.match(/(hour|day|week|month|year)/i)?.[1],
  };
};

const parseArray = (value: unknown): unknown[] => {
  if (Array.isArray(value)) return value;
  if (isRecord(value) && Array.isArray(value.jobs)) return value.jobs;
  if (isRecord(value) && Array.isArray(value.results)) return value.results;
  return [];
};

const validatedBoardNames = (
  values: readonly string[] | undefined,
  maxBoards: number,
): string[] =>
  normalizedList(values ?? [])
    .filter((value) => /^[a-zA-Z0-9_-]{1,80}$/.test(value))
    .slice(0, Math.min(MAX_CONFIGURED_BOARDS, Math.max(1, maxBoards)));

const configuredBoardLimit = (config: ExternalDiscoveryConfig): number => {
  const maxBoards = config.maxConfiguredBoards;
  return typeof maxBoards === 'number' && Number.isInteger(maxBoards)
    ? Math.min(MAX_CONFIGURED_BOARDS, Math.max(1, maxBoards))
    : MAX_CONFIGURED_BOARDS;
};

const isProviderAllowed = (
  config: ExternalDiscoveryConfig,
  providerId: ExternalDiscoveryProviderId,
): boolean => config.providerAllowlist.includes(providerId);

export const createExternalDiscoveryAdapters = (
  config: ExternalDiscoveryConfig,
  dependencies: ExternalDiscoveryDependencies,
) => ({
  adzuna: {
    async search({ candidate, pageToken }: DiscoveryProviderQuery): Promise<DiscoveryProviderPage> {
      if (!isProviderAllowed(config, 'adzuna')
        || !config.adzunaAppId
        || !config.adzunaAppKey) throw new DiscoveryProviderError('PROVIDER_DISABLED');
      const page = parsePage(pageToken);
      const url = new URL(`https://api.adzuna.com/v1/api/jobs/in/search/${page}`);
      url.searchParams.set('app_id', config.adzunaAppId);
      url.searchParams.set('app_key', config.adzunaAppKey);
      url.searchParams.set('results_per_page', String(PAGE_SIZE));
      url.searchParams.set('content-type', 'application/json');
      const query = searchText(candidate);
      if (query) url.searchParams.set('what', query);
      const location = candidate.preferredLocations[0];
      if (location) url.searchParams.set('where', location.slice(0, 100));
      if (candidate.salaryMin !== null && candidate.salaryCurrency === 'INR') {
        url.searchParams.set('salary_min', String(Math.floor(candidate.salaryMin)));
      }
      const payload = await fetchJson('adzuna', url.toString(), dependencies);
      const response = record(payload);
      const results = parseArray(payload);
      const jobs = normalizeJobs(
        'adzuna',
        results,
        mapAdzunaJob,
        dependencies.now?.() ?? new Date().toISOString(),
        config.allowedDomains?.adzuna?.length ? config.allowedDomains.adzuna : providerDomains.adzuna,
      );
      const total = finiteNumber(response.count);
      return {
        jobs,
        nextPageToken: total !== null && page * PAGE_SIZE < total ? String(page + 1) : null,
        requestsMade: 1,
      };
    },
  },
  greenhouse: {
    async search({ candidate }: DiscoveryProviderQuery): Promise<DiscoveryProviderPage> {
      const boards = validatedBoardNames(config.greenhouseBoardTokens, configuredBoardLimit(config));
      if (!isProviderAllowed(config, 'greenhouse') || !boards.length) {
        throw new DiscoveryProviderError('PROVIDER_DISABLED');
      }
      const jobs: DiscoveryJob[] = [];
      let requestsMade = 0;
      for (const board of boards) {
        const url = new URL(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs`);
        url.searchParams.set('content', 'true');
        const payload = await fetchJson('greenhouse', url.toString(), dependencies);
        requestsMade += 1;
        const rows = parseArray(payload).filter((job): job is Record<string, unknown> =>
          isRecord(job) && includesSearchTerm(job, candidate));
        jobs.push(...normalizeJobs(
          'greenhouse',
          rows,
          mapGreenhouseJob,
          dependencies.now?.() ?? new Date().toISOString(),
          config.allowedDomains?.greenhouse?.length ? config.allowedDomains.greenhouse : providerDomains.greenhouse,
        ));
        if (jobs.length >= MAX_PROVIDER_JOBS) break;
      }
      return { jobs: jobs.slice(0, MAX_PROVIDER_JOBS), nextPageToken: null, requestsMade };
    },
  },
  lever: {
    async search({ candidate, pageToken }: DiscoveryProviderQuery): Promise<DiscoveryProviderPage> {
      const sites = validatedBoardNames(config.leverSiteNames, configuredBoardLimit(config));
      if (!isProviderAllowed(config, 'lever') || !sites.length) {
        throw new DiscoveryProviderError('PROVIDER_DISABLED');
      }
      const skip = pageToken && /^\d{1,6}$/.test(pageToken) ? Math.min(Number(pageToken), 100_000) : 0;
      const jobs: DiscoveryJob[] = [];
      let requestsMade = 0;
      let hasMore = false;
      for (const site of sites) {
        const url = new URL(`https://api.lever.co/v0/postings/${encodeURIComponent(site)}`);
        url.searchParams.set('skip', String(skip));
        url.searchParams.set('limit', String(PAGE_SIZE));
        url.searchParams.set('mode', 'json');
        const payload = await fetchJson('lever', url.toString(), dependencies);
        requestsMade += 1;
        const pageRows = parseArray(payload);
        hasMore ||= pageRows.length >= PAGE_SIZE;
        const rows = pageRows.filter((job): job is Record<string, unknown> =>
          isRecord(job) && includesSearchTerm(job, candidate));
        jobs.push(...normalizeJobs(
          'lever',
          rows,
          mapLeverJob,
          dependencies.now?.() ?? new Date().toISOString(),
          config.allowedDomains?.lever?.length ? config.allowedDomains.lever : providerDomains.lever,
        ));
        if (jobs.length >= MAX_PROVIDER_JOBS) break;
      }
      return {
        jobs: jobs.slice(0, MAX_PROVIDER_JOBS),
        nextPageToken: hasMore ? String(skip + PAGE_SIZE) : null,
        requestsMade,
      };
    },
  },
  ashby: {
    async search({ candidate }: DiscoveryProviderQuery): Promise<DiscoveryProviderPage> {
      const boards = validatedBoardNames(config.ashbyBoardNames, configuredBoardLimit(config));
      if (!isProviderAllowed(config, 'ashby') || !boards.length) {
        throw new DiscoveryProviderError('PROVIDER_DISABLED');
      }
      const jobs: DiscoveryJob[] = [];
      let requestsMade = 0;
      for (const board of boards) {
        const url = new URL(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}`);
        url.searchParams.set('includeCompensation', 'true');
        const payload = await fetchJson('ashby', url.toString(), dependencies);
        requestsMade += 1;
        const response = record(payload);
        const pageRows = parseArray(payload);
        const responseCompensation = pageRows.length === 1 ? record(response.compensation) : undefined;
        const rows = pageRows.filter((job): job is Record<string, unknown> =>
          isRecord(job)
          && job.isListed !== false
          && includesSearchTerm(job, candidate));
        jobs.push(...normalizeJobs(
          'ashby',
          rows,
          (job) => mapAshbyJob(job, responseCompensation),
          dependencies.now?.() ?? new Date().toISOString(),
          config.allowedDomains?.ashby?.length ? config.allowedDomains.ashby : providerDomains.ashby,
        ));
        if (jobs.length >= MAX_PROVIDER_JOBS) break;
      }
      return { jobs: jobs.slice(0, MAX_PROVIDER_JOBS), nextPageToken: null, requestsMade };
    },
  },
});

export const isExternalDiscoveryProvider = (value: string): value is ExternalDiscoveryProviderId =>
  EXTERNAL_DISCOVERY_PROVIDERS.includes(value as ExternalDiscoveryProviderId);
