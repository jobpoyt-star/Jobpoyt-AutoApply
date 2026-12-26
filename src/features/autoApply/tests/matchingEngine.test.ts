import assert from 'node:assert/strict';
import test from 'node:test';

import {
  calculateJobMatch,
  calculateMatches,
  deduplicateDiscoveryJobs,
  evaluateJobEligibility,
  normalizeDiscoveryJob,
  parseNoticePeriodDays,
  validateApplicationUrl,
  validateDiscoveryProvenance,
  type CandidateMatchingProfile,
  type DiscoveryJob,
  type DiscoveryProviderId,
} from '../../../../supabase/functions/_shared/auto-apply/matching.ts';
import { FUTURE_PROVIDER_DESCRIPTORS } from '../discovery/contracts.ts';
import { createFixtureDiscoveryProvider } from '../discovery/fixtureProvider.ts';
import { createSyntheticJobRecords } from '../discovery/fixtureJobs.ts';
import { filterAndSortMatchedJobs, paginateMatchedJobs } from '../utils/matchedJobs.ts';

const now = Date.parse('2026-12-19T00:00:00.000Z');
const observedAt = new Date(now).toISOString();

const candidate = (overrides: Partial<CandidateMatchingProfile> = {}): CandidateMatchingProfile => ({
  skills: ['React.js', 'TypeScript', 'JavaScript', 'Node.js', 'Postgres'],
  primarySkills: ['React', 'TypeScript'],
  secondarySkills: ['JavaScript', 'Node.js', 'PostgreSQL'],
  relevantExperienceYears: 5,
  totalExperienceYears: 6,
  currentDesignation: 'Frontend Engineer',
  education: ['Bachelor of Computer Science'],
  certifications: [],
  qualifications: ['Bachelor of Computer Science'],
  workAuthorization: 'India',
  country: 'India',
  city: 'Bengaluru',
  willingToRelocate: false,
  preferredJobTitles: ['React Developer', 'Frontend Engineer'],
  preferredLocations: ['Bengaluru'],
  excludedLocations: [],
  preferredCountries: ['India'],
  workModes: ['remote', 'hybrid'],
  employmentTypes: ['full-time'],
  salaryMin: 2_000_000,
  salaryMax: 3_000_000,
  salaryCurrency: 'INR',
  salaryPeriod: 'YEAR',
  strictSalary: false,
  noticePeriodDays: 30,
  excludedCompanies: [],
  preferredCompanies: [],
  preferredIndustries: [],
  excludedIndustries: [],
  minimumMatchScore: 85,
  previouslyAppliedFingerprints: [],
  previouslyAppliedSourceIds: [],
  ...overrides,
});

const normalizedJob = (
  input: Record<string, unknown>,
  providerId: DiscoveryProviderId = 'fixture',
  allowedDomains: readonly string[] = [],
): DiscoveryJob => {
  const result = normalizeDiscoveryJob(providerId, input, { allowedDomains, observedAt });
  if (!result.ok) throw new Error(result.reason);
  return result.job;
};

const matchingJob = (overrides: Record<string, unknown> = {}) => normalizedJob({
  id: 'fx-match-1',
  title: 'React Developer',
  companyName: '[SYNTHETIC] Employer 001',
  description: 'Synthetic React and TypeScript role.',
  requiredSkills: ['React', 'TypeScript', 'JavaScript'],
  preferredSkills: ['PostgreSQL'],
  minimumExperienceYears: 3,
  maximumExperienceYears: 8,
  location: 'Bengaluru',
  country: 'India',
  workMode: 'Remote',
  employmentType: 'Full time',
  salaryMin: 1_900_000,
  salaryMax: 3_200_000,
  salaryCurrency: 'INR',
  salaryPeriod: 'Year',
  noticePeriodMaxDays: 45,
  industry: 'Software',
  postedAt: new Date(now - 3 * 86_400_000).toISOString(),
  expiresAt: new Date(now + 20 * 86_400_000).toISOString(),
  ...overrides,
});

