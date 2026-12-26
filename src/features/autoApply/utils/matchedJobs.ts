export type MatchedJobFilters = {
  search: string;
  platform: string;
  minimumScore: number;
  eligibility: string;
  location: string;
  workMode: string;
  sortBy: 'score' | 'newest' | 'company';
};

export type MatchedJobItem = {
  id?: string;
  external_job_id?: string;
  external_job?: Record<string, unknown> | null;
  match_score?: number | null;
  eligibility_status?: string | null;
};

const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';
const normalize = (value: unknown): string => text(value).toLowerCase();
const jobValue = (job: MatchedJobItem, key: string): unknown => job.external_job?.[key];

const title = (job: MatchedJobItem): string => text(jobValue(job, 'title'));
const company = (job: MatchedJobItem): string => text(jobValue(job, 'company_name'));
const score = (job: MatchedJobItem): number =>
  typeof job.match_score === 'number' && Number.isFinite(job.match_score) ? job.match_score : -1;

const postedTime = (job: MatchedJobItem): number => {
  const value = jobValue(job, 'posted_at') ?? jobValue(job, 'postedAt');
  if (typeof value !== 'string') return 0;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : 0;
};

const compareText = (left: string, right: string): number => {
  const normalizedLeft = normalize(left);
  const normalizedRight = normalize(right);
  return normalizedLeft < normalizedRight ? -1 : normalizedLeft > normalizedRight ? 1 : 0;
};

export const filterAndSortMatchedJobs = <T extends MatchedJobItem>(
  jobs: readonly T[],
  filters: MatchedJobFilters,
): T[] => {
  const query = normalize(filters.search);
  const locationQuery = normalize(filters.location);
  const workMode = normalize(filters.workMode).replace(/[_-]/g, '');
  const minimumScore = Math.min(100, Math.max(0, Number(filters.minimumScore) || 0));

  const filtered = jobs.filter((job) => {
    const listingTitle = normalize(title(job));
    const listingCompany = normalize(company(job));
    const listingLocation = normalize(`${text(jobValue(job, 'location'))} ${text(jobValue(job, 'country'))}`);
    const listingPlatform = text(jobValue(job, 'platform_id'));
    const listingWorkMode = normalize(jobValue(job, 'work_mode')).replace(/[_-]/g, '') || 'unknown';
    const listingEligibility = normalize(job.eligibility_status);

    return (!query || listingTitle.includes(query) || listingCompany.includes(query))
      && (!filters.platform || listingPlatform === filters.platform)
      && score(job) >= minimumScore
      && (!filters.eligibility || listingEligibility === normalize(filters.eligibility))
      && (!locationQuery || listingLocation.includes(locationQuery))
      && (!workMode || listingWorkMode === workMode);
  });

  return filtered.sort((left, right) => {
    if (filters.sortBy === 'newest') {
      return postedTime(right) - postedTime(left)
        || compareText(title(left), title(right))
        || compareText(left.external_job_id ?? left.id ?? '', right.external_job_id ?? right.id ?? '');
    }
    if (filters.sortBy === 'company') {
      return compareText(company(left), company(right))
        || compareText(title(left), title(right))
        || compareText(left.external_job_id ?? left.id ?? '', right.external_job_id ?? right.id ?? '');
    }
    return score(right) - score(left)
      || compareText(title(left), title(right))
      || compareText(left.external_job_id ?? left.id ?? '', right.external_job_id ?? right.id ?? '');
  });
};

export const paginateMatchedJobs = <T>(items: readonly T[], page: number, pageSize: number): T[] => {
  const safePage = Math.max(1, Math.floor(page));
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const start = (safePage - 1) * safePageSize;
  return items.slice(start, start + safePageSize);
};
