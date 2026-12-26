export type ApplicationDecisionReason =
  | 'PREMIUM_REQUIRED'
  | 'EXPERIENCED_CANDIDATE_REQUIRED'
  | 'ONBOARDING_REQUIRED'
  | 'DATA_CONSENT_REQUIRED'
  | 'AUTOMATION_PAUSED'
  | 'MATCH_BELOW_THRESHOLD'
  | 'JOB_UNAVAILABLE'
  | 'MANDATORY_ELIGIBILITY_FAILED'
  | 'COMPANY_EXCLUDED'
  | 'TITLE_EXCLUDED'
  | 'DUPLICATE_APPLICATION'
  | 'DAILY_LIMIT_REACHED'
  | 'MISSING_PROFILE_INFORMATION'
  | 'MISSING_RESUME'
  | 'SCREENING_REVIEW_REQUIRED'
  | 'CANDIDATE_REVIEW_REQUIRED'
  | 'AUTOMATIC_CONSENT_REQUIRED'
  | 'PLATFORM_UNAVAILABLE'
  | 'PLATFORM_AUTHORIZATION_REQUIRED'
  | 'AUTOMATIC_SUBMISSION_DISABLED'
  | 'READY_FOR_AUTHORIZED_SUBMISSION';

export type ApplicationDecisionRoute =
  | 'SKIPPED'
  | 'PENDING_ACTION'
  | 'MANUAL_APPLICATION'
  | 'CANDIDATE_REVIEW'
  | 'READY';

export type ApplicationDecisionContext = {
  candidateIsExperienced: boolean;
  hasActivePremiumEntitlement: boolean;
  onboardingComplete: boolean;
  dataProcessingConsent: boolean;
  automaticApplicationConsent: boolean;
  candidateAutomationEnabled: boolean;
  candidateAutomationPaused: boolean;
  minimumMatchScore: number;
  matchScore: number;
  jobAvailable: boolean;
  mandatoryEligibilityMet: boolean | null;
  companyName: string | null;
  jobTitle: string;
  excludedCompanies: readonly string[];
  excludedJobTitles: readonly string[];
  duplicateApplication: boolean;
  dailyApplicationLimitReached: boolean;
  requiredProfileInformationPresent: boolean;
  resumeAvailable: boolean;
  requiredScreeningQuestions: number;
  candidateReviewRequired: boolean;
  platformEnabled: boolean;
  submissionCapabilityVerified: boolean;
  authorizedPlatformConnection: boolean;
  globalSubmissionEnabled: boolean;
};

export type ApplicationDecision = {
  route: ApplicationDecisionRoute;
  reason: ApplicationDecisionReason;
  createsSubmissionTask: false;
};

const normalized = (value: string | null | undefined) => (value || '').trim().toLocaleLowerCase();

const decision = (
  route: ApplicationDecisionRoute,
  reason: ApplicationDecisionReason,
): ApplicationDecision => ({ route, reason, createsSubmissionTask: false });

export const decideApplicationRoute = (
  context: ApplicationDecisionContext,
): ApplicationDecision => {
  if (!context.hasActivePremiumEntitlement) return decision('SKIPPED', 'PREMIUM_REQUIRED');
  if (!context.candidateIsExperienced) return decision('SKIPPED', 'EXPERIENCED_CANDIDATE_REQUIRED');
  if (!context.onboardingComplete) return decision('PENDING_ACTION', 'ONBOARDING_REQUIRED');
  if (!context.dataProcessingConsent) return decision('SKIPPED', 'DATA_CONSENT_REQUIRED');

  const excludedCompany = normalized(context.companyName);
  if (excludedCompany && context.excludedCompanies.some((company) => normalized(company) === excludedCompany)) {
    return decision('SKIPPED', 'COMPANY_EXCLUDED');
  }
  const normalizedTitle = normalized(context.jobTitle);
  if (context.excludedJobTitles.some((title) => normalized(title) === normalizedTitle)) {
    return decision('SKIPPED', 'TITLE_EXCLUDED');
  }

  if (context.duplicateApplication) return decision('SKIPPED', 'DUPLICATE_APPLICATION');
  if (!context.jobAvailable) return decision('SKIPPED', 'JOB_UNAVAILABLE');
  if (context.mandatoryEligibilityMet === false) return decision('SKIPPED', 'MANDATORY_ELIGIBILITY_FAILED');
  if (context.mandatoryEligibilityMet === null) return decision('CANDIDATE_REVIEW', 'CANDIDATE_REVIEW_REQUIRED');
  if (!Number.isInteger(context.minimumMatchScore)
    || context.minimumMatchScore < 50
    || context.minimumMatchScore > 100
    || !Number.isInteger(context.matchScore)
    || context.matchScore < context.minimumMatchScore) {
    return decision('SKIPPED', 'MATCH_BELOW_THRESHOLD');
  }
  if (context.candidateAutomationPaused || !context.candidateAutomationEnabled) {
    return decision('CANDIDATE_REVIEW', 'AUTOMATION_PAUSED');
  }
  if (context.dailyApplicationLimitReached) return decision('CANDIDATE_REVIEW', 'DAILY_LIMIT_REACHED');
  if (!context.requiredProfileInformationPresent) {
    return decision('PENDING_ACTION', 'MISSING_PROFILE_INFORMATION');
  }
  if (!context.resumeAvailable) return decision('PENDING_ACTION', 'MISSING_RESUME');
  if (context.requiredScreeningQuestions > 0) {
    return decision('PENDING_ACTION', 'SCREENING_REVIEW_REQUIRED');
  }
  if (context.candidateReviewRequired) return decision('CANDIDATE_REVIEW', 'CANDIDATE_REVIEW_REQUIRED');
  if (!context.automaticApplicationConsent) {
    return decision('MANUAL_APPLICATION', 'AUTOMATIC_CONSENT_REQUIRED');
  }
  if (!context.platformEnabled || !context.submissionCapabilityVerified) {
    return decision('MANUAL_APPLICATION', 'PLATFORM_UNAVAILABLE');
  }
  if (!context.authorizedPlatformConnection) {
    return decision('MANUAL_APPLICATION', 'PLATFORM_AUTHORIZATION_REQUIRED');
  }
  if (!context.globalSubmissionEnabled) {
    return decision('MANUAL_APPLICATION', 'AUTOMATIC_SUBMISSION_DISABLED');
  }

  return decision('READY', 'READY_FOR_AUTHORIZED_SUBMISSION');
};

