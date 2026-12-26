export type AutoApplyEducation = {
  degree: string;
  institution: string;
  graduationYear: string;
};

export type AutoApplyEmployment = {
  title: string;
  company: string;
  duration: string;
  description: string;
};

export type AutoApplyCandidateProfile = {
  full_name: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  country: string;
  current_designation: string;
  current_company: string;
  professional_summary: string;
  total_experience_years: number | null;
  relevant_experience_years: number | null;
  salary_current: number | null;
  salary_expected: number | null;
  notice_period: string;
  work_authorization: string;
  willing_to_relocate: boolean;
  skills: string[];
  education: AutoApplyEducation[];
  employment_history: AutoApplyEmployment[];
  linkedin_url: string;
  portfolio_url: string;
  github_url: string;
};

export type AutoApplyPreferences = {
  preferred_job_titles: string[];
  preferred_locations: string[];
  preferred_platforms: string[];
  preferred_skills: string[];
  preferred_companies: string[];
  excluded_companies: string[];
  preferred_industries: string[];
  excluded_industries: string[];
  work_modes: string[];
  employment_types: string[];
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string;
  notice_period: string;
  minimum_match_score: number;
  daily_application_limit: number;
  timezone: string;
  notification_preferences: {
    email: boolean;
    in_app: boolean;
  };
};

export type AutoApplyOnboardingDraft = {
  profile: AutoApplyCandidateProfile;
  preferences: AutoApplyPreferences;
  dataProcessingConsent: boolean;
  automaticApplicationConsent: boolean;
};

export type AutoApplyResume = {
  id: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  status: 'ACTIVE' | 'REPLACED' | 'DELETED';
  imported_from_legacy: boolean;
  created_at: string;
  cleanup_warning?: string;
};

export type AutoApplyOnboardingState = {
  onboarding_status: 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
  onboarding_step: number;
  onboarding_completed_steps: number[];
  onboarding_draft: AutoApplyOnboardingDraft | Record<string, never>;
  profile: AutoApplyCandidateProfile | null;
  preferences: AutoApplyPreferences | null;
  consents: {
    data_processing: boolean;
    automatic_application: boolean;
  };
  resume: AutoApplyResume | null;
};