test('normalizes known fields, preserves unknowns, strips markup, and never invents URLs', () => {
  const result = normalizeDiscoveryJob('fixture', {
    id: 'synthetic-1',
    title: '<b>React Developer</b>',
    companyName: '[SYNTHETIC] Employer',
    description: '<script>discard this content</script><p>Build accessible interfaces.</p>',
    applicationUrl: null,
  }, { observedAt });

  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.job.title, 'React Developer');
  assert.equal(result.job.description, 'Build accessible interfaces.');
  assert.equal(result.job.location, null);
  assert.equal(result.job.salaryCurrency, null);
  assert.equal(result.job.applicationUrl, null);
  assert.equal(result.job.canonicalJobUrl, null);
  assert.equal(result.job.applicationMethod, 'UNKNOWN');
  assert.equal(result.job.sourceProvenance.synthetic, true);
  assert.equal(result.job.warnings.includes('SALARY_UNKNOWN'), true);
});

test('rejects unsafe application URLs and inconsistent ranges', () => {
  assert.equal(normalizeDiscoveryJob('fixture', {
    title: 'Synthetic role',
    applicationUrl: 'javascript:alert(1)',
  }).ok, false);
  assert.equal(normalizeDiscoveryJob('fixture', {
    title: 'Synthetic role',
    minimumExperienceYears: 8,
    maximumExperienceYears: 2,
  }).ok, false);
  assert.equal(normalizeDiscoveryJob('fixture', {
    title: 'Synthetic role',
    salaryMin: 100,
    salaryMax: 50,
  }).ok, false);
});

test('only allowlisted HTTPS URLs become verified job and application URLs', () => {
  const result = normalizeDiscoveryJob('adzuna', {
    id: 'demo-17',
    title: 'Synthetic role',
    jobUrl: 'https://jobs.adzuna.test/role/17?utm_source=fixture#details',
    applicationUrl: 'https://jobs.adzuna.test/role/17/apply',
  }, { allowedDomains: ['adzuna.test'], observedAt });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.job.canonicalJobUrl, 'https://jobs.adzuna.test/role/17');
  assert.equal(result.job.applicationUrl, 'https://jobs.adzuna.test/role/17/apply');
  assert.deepEqual(validateApplicationUrl(result.job.applicationUrl, ['adzuna.test']), {
    valid: true,
    verifiedUrl: 'https://jobs.adzuna.test/role/17/apply',
  });

  const unapproved = normalizeDiscoveryJob('adzuna', {
    id: 'demo-18',
    title: 'Synthetic role',
    applicationUrl: 'https://not-approved.test/apply',
  }, { allowedDomains: ['adzuna.test'], observedAt });
  assert.equal(unapproved.ok, true);
  if (!unapproved.ok) return;
  assert.equal(unapproved.job.applicationUrl, null);
  assert.equal(unapproved.job.warnings.includes('APPLICATION_URL_UNVERIFIED'), true);
});

test('fixture provider is restricted to development or test and paginates synthetic records', async () => {
  assert.throws(() => createFixtureDiscoveryProvider('production'), /unavailable in production/);
  const provider = createFixtureDiscoveryProvider('test', () => now);
  const first = await provider.discoverJobs({ cursor: null, pageSize: 4 });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.value.records.length, 4);
  assert.equal(provider.nextPage(first.value), '4');

  const second = await provider.discoverJobs({ cursor: provider.nextPage(first.value), pageSize: 4 });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.value.records.length, 4);
  assert.equal((await provider.discoverJobs({ cursor: 'not-a-cursor', pageSize: 5 })).ok, false);
  assert.equal(provider.retryAfterSeconds('12'), 12);
  assert.equal(provider.retryAfterSeconds('not-a-delay'), null);

  const all = await provider.discoverJobs({ cursor: null, pageSize: 50 });
  assert.equal(all.ok, true);
  if (!all.ok) return;
  assert.equal(all.value.records.length, 16);
  assert.equal(all.value.records.every((record) => {
    const raw = record as Record<string, unknown>;
    return typeof raw.companyName === 'string'
      && raw.companyName.startsWith('[SYNTHETIC]')
      && raw.applicationUrl === null
      && raw.jobUrl === undefined;
  }), true);
});

