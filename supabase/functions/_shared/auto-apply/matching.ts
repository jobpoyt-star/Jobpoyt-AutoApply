export const MATCH_ALGORITHM_VERSION = 'deterministic-v1';

export const DISCOVERY_PROVIDER_IDS = [
  'fixture',
  'adzuna',
  'greenhouse',
  'lever',
  'ashby',
  'linkedin',
  'naukri',
  'indeed',
  'shine',
  'glassdoor',
  'foundit',
  'wellfound',
] as const;

export type DiscoveryProviderId = typeof DISCOVERY_PROVIDER_IDS[number];
export type EligibilityStatus = 'ELIGIBLE' | 'INELIGIBLE' | 'REVIEW_REQUIRED' | 'INSUFFICIENT_INFORMATION';
export type WorkMode = 'REMOTE' | 'HYBRID' | 'ONSITE';
export type EmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'INTERNSHIP' | 'TEMPORARY';
export type SalaryPeriod = 'HOUR' | 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';

export type SourceReference = {
  providerId: DiscoveryProviderId;
  sourceJobId: string | null;
  sourceUrl: string | null;
  observedAt: string;
};

export type DiscoveryJob = {
  providerId: DiscoveryProviderId;
  sourceJobId: string | null;
  sourceProvenance: {
    synthetic: boolean;
    references: SourceReference[];
  };
  canonicalFingerprint: string;
  dedupeConfidence: 'HIGH' | 'MEDIUM' | 'LOW';
  canonicalJobUrl: string | null;
  applicationUrl: string | null;
  title: string;
  companyName: string | null;
  description: string | null;
  requiredSkills: string[];
  preferredSkills: string[];
  mandatoryQualifications: string[];
  requiredWorkAuthorization: string[];
  minimumExperienceYears: number | null;
  maximumExperienceYears: number | null;
  maximumExperienceStrict: boolean | null;
  location: string | null;
  country: string | null;
  workMode: WorkMode | null;
  employmentType: EmploymentType | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  noticePeriodMaxDays: number | null;
  industry: string | null;
  postedAt: string | null;
  expiresAt: string | null;
  lastVerifiedAt: string | null;
  applicationMethod: 'PROVIDER_PAGE' | 'UNKNOWN';
  warnings: string[];
};

export type CandidateMatchingProfile = {
  skills: string[] | null;
  primarySkills: string[];
  secondarySkills: string[];
  relevantExperienceYears: number | null;
  totalExperienceYears: number | null;
  currentDesignation: string | null;
  education: string[] | null;
  certifications: string[] | null;
  qualifications: string[] | null;
  workAuthorization: string | null;
  country: string | null;
  city: string | null;
  willingToRelocate: boolean | null;
  preferredJobTitles: string[];
  preferredLocations: string[];
  excludedLocations: string[];
  preferredCountries: string[];
  workModes: string[];
  employmentTypes: string[];
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  salaryPeriod: SalaryPeriod | null;
  strictSalary: boolean;
  noticePeriodDays: number | null;
  excludedCompanies: string[];
  preferredCompanies: string[];
  preferredIndustries: string[];
  excludedIndustries: string[];
  minimumMatchScore: number;
  previouslyAppliedFingerprints: string[];
  previouslyAppliedSourceIds: string[];
};

export type MatchFactor = {
  weight: number;
  points: number;
  status: 'SCORED' | 'UNKNOWN';
  evidence: string[];
};

export type JobMatch = {
  job: DiscoveryJob;
  matchScore: number;
  eligibilityStatus: EligibilityStatus;
  recommended: boolean;
  category: 'EXCELLENT' | 'STRONG' | 'POTENTIAL' | 'LOW';
  scoreBreakdown: {
    skills: MatchFactor;
    experience: MatchFactor;
    role: MatchFactor;
    location: MatchFactor;
    salary: MatchFactor;
    availability: MatchFactor;
  };
  matchedSkills: string[];
  relatedSkills: string[];
  missingRequiredSkills: string[];
  missingPreferredSkills: string[];
  reasons: string[];
  reviewReasons: string[];
  algorithmVersion: string;
  inputFingerprint: string;
  calculatedAt: string;
};

export type NormalizeDiscoveryOptions = {
  allowedDomains?: readonly string[];
  observedAt?: string;
};

export type NormalizeDiscoveryResult =
  | { ok: true; job: DiscoveryJob }
  | { ok: false; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const safeText = (value: unknown, limit: number): string | null => {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
  return text || null;
};

const normalizeText = (value: string | null | undefined): string =>
  (value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

const safeNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};

const safeDate = (value: unknown): string | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
};

const safeBoolean = (value: unknown): boolean | null =>
  typeof value === 'boolean' ? value : null;

const safeStringArray = (value: unknown, maxItems = 80, maxLength = 160): string[] =>
  Array.isArray(value)
    ? [...new Set(value
      .slice(0, maxItems)
      .map((item) => safeText(item, maxLength))
      .filter((item): item is string => Boolean(item)))]
    : [];

const normalizeEnum = <T extends string>(
  value: unknown,
  aliases: Readonly<Record<string, T>>,
): T | null => {
  if (typeof value !== 'string') return null;
  const key = normalizeText(value).replace(/\s/g, '_');
  return aliases[key] ?? null;
};

const normalizeWorkMode = (value: unknown): WorkMode | null =>
  normalizeEnum<WorkMode>(value, {
    remote: 'REMOTE',
    fully_remote: 'REMOTE',
    hybrid: 'HYBRID',
    onsite: 'ONSITE',
    on_site: 'ONSITE',
    in_person: 'ONSITE',
  });

