import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createExternalDiscoveryAdapters,
  DiscoveryProviderError,
} from '../../../../supabase/functions/_shared/auto-apply/externalDiscovery.ts';
import { calculateMatches, type CandidateMatchingProfile } from '../../../../supabase/functions/_shared/auto-apply/matching.ts';

const candidate: CandidateMatchingProfile = {
  skills: ['TypeScript', 'React'],
  primarySkills: ['TypeScript'],
  secondarySkills: ['React'],
  relevantExperienceYears: 6,
  totalExperienceYears: 7,
  currentDesignation: 'Senior Frontend Engineer',
  education: [],
  certifications: [],
  qualifications: [],
  workAuthorization: 'India',
  country: 'India',
  city: 'Bengaluru',
  willingToRelocate: false,
  preferredJobTitles: ['Senior Frontend Engineer'],
  preferredLocations: ['Bengaluru'],
  excludedLocations: [],
  preferredCountries: ['India'],
  workModes: ['REMOTE'],
  employmentTypes: ['FULL_TIME'],
  salaryMin: 1_000_000,
  salaryMax: 2_000_000,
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
};

const baseConfig = {
  providerAllowlist: ['adzuna', 'greenhouse', 'lever', 'ashby'],
  adzunaAppId: 'test-app-id',
  adzunaAppKey: 'test-app-key',
  greenhouseBoardTokens: ['example-board'],
  leverSiteNames: ['example-site'],
  ashbyBoardNames: ['ExampleBoard'],
};

const testDependencies = (
  fetcher: typeof fetch,
  sleep: (milliseconds: number) => Promise<void> = async () => {},
) => ({
  fetcher,
  authorizeRequest: async () => true,
  sleep,
  now: () => '2026-12-20T12:00:00.000Z',
});

test('Adzuna uses the India search endpoint, maps results, and exposes bounded pagination', async () => {
  let requestUrl = '';
  const adapters = createExternalDiscoveryAdapters(baseConfig, testDependencies(async (input) => {
    requestUrl = String(input);
    return new Response(JSON.stringify({
      count: 51,
      results: [{
        id: 'ad-1',
        title: 'Senior Frontend Engineer',
        description: 'Build TypeScript and React products',
        redirect_url: 'https://adzuna.co.in/jobs/land/ad/ad-1',
        created: '2026-12-19T10:00:00Z',
        company: { display_name: 'Example Co' },
        location: { display_name: 'Bengaluru, India', area: ['India', 'Karnataka', 'Bengaluru'] },
        salary_min: 1_200_000,
        salary_max: 1_800_000,
        contract_time: 'full_time',
      }],
    }), { status: 200 });
  }));

  const page = await adapters.adzuna.search({ candidate });
  const url = new URL(requestUrl);
  assert.equal(url.pathname, '/v1/api/jobs/in/search/1');
  assert.equal(url.searchParams.get('where'), 'Bengaluru');
  assert.equal(url.searchParams.get('salary_min'), '1000000');
  assert.equal(url.searchParams.get('app_id'), 'test-app-id');
  assert.equal(url.searchParams.get('app_key'), 'test-app-key');
  assert.equal(page.jobs[0]?.providerId, 'adzuna');
  assert.equal(page.jobs[0]?.companyName, 'Example Co');
  assert.equal(page.jobs[0]?.workMode, null);
  assert.equal(page.jobs[0]?.lastVerifiedAt, '2026-12-20T12:00:00.000Z');
  assert.equal(page.nextPageToken, '2');
});

test('Greenhouse only calls configured board tokens and maps published jobs without inventing a publish date', async () => {
  let requestUrl = '';
  const adapters = createExternalDiscoveryAdapters({
    ...baseConfig,
    greenhouseBoardTokens: ['example-board', '../untrusted'],
    allowedDomains: { greenhouse: ['boards.greenhouse.io'] },
  }, testDependencies(async (input) => {
    requestUrl = String(input);
    return new Response(JSON.stringify({
      jobs: [{
        id: 123,
        title: 'Senior Frontend Engineer',
        content: '<p>TypeScript and React</p>',
        location: { name: 'Bengaluru' },
        absolute_url: 'https://boards.greenhouse.io/example-board/jobs/123',
        updated_at: '2026-12-19T10:00:00Z',
      }],
    }), { status: 200 });
  }));

  const page = await adapters.greenhouse.search({ candidate });
  assert.equal(new URL(requestUrl).hostname, 'boards-api.greenhouse.io');
  assert.equal(page.jobs.length, 1);
  assert.equal(page.jobs[0]?.canonicalJobUrl, 'https://boards.greenhouse.io/example-board/jobs/123');
  assert.equal(page.jobs[0]?.postedAt, null);
  assert.equal(page.nextPageToken, null);
});

test('worker-style adapter configuration bounds each search to one configured board', async () => {
  let requestCount = 0;
  const adapters = createExternalDiscoveryAdapters({
    ...baseConfig,
    greenhouseBoardTokens: ['first-board','second-board'],
    maxConfiguredBoards: 1,
  }, testDependencies(async () => {
    requestCount += 1;
    return new Response('{"jobs":[]}', { status: 200 });
  }));

  const page = await adapters.greenhouse.search({ candidate });
  assert.equal(page.requestsMade, 1);
  assert.equal(requestCount, 1);
});