test('fixture data covers all requested role families and includes expiration and incomplete records', () => {
  const titles = createSyntheticJobRecords(now).map((record) => record.title);
  for (const title of [
    'Frontend Developer',
    'React Developer',
    'Angular Developer',
    'Backend Developer',
    'Full Stack Developer',
    'Java Developer',
    'Python Developer',
    'DevOps Engineer',
    'Data Analyst',
    'QA Engineer',
    'UI/UX Designer',
  ]) {
    assert.ok(titles.some((value) => String(value).includes(title)));
  }
  assert.ok(createSyntheticJobRecords(now).some((record) => Date.parse(String(record.expiresAt)) < now));
  assert.ok(createSyntheticJobRecords(now).some((record) => record.location === null));
});

test('deduplicates repeated provider identifiers and keeps the latest verified record', () => {
  const records = createSyntheticJobRecords(now);
  const normalized = records.slice(0, 2).map((record) => {
    const result = normalizeDiscoveryJob('fixture', record, { observedAt });
    if (!result.ok) throw new Error(result.reason);
    return result.job;
  });
  const result = deduplicateDiscoveryJobs(normalized);
  assert.equal(result.length, 1);
  assert.equal(result[0].salaryMin, 1_900_000);
  assert.equal(result[0].canonicalFingerprint, normalized[0].canonicalFingerprint);
});

test('deduplication keeps distinct provider IDs separate and merges shared canonical URLs', () => {
  const base = {
    title: 'Synthetic Backend Engineer',
    companyName: '[SYNTHETIC] Employer',
    description: 'A synthetic backend role with matching source content.',
    location: 'Bengaluru',
    country: 'India',
    postedAt: new Date(now - 2 * 86_400_000).toISOString(),
  };
  const distinctOpenings = [
    normalizedJob({ ...base, id: 'opening-101' }, 'adzuna'),
    normalizedJob({ ...base, id: 'opening-202' }, 'greenhouse'),
  ];
  const distinctResult = deduplicateDiscoveryJobs(distinctOpenings);
  assert.equal(distinctResult.length, 2);
  assert.notEqual(distinctResult[0].canonicalFingerprint, distinctResult[1].canonicalFingerprint);

  const idlessRecords = [
    normalizedJob({ ...base, id: null }, 'adzuna'),
    normalizedJob({ ...base, id: null }, 'greenhouse'),
  ];
  const idlessResult = deduplicateDiscoveryJobs(idlessRecords);
  assert.equal(idlessResult.length, 2);
  assert.notEqual(idlessResult[0].canonicalFingerprint, idlessResult[1].canonicalFingerprint);

  const sharedCanonicalUrl = 'https://careers.example.com/jobs/backend-101';
  const sameOpening = [
    normalizedJob({ ...base, id: 'adzuna-101', canonicalJobUrl: sharedCanonicalUrl }, 'adzuna', ['example.com']),
    normalizedJob({ ...base, id: 'greenhouse-101', canonicalJobUrl: sharedCanonicalUrl }, 'greenhouse', ['example.com']),
  ];
  const deduplicated = deduplicateDiscoveryJobs(sameOpening);
  assert.equal(deduplicated.length, 1);
  assert.equal(deduplicated[0].sourceProvenance.references.length, 2);

  const repost = normalizedJob({
    ...base,
    id: 'lever-repost',
    canonicalJobUrl: sharedCanonicalUrl,
    postedAt: new Date(now - 40 * 86_400_000).toISOString(),
  }, 'lever', ['example.com']);
  assert.equal(deduplicateDiscoveryJobs([...sameOpening, repost]).length, 2);
});

test('does not merge sparse id-less listings without high-confidence identity', () => {
  const first = normalizedJob({ title: 'Engineer', location: null }, 'adzuna');
  const second = normalizedJob({ title: 'Engineer', location: null }, 'greenhouse');
  assert.equal(first.dedupeConfidence, 'LOW');
  assert.equal(deduplicateDiscoveryJobs([first, second]).length, 2);
});