const normalizeEmploymentType = (value: unknown): EmploymentType | null =>
  normalizeEnum<EmploymentType>(value, {
    full_time: 'FULL_TIME',
    permanent: 'FULL_TIME',
    part_time: 'PART_TIME',
    contract: 'CONTRACT',
    internship: 'INTERNSHIP',
    intern: 'INTERNSHIP',
    temporary: 'TEMPORARY',
  });

const normalizeSalaryPeriod = (value: unknown): SalaryPeriod | null =>
  normalizeEnum<SalaryPeriod>(value, {
    hour: 'HOUR',
    hourly: 'HOUR',
    day: 'DAY',
    daily: 'DAY',
    week: 'WEEK',
    weekly: 'WEEK',
    month: 'MONTH',
    monthly: 'MONTH',
    year: 'YEAR',
    yearly: 'YEAR',
    annual: 'YEAR',
    annually: 'YEAR',
  });

const normalizeApprovedUrl = (
  value: unknown,
  allowedDomains: readonly string[],
): string | null => {
  if (typeof value !== 'string' || !value.trim() || allowedDomains.length === 0) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443') return null;
    const hostname = url.hostname.toLowerCase();
    const isAllowed = allowedDomains.some((domain) => {
      const normalizedDomain = domain.trim().toLowerCase().replace(/^\.+|\.+$/g, '');
      return normalizedDomain.length > 0
        && (hostname === normalizedDomain || hostname.endsWith(`.${normalizedDomain}`));
    });
    if (!isAllowed) return null;
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|ref|source|tracking)$/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch {
    return null;
  }
};

const stableString = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(stableString).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableString(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

const fingerprintFor = (
  providerId: DiscoveryProviderId,
  sourceJobId: string | null,
  canonicalJobUrl: string | null,
  title: string,
  companyName: string | null,
  location: string | null,
  country: string | null,
  postedAt: string | null,
  description: string | null,
): { fingerprint: string; confidence: DiscoveryJob['dedupeConfidence'] } => {
  if (canonicalJobUrl) {
    return {
      fingerprint: `url:v1:${stableString([canonicalJobUrl, postedAt?.slice(0, 10) ?? null])}`,
      confidence: 'HIGH',
    };
  }
  if (sourceJobId) {
    return { fingerprint: `source:v1:${providerId}:${normalizeText(sourceJobId)}`, confidence: 'HIGH' };
  }
  const normalizedCompany = normalizeText(companyName);
  const normalizedTitle = normalizeText(title);
  const normalizedLocation = normalizeText(location);
  const postedDay = postedAt?.slice(0, 10) ?? null;
  const normalizedDescription = normalizeText(description);
  const contentKey = stableString([
    normalizedCompany,
    normalizedTitle,
    normalizedLocation,
    normalizeText(country),
    postedDay,
    normalizedDescription,
  ]);
  return {
    fingerprint: `unverified:v1:${providerId}:${contentKey}`,
    confidence: 'LOW',
  };
};

export const normalizeDiscoveryJob = (
  providerId: DiscoveryProviderId,
  input: unknown,
  options: NormalizeDiscoveryOptions = {},
): NormalizeDiscoveryResult => {
  if (!DISCOVERY_PROVIDER_IDS.includes(providerId)) return { ok: false, reason: 'Unknown discovery provider.' };
  if (!isRecord(input)) return { ok: false, reason: 'Job record must be an object.' };

  const title = safeText(input.title, 240);
  if (!title) return { ok: false, reason: 'Job title is required.' };

  const sourceJobId = safeText(input.sourceJobId ?? input.externalJobId ?? input.id, 200);
  const allowedDomains = options.allowedDomains ?? [];
  const rawCanonicalUrl = input.canonicalJobUrl ?? input.jobUrl ?? input.url;
  const canonicalJobUrl = normalizeApprovedUrl(rawCanonicalUrl, allowedDomains);
  const rawApplicationUrl = input.applicationUrl;
  const applicationUrl = normalizeApprovedUrl(rawApplicationUrl, allowedDomains);
  const rawSourceUrl = input.sourceUrl;
  const sourceUrl = normalizeApprovedUrl(rawSourceUrl, allowedDomains);

  if (typeof rawApplicationUrl === 'string' && rawApplicationUrl.trim()) {
    try {
      const parsed = new URL(rawApplicationUrl);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
        return { ok: false, reason: 'Application URL must be a safe HTTPS URL.' };
      }
    } catch {
      return { ok: false, reason: 'Application URL is invalid.' };
    }
  }

  const minimumExperienceYears = safeNumber(input.minimumExperienceYears ?? input.minimumExperience);
  const maximumExperienceYears = safeNumber(input.maximumExperienceYears ?? input.maximumExperience);
  const salaryMin = safeNumber(input.salaryMin);
  const salaryMax = safeNumber(input.salaryMax);
  if ((minimumExperienceYears !== null && maximumExperienceYears !== null
      && maximumExperienceYears < minimumExperienceYears)
    || (salaryMin !== null && salaryMax !== null && salaryMax < salaryMin)) {
    return { ok: false, reason: 'Job record contains inconsistent numeric ranges.' };
  }

  const observedAt = safeDate(options.observedAt) ?? new Date().toISOString();
  const postedAt = safeDate(input.postedAt);
  const expiresAt = safeDate(input.expiresAt);
  const lastVerifiedAt = safeDate(input.lastVerifiedAt);
  const companyName = safeText(input.companyName ?? input.company, 240);
  const description = safeText(input.description, 12000);
  const location = safeText(input.location, 300);
  const country = safeText(input.country, 100);
  const warnings: string[] = [];
  if (typeof rawCanonicalUrl === 'string' && rawCanonicalUrl && !canonicalJobUrl) warnings.push('JOB_URL_UNVERIFIED');
  if (typeof rawApplicationUrl === 'string' && rawApplicationUrl && !applicationUrl) warnings.push('APPLICATION_URL_UNVERIFIED');
  if (typeof rawSourceUrl === 'string' && rawSourceUrl && !sourceUrl) warnings.push('SOURCE_URL_UNVERIFIED');
  if (!companyName) warnings.push('COMPANY_UNKNOWN');
  if (!location) warnings.push('LOCATION_UNKNOWN');
  if (salaryMin === null && salaryMax === null) warnings.push('SALARY_UNKNOWN');

  const { fingerprint, confidence } = fingerprintFor(
    providerId,
    sourceJobId,
    canonicalJobUrl,
    title,
    companyName,
    location,
    country,
    postedAt,
    description,
  );
  const salaryCurrencyValue = safeText(input.salaryCurrency, 3)?.toUpperCase() ?? null;
  const salaryCurrency = salaryCurrencyValue && /^[A-Z]{3}$/.test(salaryCurrencyValue)
    ? salaryCurrencyValue
    : null;

  return {
    ok: true,
    job: {
      providerId,
      sourceJobId,
      sourceProvenance: {
        synthetic: providerId === 'fixture',
        references: [{
          providerId,
          sourceJobId,
          sourceUrl,
          observedAt,
        }],
      },
      canonicalFingerprint: fingerprint,
      dedupeConfidence: confidence,
      canonicalJobUrl,
      applicationUrl,
      title,
      companyName,
      description,
      requiredSkills: safeStringArray(input.requiredSkills),
      preferredSkills: safeStringArray(input.preferredSkills),
      mandatoryQualifications: safeStringArray(input.mandatoryQualifications),
      requiredWorkAuthorization: safeStringArray(input.requiredWorkAuthorization, 20, 100),
      minimumExperienceYears,
      maximumExperienceYears,
      maximumExperienceStrict: safeBoolean(input.maximumExperienceStrict),
      location,
      country,
      workMode: normalizeWorkMode(input.workMode),
      employmentType: normalizeEmploymentType(input.employmentType),
      salaryMin,
      salaryMax,
      salaryCurrency,
      salaryPeriod: normalizeSalaryPeriod(input.salaryPeriod),
      noticePeriodMaxDays: safeNumber(input.noticePeriodMaxDays),
      industry: safeText(input.industry, 120),
      postedAt,
      expiresAt,
      lastVerifiedAt,
      applicationMethod: applicationUrl ? 'PROVIDER_PAGE' : 'UNKNOWN',
      warnings,
    },
  };
};