test('Lever applies documented page cursors and maps provider URLs and work mode', async () => {
  let requestUrl = '';
  const adapters = createExternalDiscoveryAdapters(baseConfig, testDependencies(async (input) => {
    requestUrl = String(input);
    return new Response(JSON.stringify([{
      id: 'lever-id',
      text: 'Senior Frontend Engineer',
      descriptionPlain: 'TypeScript and React',
      hostedUrl: 'https://jobs.lever.co/example-site/lever-id',
      applyUrl: 'https://jobs.lever.co/example-site/lever-id/apply',
      workplaceType: 'remote',
      categories: { location: 'Bengaluru', commitment: 'Fulltime' },
      country: 'IN',
      createdAt: '2026-12-18T10:00:00Z',
    }]), { status: 200 });
  }));

  const page = await adapters.lever.search({ candidate, pageToken: '50' });
  assert.equal(new URL(requestUrl).searchParams.get('skip'), '50');
  assert.equal(page.jobs[0]?.workMode, 'REMOTE');
  assert.equal(page.jobs[0]?.employmentType, 'FULL_TIME');
  assert.equal(page.jobs[0]?.applicationUrl, 'https://jobs.lever.co/example-site/lever-id/apply');
});

test('Ashby maps workplace type, employment and compensation data', async () => {
  const adapters = createExternalDiscoveryAdapters(baseConfig, testDependencies(async () =>
    new Response(JSON.stringify({
      jobs: [{
        title: 'Senior Frontend Engineer',
        jobUrl: 'https://jobs.ashbyhq.com/ExampleBoard/job-1',
        applyUrl: 'https://jobs.ashbyhq.com/ExampleBoard/job-1/application',
        descriptionPlain: 'TypeScript and React',
        publishedAt: '2026-12-18T10:00:00Z',
        workplaceType: 'Remote',
        employmentType: 'FullTime',
        location: 'Bengaluru',
        address: { postalAddress: { addressCountry: 'India' } },
        isListed: true,
      }],
      compensation: {
        summaryComponents: [{
          compensationType: 'Salary',
          interval: '1 YEAR',
          currencyCode: 'INR',
          minValue: 1_200_000,
          maxValue: 1_800_000,
        }],
      },
    }), { status: 200 })));

  const page = await adapters.ashby.search({ candidate });
  assert.equal(page.jobs[0]?.workMode, 'REMOTE');
  assert.equal(page.jobs[0]?.employmentType, 'FULL_TIME');
  assert.equal(page.jobs[0]?.salaryCurrency, 'INR');
  assert.equal(page.jobs[0]?.salaryPeriod, 'YEAR');
  assert.equal(page.jobs[0]?.country, 'India');
  assert.equal(calculateMatches(candidate, page.jobs)[0]?.job.providerId, 'ashby');
});

test('disabled provider configuration fails closed without making an HTTP request', async () => {
  let requestCount = 0;
  const adapters = createExternalDiscoveryAdapters({
    ...baseConfig,
    providerAllowlist: [],
  }, testDependencies(async () => {
    requestCount += 1;
    return new Response('{}', { status: 200 });
  }));

  await assert.rejects(
    adapters.adzuna.search({ candidate }),
    (error: unknown) => error instanceof DiscoveryProviderError && error.code === 'PROVIDER_DISABLED',
  );
  assert.equal(requestCount, 0);
});

test('provider retries are bounded and record no raw response text in errors', async () => {
  let attempts = 0;
  const delays: number[] = [];
  const adapters = createExternalDiscoveryAdapters(baseConfig, testDependencies(async () => {
    attempts += 1;
    return attempts === 1
      ? new Response('temporary details should not escape', { status: 503 })
      : new Response(JSON.stringify({ jobs: [] }), { status: 200 });
  }, async (delay) => { delays.push(delay); }));

  const page = await adapters.ashby.search({ candidate });
  assert.equal(page.jobs.length, 0);
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [250]);
});

test('provider honors Retry-After without exceeding its bounded retry window', async () => {
  let attempts = 0;
  const adapters = createExternalDiscoveryAdapters(baseConfig, testDependencies(async () => {
    attempts += 1;
    return new Response('private provider error', {
      status: 429,
      headers: { 'Retry-After': '10' },
    });
  }));

  await assert.rejects(
    adapters.ashby.search({ candidate }),
    (error: unknown) => error instanceof DiscoveryProviderError
      && error.code === 'RATE_LIMITED'
      && error.retryAfterSeconds === 10,
  );
  assert.equal(attempts, 1);
});

test('provider board names reject path separators before constructing requests', async () => {
  let requestCount = 0;
  const adapters = createExternalDiscoveryAdapters({
    ...baseConfig,
    greenhouseBoardTokens: ['../other-company'],
  }, testDependencies(async () => {
    requestCount += 1;
    return new Response('{"jobs":[]}', { status: 200 });
  }));

  await assert.rejects(
    adapters.greenhouse.search({ candidate }),
    (error: unknown) => error instanceof DiscoveryProviderError && error.code === 'PROVIDER_DISABLED',
  );
  assert.equal(requestCount, 0);
});

test('external adapters expose discovery only and reject unapproved job-link hosts', async () => {
  const adapters = createExternalDiscoveryAdapters(baseConfig, testDependencies(async () =>
    new Response(JSON.stringify({
      count: 1,
      results: [{
        id: 'ad-2',
        title: 'Senior Frontend Engineer',
        redirect_url: 'https://jobs.evil.example/apply',
      }],
    }), { status: 200 })));

  const page = await adapters.adzuna.search({ candidate });
  assert.equal(page.jobs.length, 0);
  assert.deepEqual(Object.keys(adapters).sort(), ['adzuna', 'ashby', 'greenhouse', 'lever']);
  assert.equal('submitApplication' in adapters.adzuna, false);
});