test('skill aliases match, while related technologies do not satisfy mandatory requirements', () => {
  const job = matchingJob({ requiredSkills: ['React.js', 'TypeScript', 'PostgreSQL'] });
  const result = calculateJobMatch(candidate(), job, observedAt);
  assert.deepEqual(result.missingRequiredSkills, []);
  assert.ok(result.matchedSkills.includes('React.js'));

  const angular = matchingJob({ requiredSkills: ['Angular'] });
  const relatedCandidate = candidate({ skills: ['React', 'JavaScript', 'TypeScript'] });
  const angularResult = calculateJobMatch(relatedCandidate, angular, observedAt);
  assert.equal(angularResult.eligibilityStatus, 'INELIGIBLE');
  assert.deepEqual(angularResult.missingRequiredSkills, ['Angular']);
});

test('hard eligibility filters cannot be overridden by a high score', () => {
  const excludedCompany = matchingJob();
  const result = calculateJobMatch(candidate({
    excludedCompanies: ['[SYNTHETIC] Employer 001'],
    minimumMatchScore: 50,
  }), excludedCompany, observedAt);
  assert.equal(result.eligibilityStatus, 'INELIGIBLE');
  assert.equal(result.recommended, false);
});

test('mandatory skills, qualifications, and work authorization are explicit eligibility checks', () => {
  const missingSkill = evaluateJobEligibility(candidate({
    skills: ['React'],
    primarySkills: ['React'],
    secondarySkills: [],
  }), matchingJob(), now);
  assert.equal(missingSkill.status, 'INELIGIBLE');

  const qualificationJob = matchingJob({ mandatoryQualifications: ['Master of Statistics'] });
  assert.equal(evaluateJobEligibility(candidate({ qualifications: null, education: null }), qualificationJob, now).status, 'REVIEW_REQUIRED');
  assert.equal(evaluateJobEligibility(candidate({ qualifications: ['Bachelor of Arts'] }), qualificationJob, now).status, 'INELIGIBLE');

  const authorizationJob = matchingJob({ requiredWorkAuthorization: ['Canada'] });
  assert.equal(evaluateJobEligibility(candidate({ workAuthorization: null }), authorizationJob, now).status, 'REVIEW_REQUIRED');
  assert.equal(evaluateJobEligibility(candidate({ workAuthorization: 'India' }), authorizationJob, now).status, 'INELIGIBLE');
});

test('unknown experience is insufficient information and insufficient experience is ineligible', () => {
  const job = matchingJob({ minimumExperienceYears: 4 });
  assert.equal(evaluateJobEligibility(candidate({ relevantExperienceYears: null, totalExperienceYears: null }), job, now).status, 'INSUFFICIENT_INFORMATION');
  assert.equal(evaluateJobEligibility(candidate({ relevantExperienceYears: 2, totalExperienceYears: 2 }), job, now).status, 'INELIGIBLE');
});

test('expired jobs, already applied jobs, and excluded locations are ineligible', () => {
  const expired = matchingJob({ expiresAt: new Date(now - 1).toISOString() });
  assert.equal(evaluateJobEligibility(candidate(), expired, now).status, 'INELIGIBLE');

  const applied = matchingJob();
  assert.equal(evaluateJobEligibility(candidate({
    previouslyAppliedFingerprints: [applied.canonicalFingerprint],
  }), applied, now).status, 'INELIGIBLE');

  const excluded = matchingJob({ location: 'Mumbai' });
  assert.equal(evaluateJobEligibility(candidate({ excludedLocations: ['Mumbai'] }), excluded, now).status, 'INELIGIBLE');
});

test('employment and strict salary requirements reject mismatches and review unknown values', () => {
  const contract = matchingJob({ employmentType: 'Contract' });
  assert.equal(evaluateJobEligibility(candidate({ employmentTypes: ['full-time'] }), contract, now).status, 'INELIGIBLE');

  const noSalary = matchingJob({ salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null });
  assert.equal(evaluateJobEligibility(candidate({ strictSalary: true }), noSalary, now).status, 'REVIEW_REQUIRED');
  const outsideSalary = matchingJob({ salaryMin: 500_000, salaryMax: 900_000 });
  assert.equal(evaluateJobEligibility(candidate({ strictSalary: true }), outsideSalary, now).status, 'INELIGIBLE');
});

