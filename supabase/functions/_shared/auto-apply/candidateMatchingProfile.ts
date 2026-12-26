import {
  parseNoticePeriodDays,
  type CandidateMatchingProfile,
} from './matching.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const text = (value: unknown, maxLength: number): string =>
  typeof value === 'string' ? value.trim().slice(0, maxLength) : '';

const stringArray = (value: unknown, maxItems: number): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim()).filter(Boolean).slice(0, maxItems)
    : [];

const numericValue = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

export const createCandidateMatchingProfile = (
  profile: Record<string, unknown>,
  settings: Record<string, unknown>,
  previousApplications: Array<Record<string, unknown>> = [],
): CandidateMatchingProfile => {
  const education = Array.isArray(profile.education)
    ? profile.education.flatMap((item) => {
      if (typeof item === 'string') return [item];
      if (!isRecord(item)) return [];
      return [text(item.degree, 240), text(item.institution, 240)].filter(Boolean);
    })
    : [];
  return {
    skills: stringArray(profile.skills, 100),
    primarySkills: [],
    secondarySkills: [],
    relevantExperienceYears: numericValue(profile.relevant_experience_years),
    totalExperienceYears: numericValue(profile.total_experience_years),
    currentDesignation: text(profile.current_designation, 160) || null,
    education,
    certifications: stringArray(profile.certifications, 50),
    qualifications: stringArray(profile.qualifications, 50),
    workAuthorization: text(profile.work_authorization, 120) || null,
    country: text(profile.country, 120) || null,
    city: text(profile.city, 120) || null,
    willingToRelocate: profile.willing_to_relocate === true,
    preferredJobTitles: stringArray(settings.preferred_job_titles, 30),
    preferredLocations: stringArray(settings.preferred_locations, 30),
    excludedLocations: stringArray(settings.excluded_locations, 30),
    preferredCountries: stringArray(settings.preferred_countries, 30),
    workModes: stringArray(settings.work_modes, 10),
    employmentTypes: stringArray(settings.employment_types, 20),
    salaryMin: numericValue(settings.salary_min),
    salaryMax: numericValue(settings.salary_max),
    salaryCurrency: text(settings.salary_currency, 5) || null,
    salaryPeriod: null,
    strictSalary: settings.strict_salary === true,
    noticePeriodDays: parseNoticePeriodDays(
      typeof profile.notice_period === 'string'
        ? profile.notice_period
        : typeof settings.notice_period === 'string'
          ? settings.notice_period
          : null,
    ),
    excludedCompanies: stringArray(settings.excluded_companies, 50),
    preferredCompanies: stringArray(settings.preferred_companies, 50),
    preferredIndustries: stringArray(settings.preferred_industries, 50),
    excludedIndustries: stringArray(settings.excluded_industries, 50),
    minimumMatchScore: numericValue(settings.minimum_match_score) ?? 85,
    previouslyAppliedFingerprints: previousApplications
      .map((application) => text(application.canonical_job_fingerprint, 300))
      .filter(Boolean),
    previouslyAppliedSourceIds: previousApplications.flatMap((application) => {
      const platformId = text(application.platform_id, 80);
      const sourceId = text(application.platform_job_id, 200);
      return platformId && sourceId ? [`${platformId}:${sourceId}`] : [];
    }),
  };
};