const sourceIdentity = (job: DiscoveryJob): string | null =>
  job.sourceJobId ? `${job.providerId}:${normalizeText(job.sourceJobId)}` : null;

const verifiedUrlIdentity = (job: DiscoveryJob): string | null =>
  job.canonicalJobUrl
    ? `${job.canonicalJobUrl}|${job.postedAt?.slice(0, 10) ?? 'unknown'}`
    : null;

const latestRecord = (left: DiscoveryJob, right: DiscoveryJob): DiscoveryJob => {
  const leftTime = Date.parse(left.lastVerifiedAt ?? left.sourceProvenance.references[0]?.observedAt ?? '');
  const rightTime = Date.parse(right.lastVerifiedAt ?? right.sourceProvenance.references[0]?.observedAt ?? '');
  const selected = rightTime > leftTime ? right : left;
  const references = [...left.sourceProvenance.references, ...right.sourceProvenance.references];
  const uniqueReferences = new Map(
    references.map((reference) => [
      `${reference.providerId}:${reference.sourceJobId ?? ''}:${reference.sourceUrl ?? ''}`,
      reference,
    ]),
  );
  return {
    ...selected,
    sourceProvenance: {
      synthetic: left.sourceProvenance.synthetic && right.sourceProvenance.synthetic,
      references: [...uniqueReferences.values()].sort((a, b) =>
        `${a.providerId}:${a.sourceJobId ?? ''}`.localeCompare(`${b.providerId}:${b.sourceJobId ?? ''}`)),
    },
    warnings: [...new Set([...left.warnings, ...right.warnings])].sort(),
  };
};

export const deduplicateDiscoveryJobs = (jobs: readonly DiscoveryJob[]): DiscoveryJob[] => {
  const result: DiscoveryJob[] = [];
  const sourceKeys = new Map<string, number>();
  const urlKeys = new Map<string, number>();

  for (const job of jobs) {
    const sourceKey = sourceIdentity(job);
    const urlKey = verifiedUrlIdentity(job);
    const existingIndex = (sourceKey ? sourceKeys.get(sourceKey) : undefined)
      ?? (urlKey ? urlKeys.get(urlKey) : undefined);

    if (existingIndex !== undefined) {
      const merged = latestRecord(result[existingIndex], job);
      result[existingIndex] = {
        ...merged,
        canonicalFingerprint: urlKey
          ? `url:v1:${stableString([urlKey.split('|')[0], job.postedAt?.slice(0, 10) ?? null])}`
          : merged.canonicalFingerprint,
        dedupeConfidence: 'HIGH',
      };
      for (const reference of merged.sourceProvenance.references) {
        if (reference.sourceJobId) sourceKeys.set(`${reference.providerId}:${normalizeText(reference.sourceJobId)}`, existingIndex);
      }
      if (urlKey) urlKeys.set(urlKey, existingIndex);
      continue;
    }

    const index = result.length;
    result.push(job);
    if (sourceKey) sourceKeys.set(sourceKey, index);
    if (urlKey) urlKeys.set(urlKey, index);
  }
  return result;
};