export type ScreeningAnswerType =
  | 'SHORT_TEXT'
  | 'LONG_TEXT'
  | 'YES_NO'
  | 'NUMBER'
  | 'SINGLE_SELECT'
  | 'MULTI_SELECT'
  | 'DATE';

export type ScreeningQuestion = {
  answerType: ScreeningAnswerType;
  required: boolean;
  options?: readonly string[];
  sensitive?: boolean;
  requiresPersonalDeclaration?: boolean;
};

export type ScreeningAnswerValidation =
  | { valid: true; normalizedValue: string | null }
  | { valid: false; reason: 'REQUIRED' | 'INVALID_FORMAT' | 'INVALID_OPTION' | 'CANDIDATE_REVIEW_REQUIRED' };

export const validateScreeningAnswer = (
  question: ScreeningQuestion,
  value: unknown,
  candidateConfirmed = false,
): ScreeningAnswerValidation => {
  if ((question.sensitive || question.requiresPersonalDeclaration) && !candidateConfirmed) {
    return { valid: false, reason: 'CANDIDATE_REVIEW_REQUIRED' };
  }

  const isEmpty = value === null
    || value === undefined
    || (typeof value === 'string' && value.trim() === '')
    || (Array.isArray(value) && value.length === 0);
  if (isEmpty) {
    return question.required
      ? { valid: false, reason: 'REQUIRED' }
      : { valid: true, normalizedValue: null };
  }

  if (question.answerType === 'YES_NO') {
    return typeof value === 'boolean'
      ? { valid: true, normalizedValue: value ? 'true' : 'false' }
      : { valid: false, reason: 'INVALID_FORMAT' };
  }
  if (question.answerType === 'NUMBER') {
    return (typeof value === 'number' && Number.isFinite(value))
      || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
      ? { valid: true, normalizedValue: String(value).trim() }
      : { valid: false, reason: 'INVALID_FORMAT' };
  }
  if (question.answerType === 'DATE') {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return { valid: false, reason: 'INVALID_FORMAT' };
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
      ? { valid: true, normalizedValue: value }
      : { valid: false, reason: 'INVALID_FORMAT' };
  }
  if (question.answerType === 'SINGLE_SELECT') {
    return typeof value === 'string' && (question.options || []).includes(value)
      ? { valid: true, normalizedValue: value }
      : { valid: false, reason: 'INVALID_OPTION' };
  }
  if (question.answerType === 'MULTI_SELECT') {
    return Array.isArray(value)
      && value.every((item) => typeof item === 'string' && (question.options || []).includes(item))
      ? { valid: true, normalizedValue: JSON.stringify([...new Set(value)]) }
      : { valid: false, reason: 'INVALID_OPTION' };
  }
  if (typeof value !== 'string') return { valid: false, reason: 'INVALID_FORMAT' };
  const trimmed = value.trim();
  const maxLength = question.answerType === 'SHORT_TEXT' ? 500 : 5000;
  return trimmed.length > 0 && trimmed.length <= maxLength
    ? { valid: true, normalizedValue: trimmed }
    : { valid: false, reason: 'INVALID_FORMAT' };
};
