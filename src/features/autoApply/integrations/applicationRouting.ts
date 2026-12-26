import { validatePlatformJobUrl } from './platformUrl.ts';
import type {
  ApplicationRoute,
  CapabilityEvidence,
  PlatformConnectionMetadata,
  PlatformId,
} from './types.ts';

export type ApplicationRoutingContext = {
  platformId: PlatformId;
  candidateHasRequiredProfile: boolean;
  candidateHasResume: boolean;
  requiredDocumentMissing: boolean;
  screeningQuestionCount: number;
  candidateConfirmationRequired: boolean;
  connectedAccount: PlatformConnectionMetadata | null;
  platformEnabled: boolean;
  discoveryEnabled: boolean;
  submissionEnabled: boolean;
  automationEnabled: boolean;
  automationConsent: boolean;
  manualRedirectEnabled: boolean;
  capabilities: {
    candidateApplicationSubmission: CapabilityEvidence;
    manualRedirect: CapabilityEvidence;
  };
  jobUrl: string | null;
  allowedJobDomains: readonly string[];
};

const route = (
  action: ApplicationRoute['action'],
  reason: ApplicationRoute['reason'],
  message: string,
  redirectUrl: string | null = null,
): ApplicationRoute => ({ action, reason, message, redirectUrl });

export const routeApplication = (context: ApplicationRoutingContext): ApplicationRoute => {
  if (!context.candidateHasRequiredProfile) {
    return route('MANUAL', 'MISSING_PROFILE_DETAILS', 'Complete the required candidate profile details first.');
  }
  if (!context.candidateHasResume) {
    return route('MANUAL', 'MISSING_RESUME', 'Add a resume before continuing.');
  }
  if (context.requiredDocumentMissing) {
    return route('MANUAL', 'DOCUMENT_REQUIRED', 'A required document needs candidate review.');
  }
  if (context.screeningQuestionCount > 0) {
    return route('MANUAL', 'SCREENING_QUESTIONS', 'Review and answer the platform screening questions.');
  }
  if (context.candidateConfirmationRequired) {
    return route('MANUAL', 'CANDIDATE_CONFIRMATION', 'Candidate confirmation is required before proceeding.');
  }

  const submissionCapability = context.capabilities.candidateApplicationSubmission.classification;
  const canSubmit = context.platformEnabled
    && context.submissionEnabled
    && context.automationEnabled
    && context.automationConsent
    && context.connectedAccount?.status === 'CONNECTED'
    && context.capabilities.candidateApplicationSubmission.classification === 'VERIFIED_SUPPORTED';

  if (canSubmit) {
    return route('AUTOMATIC_ELIGIBLE', 'AUTOMATIC_APPLICATION_ELIGIBLE', 'Eligible for a future authorized submission; no application has been submitted.');
  }

  const needsAuthorization = submissionCapability === 'PARTNER_APPROVAL_REQUIRED'
    || submissionCapability === 'COMMERCIAL_AGREEMENT_REQUIRED'
    || context.connectedAccount?.status === 'REAUTHORIZATION_REQUIRED'
    || context.connectedAccount?.status === 'TOKEN_EXPIRED';
  if (needsAuthorization) {
    return route('MANUAL', 'AUTHORIZATION_REQUIRED', 'Approved platform authorization is required; no account connection is available now.');
  }

  if (context.manualRedirectEnabled
    && ['MANUAL_REDIRECT_ONLY', 'VERIFIED_SUPPORTED'].includes(context.capabilities.manualRedirect.classification)
    && context.jobUrl) {
    const safeUrl = validatePlatformJobUrl(context.jobUrl, context.allowedJobDomains);
    if (safeUrl.ok) {
      return route('REDIRECT', 'REDIRECT_REQUIRED', 'Continue on the exact verified platform job page. A redirect is not a submitted application.', safeUrl.value);
    }
  }

  if (!context.platformEnabled || !context.discoveryEnabled || !context.submissionEnabled) {
    return route('BLOCKED', 'INTEGRATION_DISABLED', 'Platform integration is disabled by the backend.');
  }
  if (submissionCapability === 'NOT_SUPPORTED' || submissionCapability === 'DISABLED') {
    return route('BLOCKED', 'UNSUPPORTED_APPLICATION_METHOD', 'This platform does not have an approved candidate-side submission method.');
  }
  return route('MANUAL', 'MANUAL_APPLY_REQUIRED', 'Apply directly on the platform. This status does not mean an application was submitted.');
};