const skillAliases: Readonly<Record<string, string>> = {
  react: 'react',
  'react js': 'react',
  'reactjs': 'react',
  node: 'node.js',
  'node js': 'node.js',
  'node.js': 'node.js',
  javascript: 'javascript',
  js: 'javascript',
  typescript: 'typescript',
  ts: 'typescript',
  postgresql: 'postgresql',
  postgres: 'postgresql',
};

const normalizeSkill = (skill: string): string => {
  const normalized = normalizeText(skill);
  return skillAliases[normalized] ?? normalized;
};

const relatedSkills: Readonly<Record<string, readonly string[]>> = {
  javascript: ['typescript'],
  typescript: ['javascript'],
  react: ['redux'],
  angular: ['rxjs'],
  'node.js': ['express'],
  postgresql: ['sql'],
};

const canonicalSet = (values: readonly string[] | null | undefined): Set<string> =>
  new Set((values ?? []).map(normalizeSkill).filter(Boolean));

const normalizeTitleForRole = (value: string | null | undefined): string =>
  normalizeText(value)
    .replace(/\b(front end|front-end)\b/g, 'frontend')
    .replace(/\b(back end|back-end)\b/g, 'backend')
    .replace(/\b(ui ux|ui\/ux)\b/g, 'design')
    .replace(/\b(engineer|developer|specialist|professional)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const roleFamily = (value: string | null | undefined): string | null => {
  const title = normalizeTitleForRole(value);
  if (!title) return null;
  if (/\b(frontend|react|angular|javascript|ui developer)\b/.test(title)) return 'frontend';
  if (/\b(full stack|fullstack)\b/.test(title)) return 'fullstack';
  if (/\b(backend|java|python|server)\b/.test(title)) return 'backend';
  if (/\b(devops|site reliability|platform engineer)\b/.test(title)) return 'devops';
  if (/\b(data analyst|business analyst|analytics)\b/.test(title)) return 'data';
  if (/\b(qa|quality assurance|test engineer)\b/.test(title)) return 'qa';
  if (/\b(design|ux|ui)\b/.test(title)) return 'design';
  return null;
};

const locationMatches = (preferred: string, job: DiscoveryJob): boolean => {
  const wanted = normalizeText(preferred);
  return Boolean(wanted && (
    wanted === normalizeText(job.location)
    || wanted === normalizeText(job.country)
    || normalizeText(job.location).includes(wanted)
  ));
};

export const parseNoticePeriodDays = (value: string | null): number | null => {
  if (!value) return null;
  const normalized = normalizeText(value);
  if (/\b(immediate|now|available immediately)\b/.test(normalized)) return 0;
  const match = normalized.match(/(\d+(?:\.\d+)?)\s*(day|days|week|weeks|month|months)/);
  if (!match) return null;
  const amount = Number(match[1]);
  const unit = match[2];
  if (!Number.isFinite(amount)) return null;
  if (unit.startsWith('day')) return Math.round(amount);
  if (unit.startsWith('week')) return Math.round(amount * 7);
  return Math.round(amount * 30);
};

const factor = (weight: number, ratio: number | null, evidence: string[] = []): MatchFactor => ({
  weight,
  points: ratio === null ? 0 : Math.round(Math.max(0, Math.min(1, ratio)) * weight * 100) / 100,
  status: ratio === null ? 'UNKNOWN' : 'SCORED',
  evidence,
});

const isExpired = (job: DiscoveryJob, asOf: number): boolean =>
  job.expiresAt !== null && Date.parse(job.expiresAt) <= asOf;

const compareTextList = (values: readonly string[], target: string): boolean =>
  values.some((value) => normalizeText(value) === normalizeText(target));

export const evaluateJobEligibility = (
  candidate: CandidateMatchingProfile,
  job: DiscoveryJob,
  asOf = Date.now(),
): { status: EligibilityStatus; reasons: string[]; reviewReasons: string[] } => {
  const reasons: string[] = [];
  const reviewReasons: string[] = [];
  let insufficientInformation = false;

  if (isExpired(job, asOf)) reasons.push('This listing has expired.');
  if (job.companyName && compareTextList(candidate.excludedCompanies, job.companyName)) {
    reasons.push('The company is on your excluded list.');
  }
  if (job.industry && compareTextList(candidate.excludedIndustries, job.industry)) {
    reasons.push('The industry is on your excluded list.');
  }
  if (job.location && candidate.excludedLocations.some((location) => locationMatches(location, job))) {
    reasons.push('The location is on your excluded list.');
  }
  if (candidate.previouslyAppliedFingerprints.includes(job.canonicalFingerprint)
    || (job.sourceJobId && candidate.previouslyAppliedSourceIds.includes(`${job.providerId}:${job.sourceJobId}`))) {
    reasons.push('An application for this listing was already recorded.');
  }

  const knownSkills = [...(candidate.skills ?? []), ...candidate.primarySkills, ...candidate.secondarySkills];
  if (job.requiredSkills.length > 0) {
    if (knownSkills.length === 0) {
      insufficientInformation = true;
      reviewReasons.push('Candidate skills are not available to verify mandatory skills.');
    } else {
      const skills = canonicalSet(knownSkills);
      const missing = job.requiredSkills.filter((skill) => !skills.has(normalizeSkill(skill)));
      if (missing.length > 0) reasons.push(`Missing mandatory skills: ${missing.join(', ')}.`);
    }
  }

  if (job.minimumExperienceYears !== null) {
    const experience = candidate.relevantExperienceYears ?? candidate.totalExperienceYears;
    if (experience === null) {
      insufficientInformation = true;
      reviewReasons.push('Relevant experience is not available to verify the minimum requirement.');
    } else if (experience < job.minimumExperienceYears) {
      reasons.push(`The role requires at least ${job.minimumExperienceYears} years of experience.`);
    }
  }
  if (job.maximumExperienceStrict === true && job.maximumExperienceYears !== null) {
    const experience = candidate.relevantExperienceYears ?? candidate.totalExperienceYears;
    if (experience === null) {
      insufficientInformation = true;
      reviewReasons.push('Experience is not available to verify the strict maximum requirement.');
    } else if (experience > job.maximumExperienceYears) {
      reasons.push(`The role has a strict maximum of ${job.maximumExperienceYears} years of experience.`);
    }
  }

  if (job.mandatoryQualifications.length > 0) {
    const candidateQualifications = [
      ...(candidate.qualifications ?? []),
      ...(candidate.certifications ?? []),
      ...(candidate.education ?? []),
    ];
    if (candidateQualifications.length === 0) {
      reviewReasons.push('Qualifications are not available to verify this requirement.');
    } else {
      const normalizedCandidate = candidateQualifications.map(normalizeText);
      const missing = job.mandatoryQualifications.filter((qualification) =>
        !normalizedCandidate.some((candidateQualification) =>
          candidateQualification.includes(normalizeText(qualification))));
      if (missing.length > 0) reasons.push(`Missing mandatory qualifications: ${missing.join(', ')}.`);
    }
  }

  if (job.requiredWorkAuthorization.length > 0) {
    if (!candidate.workAuthorization) {
      reviewReasons.push('Work authorization is not available to verify this requirement.');
    } else if (!job.requiredWorkAuthorization.some((authorization) =>
      normalizeText(candidate.workAuthorization).includes(normalizeText(authorization)))) {
      reasons.push('Your recorded work authorization does not satisfy this requirement.');
    }
  }

  if (candidate.employmentTypes.length > 0) {
    if (!job.employmentType) reviewReasons.push('Employment type is not stated.');
    else if (!candidate.employmentTypes.some((type) =>
      normalizeEmploymentType(type) === job.employmentType)) {
      reasons.push('Employment type does not match your stated preferences.');
    }
  }

  if (candidate.strictSalary) {
    if (job.salaryMin === null && job.salaryMax === null) {
      reviewReasons.push('Salary is not stated, so your strict salary requirement cannot be checked.');
    } else if (!candidate.salaryCurrency || !candidate.salaryPeriod || !job.salaryCurrency || !job.salaryPeriod
      || normalizeText(candidate.salaryCurrency) !== normalizeText(job.salaryCurrency)
      || candidate.salaryPeriod !== job.salaryPeriod) {
      reviewReasons.push('Salary currency or period is not comparable; no conversion was assumed.');
    } else {
      const candidateMinimum = candidate.salaryMin;
      const candidateMaximum = candidate.salaryMax;
      if ((candidateMinimum !== null && job.salaryMax !== null && job.salaryMax < candidateMinimum)
        || (candidateMaximum !== null && job.salaryMin !== null && job.salaryMin > candidateMaximum)) {
        reasons.push('The stated salary range does not meet your strict salary preference.');
      }
    }
  }

  const status: EligibilityStatus = reasons.length > 0
    ? 'INELIGIBLE'
    : insufficientInformation
      ? 'INSUFFICIENT_INFORMATION'
      : reviewReasons.length > 0
        ? 'REVIEW_REQUIRED'
        : 'ELIGIBLE';
  return { status, reasons, reviewReasons };
};

const skillMatches = (
  candidateSkills: readonly string[],
  requiredSkills: readonly string[],
  preferredSkills: readonly string[],
  primarySkills: readonly string[],
): { exact: string[]; related: string[]; missing: string[]; ratio: number | null } => {
  const jobSkills = [...new Set([...requiredSkills, ...preferredSkills])];
  if (candidateSkills.length === 0 || jobSkills.length === 0) {
    return { exact: [], related: [], missing: [], ratio: null };
  }
  const candidate = canonicalSet(candidateSkills);
  const primary = canonicalSet(primarySkills);
  const exact: string[] = [];
  const related: string[] = [];
  const missing: string[] = [];
  let earned = 0;
  let possible = 0;
  for (const skill of jobSkills) {
    const canonical = normalizeSkill(skill);
    const required = requiredSkills.some((requiredSkill) => normalizeSkill(requiredSkill) === canonical);
    const weight = required ? (primary.has(canonical) ? 3 : 2) : (primary.has(canonical) ? 1.5 : 1);
    possible += weight;
    if (candidate.has(canonical)) {
      exact.push(skill);
      earned += weight;
    } else if (candidateSkills.some((candidateSkill) =>
      (relatedSkills[normalizeSkill(candidateSkill)] ?? []).includes(canonical))) {
      related.push(skill);
      earned += weight * 0.5;
    } else {
      missing.push(skill);
    }
  }
  return {
    exact: [...new Set(exact)],
    related: [...new Set(related)],
    missing: [...new Set(missing)],
    ratio: possible === 0 ? null : earned / possible,
  };
};

const experienceRatio = (candidate: CandidateMatchingProfile, job: DiscoveryJob): number | null => {
  const experience = candidate.relevantExperienceYears ?? candidate.totalExperienceYears;
  if (experience === null || (job.minimumExperienceYears === null && job.maximumExperienceYears === null)) return null;
  if (job.minimumExperienceYears !== null && experience < job.minimumExperienceYears) return 0;
  if (job.maximumExperienceStrict && job.maximumExperienceYears !== null && experience > job.maximumExperienceYears) return 0;
  if (job.maximumExperienceYears !== null && experience > job.maximumExperienceYears) return 1;
  return 1;
};

const roleRatio = (
  candidate: CandidateMatchingProfile,
  job: DiscoveryJob,
): { ratio: number | null; evidence: string[] } => {
  const candidateRoles = [...candidate.preferredJobTitles, candidate.currentDesignation ?? ''].filter(Boolean);
  const evidence: string[] = [];
  let roleFit: number | null = null;
  const target = normalizeTitleForRole(job.title);
  if (candidateRoles.length > 0 && target) {
    const exact = candidateRoles.some((role) => normalizeTitleForRole(role) === target);
    const targetFamily = roleFamily(job.title);
    const families = candidateRoles.map(roleFamily).filter((family): family is string => Boolean(family));
    if (exact) {
      roleFit = 1;
      evidence.push('Exact normalized title match.');
    } else if (targetFamily && families.includes(targetFamily)) {
      roleFit = 0.8;
      evidence.push('Related role family.');
    } else if (targetFamily === 'fullstack' && families.some((family) => ['frontend', 'backend'].includes(family))) {
      roleFit = 0.5;
      evidence.push('Adjacent full-stack role family.');
    } else if (['frontend', 'backend'].includes(targetFamily ?? '') && families.includes('fullstack')) {
      roleFit = 0.5;
      evidence.push('Adjacent full-stack role family.');
    } else {
      roleFit = 0;
      evidence.push('No configured role match.');
    }
  }

  const hasCompanyPreference = candidate.preferredCompanies.length > 0;
  const hasIndustryPreference = candidate.preferredIndustries.length > 0;
  const companyKnown = Boolean(job.companyName);
  const industryKnown = Boolean(job.industry);
  const preferencesApplicable = (hasCompanyPreference && companyKnown) || (hasIndustryPreference && industryKnown);
  if (!preferencesApplicable) {
    if (roleFit === null) return { ratio: null, evidence: ['Candidate role preference or current designation is unavailable.'] };
    return { ratio: roleFit, evidence };
  }

  const preferenceScores: number[] = [];
  if (hasCompanyPreference && companyKnown) {
    const matched = compareTextList(candidate.preferredCompanies, job.companyName as string);
    preferenceScores.push(matched ? 1 : 0);
    evidence.push(matched ? 'Company matches a stated preference.' : 'Company is not on the preferred list.');
  }
  if (hasIndustryPreference && industryKnown) {
    const matched = compareTextList(candidate.preferredIndustries, job.industry as string);
    preferenceScores.push(matched ? 1 : 0);
    evidence.push(matched ? 'Industry matches a stated preference.' : 'Industry is not on the preferred list.');
  }
  const preferenceFit = preferenceScores.reduce((sum, score) => sum + score, 0) / preferenceScores.length;
  if (roleFit === null) return { ratio: preferenceFit * 0.2, evidence };
  return { ratio: roleFit * 0.8 + preferenceFit * 0.2, evidence };
};

const locationRatio = (candidate: CandidateMatchingProfile, job: DiscoveryJob): number | null => {
  const modes = new Set(candidate.workModes.map((mode) => normalizeText(mode)));
  const hasLocationPreference = candidate.preferredLocations.length > 0 || candidate.preferredCountries.length > 0;
  const hasModePreference = modes.size > 0;
  if (!hasLocationPreference && !hasModePreference) return null;
  if (job.workMode === 'REMOTE' && modes.has('remote')) return 1;
  if (job.workMode === 'HYBRID' && modes.has('hybrid')) return 1;
  if (job.workMode === 'ONSITE' && modes.has('onsite')) {
    if (candidate.preferredLocations.length === 0 && candidate.preferredCountries.length === 0) return 1;
    if (job.location && candidate.preferredLocations.some((location) => locationMatches(location, job))) return 1;
    if (job.country && candidate.preferredCountries.some((country) => normalizeText(country) === normalizeText(job.country))) return 1;
  }
  const locationMatch = job.location
    ? candidate.preferredLocations.some((location) => locationMatches(location, job))
    : false;
  const countryMatch = job.country
    ? candidate.preferredCountries.some((country) => normalizeText(country) === normalizeText(job.country))
    : false;
  if (locationMatch || countryMatch) return 1;
  if (!job.location && !job.country) return null;
  if (job.workMode && !hasModePreference) return 0;
  if (!job.workMode && hasModePreference && !hasLocationPreference) return null;
  return 0;
};

const salaryRatio = (candidate: CandidateMatchingProfile, job: DiscoveryJob): number | null => {
  if (candidate.salaryMin === null && candidate.salaryMax === null) return null;
  if (job.salaryMin === null && job.salaryMax === null) return null;
  if (!candidate.salaryCurrency || !candidate.salaryPeriod || !job.salaryCurrency || !job.salaryPeriod) return null;
  if (normalizeText(candidate.salaryCurrency) !== normalizeText(job.salaryCurrency)
    || candidate.salaryPeriod !== job.salaryPeriod) return null;
  const candidateMin = candidate.salaryMin;
  const candidateMax = candidate.salaryMax;
  const jobMin = job.salaryMin;
  const jobMax = job.salaryMax;
  const overlaps = (candidateMin === null || jobMax === null || jobMax >= candidateMin)
    && (candidateMax === null || jobMin === null || jobMin <= candidateMax);
  if (!overlaps) return 0;
  if (candidateMin !== null && jobMin !== null && jobMin >= candidateMin) return 1;
  if (candidateMax !== null && jobMax !== null && jobMax <= candidateMax) return 1;
  return 0.75;
};

const availabilityRatio = (candidate: CandidateMatchingProfile, job: DiscoveryJob): number | null => {
  if (candidate.noticePeriodDays === null || job.noticePeriodMaxDays === null) return null;
  if (candidate.noticePeriodDays <= job.noticePeriodMaxDays) return 1;
  const overBy = candidate.noticePeriodDays - job.noticePeriodMaxDays;
  return Math.max(0, 1 - overBy / Math.max(job.noticePeriodMaxDays, 1));
};

const candidateInputFingerprint = (candidate: CandidateMatchingProfile): string =>
  stableString({
    skills: candidate.skills?.map(normalizeSkill).sort() ?? null,
    primarySkills: candidate.primarySkills.map(normalizeSkill).sort(),
    secondarySkills: candidate.secondarySkills.map(normalizeSkill).sort(),
    relevantExperienceYears: candidate.relevantExperienceYears,
    totalExperienceYears: candidate.totalExperienceYears,
    currentDesignation: normalizeText(candidate.currentDesignation),
    education: candidate.education?.map(normalizeText).sort() ?? null,
    certifications: candidate.certifications?.map(normalizeText).sort() ?? null,
    qualifications: candidate.qualifications?.map(normalizeText).sort() ?? null,
    workAuthorization: normalizeText(candidate.workAuthorization),
    country: normalizeText(candidate.country),
    city: normalizeText(candidate.city),
    willingToRelocate: candidate.willingToRelocate,
    preferredJobTitles: candidate.preferredJobTitles.map(normalizeTitleForRole).sort(),
    preferredLocations: candidate.preferredLocations.map(normalizeText).sort(),
    excludedLocations: candidate.excludedLocations.map(normalizeText).sort(),
    preferredCountries: candidate.preferredCountries.map(normalizeText).sort(),
    workModes: candidate.workModes.map(normalizeText).sort(),
    employmentTypes: candidate.employmentTypes.map(normalizeText).sort(),
    salaryMin: candidate.salaryMin,
    salaryMax: candidate.salaryMax,
    salaryCurrency: candidate.salaryCurrency,
    salaryPeriod: candidate.salaryPeriod,
    strictSalary: candidate.strictSalary,
    noticePeriodDays: candidate.noticePeriodDays,
    excludedCompanies: candidate.excludedCompanies.map(normalizeText).sort(),
    preferredCompanies: candidate.preferredCompanies.map(normalizeText).sort(),
    preferredIndustries: candidate.preferredIndustries.map(normalizeText).sort(),
    excludedIndustries: candidate.excludedIndustries.map(normalizeText).sort(),
    minimumMatchScore: candidate.minimumMatchScore,
    previouslyAppliedFingerprints: [...candidate.previouslyAppliedFingerprints].sort(),
    previouslyAppliedSourceIds: [...candidate.previouslyAppliedSourceIds].sort(),
  });

const jobInputFingerprint = (job: DiscoveryJob): string =>
  stableString({
    providerId: job.providerId,
    sourceJobId: job.sourceJobId,
    canonicalFingerprint: job.canonicalFingerprint,
    title: normalizeText(job.title),
    companyName: normalizeText(job.companyName),
    description: normalizeText(job.description),
    requiredSkills: job.requiredSkills.map(normalizeSkill).sort(),
    preferredSkills: job.preferredSkills.map(normalizeSkill).sort(),
    mandatoryQualifications: job.mandatoryQualifications.map(normalizeText).sort(),
    requiredWorkAuthorization: job.requiredWorkAuthorization.map(normalizeText).sort(),
    minimumExperienceYears: job.minimumExperienceYears,
    maximumExperienceYears: job.maximumExperienceYears,
    maximumExperienceStrict: job.maximumExperienceStrict,
    location: normalizeText(job.location),
    country: normalizeText(job.country),
    workMode: job.workMode,
    employmentType: job.employmentType,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod,
    noticePeriodMaxDays: job.noticePeriodMaxDays,
    industry: normalizeText(job.industry),
    postedAt: job.postedAt,
    expiresAt: job.expiresAt,
  });

const categoryFor = (score: number): JobMatch['category'] => {
  if (score >= 95) return 'EXCELLENT';
  if (score >= 85) return 'STRONG';
  if (score >= 70) return 'POTENTIAL';
  return 'LOW';
};

export const calculateJobMatch = (
  candidate: CandidateMatchingProfile,
  job: DiscoveryJob,
  calculatedAt = new Date().toISOString(),
): JobMatch => {
  const eligibility = evaluateJobEligibility(candidate, job, Date.parse(calculatedAt));
  const candidateSkills = [...(candidate.skills ?? []), ...candidate.primarySkills, ...candidate.secondarySkills];
  const skillResult = skillMatches(candidateSkills, job.requiredSkills, job.preferredSkills, candidate.primarySkills);
  const skills = factor(40, skillResult.ratio, [
    ...(skillResult.exact.length ? [`Exact or approved-alias matches: ${skillResult.exact.join(', ')}.`] : []),
    ...(skillResult.related.length ? [`Related skills (partial credit only): ${skillResult.related.join(', ')}.`] : []),
    ...(skillResult.missing.length ? [`Unmatched listed skills: ${skillResult.missing.join(', ')}.`] : []),
  ]);

  const experience = factor(20, experienceRatio(candidate, job), [
    job.minimumExperienceYears !== null ? `Minimum stated: ${job.minimumExperienceYears} years.` : '',
    (candidate.relevantExperienceYears ?? candidate.totalExperienceYears) !== null
      ? `Candidate-recorded experience: ${candidate.relevantExperienceYears ?? candidate.totalExperienceYears} years.`
      : '',
  ].filter(Boolean));

  const roleResult = roleRatio(candidate, job);
  const role = factor(15, roleResult.ratio, roleResult.evidence);

  const locationScore = locationRatio(candidate, job);
  const location = factor(10, locationScore, locationScore === null
    ? ['Location or work-mode comparison is unavailable.']
    : [locationScore === 1 ? 'Matches a stated location or work-mode preference.' : 'No stated location or work-mode preference matched.']);

  const salaryScore = salaryRatio(candidate, job);
  const salary = factor(10, salaryScore, salaryScore === null
    ? ['Salary is unknown or not comparable by both currency and period; no conversion was assumed.']
    : [salaryScore > 0 ? 'Salary range is compatible in the same currency and period.' : 'Salary range does not overlap the stated preference.']);

  const availabilityScore = availabilityRatio(candidate, job);
  const availability = factor(5, availabilityScore, availabilityScore === null
    ? ['Candidate notice period or job availability requirement is unknown.']
    : [availabilityScore > 0 ? 'Notice period meets or is close to the stated maximum.' : 'Notice period exceeds the stated maximum.']);

  const scoreBreakdown = { skills, experience, role, location, salary, availability };
  const matchScore = Math.max(0, Math.min(100, Math.round(
    Object.values(scoreBreakdown).reduce((total, item) => total + item.points, 0),
  )));
  const reasons = [...eligibility.reasons];
  const matchedSkills = skillResult.exact;
  if (matchedSkills.length) reasons.push(`Matched skills: ${matchedSkills.join(', ')}.`);
  if (skillResult.related.length) reasons.push(`Related skills: ${skillResult.related.join(', ')}.`);
  if (skillResult.missing.length) reasons.push(`Missing skills: ${skillResult.missing.join(', ')}.`);
  if (locationScore === 1) reasons.push('Location or work mode matches your preferences.');
  if (salaryScore === null) reasons.push('Salary information is unavailable or not comparable; review before applying.');
  if (availabilityScore === null) reasons.push('Availability compatibility requires review.');

  return {
    job,
    matchScore,
    eligibilityStatus: eligibility.status,
    recommended: eligibility.status === 'ELIGIBLE' && matchScore >= candidate.minimumMatchScore,
    category: categoryFor(matchScore),
    scoreBreakdown,
    matchedSkills,
    relatedSkills: skillResult.related,
    missingRequiredSkills: job.requiredSkills.filter((skill) =>
      !canonicalSet(candidateSkills).has(normalizeSkill(skill))),
    missingPreferredSkills: job.preferredSkills.filter((skill) =>
      !canonicalSet(candidateSkills).has(normalizeSkill(skill))),
    reasons,
    reviewReasons: eligibility.reviewReasons,
    algorithmVersion: MATCH_ALGORITHM_VERSION,
    inputFingerprint: `match:v1:${stableString([candidateInputFingerprint(candidate), jobInputFingerprint(job)])}`,
    calculatedAt: new Date(calculatedAt).toISOString(),
  };
};

export const calculateMatches = (
  candidate: CandidateMatchingProfile,
  jobs: readonly DiscoveryJob[],
  calculatedAt = new Date().toISOString(),
): JobMatch[] => deduplicateDiscoveryJobs(jobs)
  .map((job) => calculateJobMatch(candidate, job, calculatedAt))
  .sort((left, right) =>
    right.matchScore - left.matchScore
    || left.job.title.localeCompare(right.job.title)
    || left.job.canonicalFingerprint.localeCompare(right.job.canonicalFingerprint));

export const isDiscoveryJobExpired = (job: DiscoveryJob, asOf = Date.now()): boolean =>
  isExpired(job, asOf);

export const validateDiscoveryProvenance = (
  job: DiscoveryJob,
  allowedDomains: readonly string[],
): { valid: boolean; reasons: string[] } => {
  const reasons: string[] = [];
  if (job.sourceProvenance.references.length === 0) reasons.push('SOURCE_REFERENCE_MISSING');
  for (const reference of job.sourceProvenance.references) {
    if (!DISCOVERY_PROVIDER_IDS.includes(reference.providerId)) reasons.push('PROVIDER_UNRECOGNIZED');
    if (reference.providerId !== job.providerId && job.sourceProvenance.synthetic) {
      reasons.push('SYNTHETIC_PROVENANCE_MISMATCH');
    }
    if (reference.sourceUrl && !normalizeApprovedUrl(reference.sourceUrl, allowedDomains)) {
      reasons.push('SOURCE_URL_UNVERIFIED');
    }
    if (!safeDate(reference.observedAt)) reasons.push('OBSERVED_AT_INVALID');
  }
  return { valid: reasons.length === 0, reasons: [...new Set(reasons)] };
};

export const validateApplicationUrl = (
  applicationUrl: string | null,
  allowedDomains: readonly string[],
): { valid: boolean; verifiedUrl: string | null } => {
  if (!applicationUrl) return { valid: true, verifiedUrl: null };
  const verifiedUrl = normalizeApprovedUrl(applicationUrl, allowedDomains);
  return { valid: Boolean(verifiedUrl), verifiedUrl };
};