test('unknown and incomparable salary never receives full points or implicit currency conversion', () => {
  const missing = matchingJob({ salaryMin: null, salaryMax: null, salaryCurrency: null, salaryPeriod: null });
  const missingResult = calculateJobMatch(candidate(), missing, observedAt);
  assert.equal(missingResult.scoreBreakdown.salary.status, 'UNKNOWN');
  assert.equal(missingResult.scoreBreakdown.salary.points, 0);

  const foreignCurrency = matchingJob({ salaryCurrency: 'USD' });
  const foreignResult = calculateJobMatch(candidate(), foreignCurrency, observedAt);
  assert.equal(foreignResult.scoreBreakdown.salary.status, 'UNKNOWN');
  assert.equal(foreignResult.scoreBreakdown.salary.points, 0);
});

test('unknown availability receives zero points and is explained for review', () => {
  const job = matchingJob({ noticePeriodMaxDays: null });
  const result = calculateJobMatch(candidate(), job, observedAt);
  assert.equal(result.scoreBreakdown.availability.status, 'UNKNOWN');
  assert.equal(result.scoreBreakdown.availability.points, 0);
  assert.ok(result.reasons.some((reason) => reason.includes('Availability compatibility requires review')));
});

test('scores are deterministic, bounded, explainable, and use the configured recommendation threshold', () => {
  const job = matchingJob();
  const first = calculateJobMatch(candidate(), job, observedAt);
  const second = calculateJobMatch(candidate(), job, observedAt);
  assert.equal(first.matchScore, second.matchScore);
  assert.equal(first.inputFingerprint, second.inputFingerprint);
  assert.ok(first.matchScore >= 0 && first.matchScore <= 100);
  assert.equal(first.recommended, true);
  assert.equal(calculateJobMatch(candidate({ minimumMatchScore: 100 }), job, observedAt).recommended, false);
  assert.equal(first.algorithmVersion, 'deterministic-v1');
  assert.equal(Object.values(first.scoreBreakdown).reduce((sum, item) => sum + item.weight, 0), 100);
  assert.ok(first.reasons.length > 0);
});

test('matching does not inflate missing factors and related role families remain partial', () => {
  const noOptionalDetails = matchingJob({
    minimumExperienceYears: null,
    maximumExperienceYears: null,
    location: null,
    country: null,
    workMode: null,
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    salaryPeriod: null,
    noticePeriodMaxDays: null,
  });
  const result = calculateJobMatch(candidate(), noOptionalDetails, observedAt);
  assert.equal(result.scoreBreakdown.experience.points, 0);
  assert.equal(result.scoreBreakdown.location.points, 0);
  assert.equal(result.scoreBreakdown.salary.points, 0);
  assert.equal(result.scoreBreakdown.availability.points, 0);

  const adjacent = calculateJobMatch(candidate({ preferredJobTitles: ['Full Stack Developer'], currentDesignation: null }), matchingJob(), observedAt);
  assert.ok(adjacent.scoreBreakdown.role.points < 15);
});

test('preferred company and industry affect role-relevance evidence without overriding hard rules', () => {
  const job = matchingJob({ industry: 'Fintech' });
  const preferred = calculateJobMatch(candidate({
    preferredCompanies: ['[SYNTHETIC] Employer 001'],
    preferredIndustries: ['Fintech'],
  }), job, observedAt);
  const notPreferred = calculateJobMatch(candidate({
    preferredCompanies: ['[SYNTHETIC] Different Employer'],
    preferredIndustries: ['Healthcare'],
  }), job, observedAt);
  assert.ok(preferred.scoreBreakdown.role.points > notPreferred.scoreBreakdown.role.points);
  assert.ok(preferred.scoreBreakdown.role.evidence.some((item) => item.includes('Company matches')));
});

test('notice-period parsing does not invent an availability value', () => {
  assert.equal(parseNoticePeriodDays('Immediate'), 0);
  assert.equal(parseNoticePeriodDays('2 weeks'), 14);
  assert.equal(parseNoticePeriodDays('1 month'), 30);
  assert.equal(parseNoticePeriodDays('Negotiable'), null);
});

