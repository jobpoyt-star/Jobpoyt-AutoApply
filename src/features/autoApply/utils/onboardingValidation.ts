import type {
  AutoApplyCandidateProfile,
  AutoApplyOnboardingDraft,
  AutoApplyPreferences,
} from '../types/onboarding.types';

export const createEmptyOnboardingDraft = (): AutoApplyOnboardingDraft => ({
  profile: {
    full_name: '',
    email: '',
    phone: '',
    city: '',
    state: '',
    country: 'India',
    current_designation: '',
    current_company: '',
    professional_summary: '',
    total_experience_years: null,
    relevant_experience_years: null,
    salary_current: null,
    salary_expected: null,
    notice_period: '',
    work_authorization: '',
    willing_to_relocate: false,
    skills: [],
    education: [],
    employment_history: [],
    linkedin_url: '',
    portfolio_url: '',
    github_url: '',
  },
  preferences: {
    preferred_job_titles: [],
    preferred_locations: [],
    preferred_platforms: [],
    preferred_skills: [],
    preferred_companies: [],
    excluded_companies: [],
    preferred_industries: [],
    excluded_industries: [],
    work_modes: [],
    employment_types: [],
    salary_min: null,
    salary_max: null,
    salary_currency: 'INR',
    notice_period: '',
    minimum_match_score: 85,
    daily_application_limit: 20,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    notification_preferences: { email: true, in_app: true },
  },
  dataProcessingConsent: false,
  automaticApplicationConsent: false,
});

export const validateOnboardingStep = (
  step: number,
  draft: AutoApplyOnboardingDraft,
  hasActiveResume: boolean,
): string | null => {
  const { profile, preferences } = draft;
  if (step === 0) {
    if (!profile.full_name.trim()) return 'Enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())) return 'Enter a valid email address.';
    if (profile.phone.replace(/\D/g, '').length < 7) return 'Enter a valid phone number.';
    if (!profile.city.trim() || !profile.country.trim()) return 'Enter your city and country.';
    if (!draft.dataProcessingConsent) return 'Agree to the data-processing terms before saving this private draft.';
  }
  if (step === 1 && profile.skills.length === 0 && !hasActiveResume) {
    return 'Add at least one skill or upload a resume.';
  }
  if (step === 2) {
    if (preferences.preferred_job_titles.length === 0) return 'Add at least one target job title.';
    if (preferences.preferred_locations.length === 0) return 'Add at least one preferred location.';
    if (preferences.work_modes.length === 0) return 'Select at least one work mode.';
  }
  if (step === 3 && preferences.preferred_platforms.length === 0) {
    return 'Select at least one platform preference.';
  }
  if (step === 4) {
    if (!Number.isInteger(preferences.daily_application_limit)
      || preferences.daily_application_limit < 1
      || preferences.daily_application_limit > 100) return 'Daily limit must be from 1 to 100.';
    if (!Number.isInteger(preferences.minimum_match_score)
      || preferences.minimum_match_score < 50
      || preferences.minimum_match_score > 100) return 'Match score must be from 50 to 100.';
    if (preferences.salary_min !== null && preferences.salary_max !== null
      && preferences.salary_max < preferences.salary_min) return 'Maximum salary must be at least the minimum.';
  }
  if (step === 5 && !draft.dataProcessingConsent) {
    return 'Agree to the data-processing terms to complete setup.';
  }
  return null;
};

const isValidOptionalUrl = (value: string) => {
  if (!value.trim()) return true;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

export const validateOnboardingData = (
  profile: AutoApplyCandidateProfile,
  preferences: AutoApplyPreferences,
  hasActiveResume = false,
): string | null => {
  if (!isValidOptionalUrl(profile.linkedin_url)
    || !isValidOptionalUrl(profile.portfolio_url)
    || !isValidOptionalUrl(profile.github_url)) {
    return 'Profile links must be valid HTTP or HTTPS URLs.';
  }
  if (!Number.isFinite(profile.total_experience_years ?? 0)
    || !Number.isFinite(profile.relevant_experience_years ?? 0)
    || (profile.total_experience_years ?? 0) < 0
    || (profile.relevant_experience_years ?? 0) < 0) {
    return 'Experience values must be zero or greater.';
  }
  return validateOnboardingStep(0, { profile, preferences, dataProcessingConsent: true, automaticApplicationConsent: false }, hasActiveResume)
    || validateOnboardingStep(1, { profile, preferences, dataProcessingConsent: true, automaticApplicationConsent: false }, hasActiveResume)
    || validateOnboardingStep(2, { profile, preferences, dataProcessingConsent: true, automaticApplicationConsent: false }, false)
    || validateOnboardingStep(3, { profile, preferences, dataProcessingConsent: true, automaticApplicationConsent: false }, false)
    || validateOnboardingStep(4, { profile, preferences, dataProcessingConsent: true, automaticApplicationConsent: false }, false);
};