test('future discovery providers remain disabled and have no allowed domains', () => {
  assert.equal(FUTURE_PROVIDER_DESCRIPTORS.length, 11);
  assert.ok(FUTURE_PROVIDER_DESCRIPTORS.every((provider) =>
    !provider.enabled && !provider.discovery && !provider.jobDetails && provider.allowedDomains.length === 0));
});

test('matching sorts deterministically and keeps eligibility separate from score', () => {
  const jobs = [
    matchingJob({ id: 'fx-z', title: 'React Developer', requiredSkills: ['React'] }),
    matchingJob({ id: 'fx-a', title: 'React Developer', requiredSkills: ['Angular'] }),
  ];
  const results = calculateMatches(candidate(), jobs, observedAt);
  assert.equal(results.length, 2);
  assert.ok(results[0].matchScore >= results[1].matchScore);
  assert.equal(results[1].eligibilityStatus, 'INELIGIBLE');
  assert.equal(results[1].recommended, false);
});

test('matched job filters, sorting, and pagination are deterministic', () => {
  const jobs = [
    {
      id: 'a',
      external_job_id: 'a',
      match_score: 80,
      eligibility_status: 'ELIGIBLE',
      external_job: {
        title: 'Frontend Engineer',
        company_name: 'Zebra',
        platform_id: 'fixture',
        location: 'Bengaluru',
        country: 'India',
        work_mode: 'REMOTE',
        posted_at: '2026-12-18T00:00:00.000Z',
      },
    },
    {
      id: 'b',
      external_job_id: 'b',
      match_score: 90,
      eligibility_status: 'ELIGIBLE',
      external_job: {
        title: 'Backend Engineer',
        company_name: 'Alpha',
        platform_id: 'greenhouse',
        location: 'Pune',
        country: 'India',
        work_mode: 'HYBRID',
        posted_at: '2026-12-17T00:00:00.000Z',
      },
    },
    {
      id: 'c',
      external_job_id: 'c',
      match_score: 75,
      eligibility_status: 'REVIEW_REQUIRED',
      external_job: {
        title: 'Data Analyst',
        company_name: 'Acme',
        platform_id: 'fixture',
        location: 'Mumbai',
        country: 'India',
        work_mode: 'ONSITE',
        posted_at: '2026-12-19T00:00:00.000Z',
      },
    },
  ];
  const emptyFilters = {
    search: '',
    platform: '',
    minimumScore: 0,
    eligibility: '',
    location: '',
    workMode: '',
    sortBy: 'score' as const,
  };

  assert.deepEqual(
    filterAndSortMatchedJobs(jobs, {
      ...emptyFilters,
      search: 'engineer',
      platform: 'fixture',
      minimumScore: 76,
      eligibility: 'ELIGIBLE',
      location: 'india',
      workMode: 'remote',
    }).map((job) => job.id),
    ['a'],
  );
  assert.deepEqual(filterAndSortMatchedJobs(jobs, emptyFilters).map((job) => job.id), ['b', 'a', 'c']);
  assert.deepEqual(filterAndSortMatchedJobs(jobs, { ...emptyFilters, sortBy: 'newest' }).map((job) => job.id), ['c', 'a', 'b']);
  assert.deepEqual(filterAndSortMatchedJobs(jobs, { ...emptyFilters, sortBy: 'company' }).map((job) => job.id), ['c', 'b', 'a']);
  assert.deepEqual(paginateMatchedJobs(filterAndSortMatchedJobs(jobs, emptyFilters), 2, 2).map((job) => job.id), ['c']);
});

test('provenance and application URL validation fail closed for unapproved sources', () => {
  const job = normalizedJob({
    id: 'source-test',
    title: 'Synthetic role',
    sourceUrl: 'https://unapproved.test/jobs/1',
    applicationUrl: null,
  }, 'adzuna');
  assert.equal(job.sourceProvenance.references[0].sourceUrl, null);
  assert.ok(job.warnings.includes('SOURCE_URL_UNVERIFIED'));
  assert.deepEqual(validateDiscoveryProvenance(job, []), { valid: true, reasons: [] });
  assert.deepEqual(validateApplicationUrl('https://unapproved.test/apply', []), { valid: false, verifiedUrl: null });
});
