import { isCandidatePremium, isSubscriptionActive } from '../../../utils/candidateSubscriptionHelpers.ts';

type EntitlementInput = {
  authenticated: boolean;
  role?: string | null;
  careerStage?: string | null;
  subscriptionPlan?: string | null;
  subscriptionAudience?: string | null;
  legacyCandidateOwnershipConfirmed?: boolean;
  subscriptionStatus?: string | null;
  subscriptionEndDate?: string | null;
  globalFeatureEnabled: boolean;
  restrictedTestCandidate?: boolean;
};

export const hasDashboardAccess = ({
  authenticated,
  role,
  careerStage,
  subscriptionPlan,
  subscriptionAudience,
  legacyCandidateOwnershipConfirmed = false,
  subscriptionStatus,
  subscriptionEndDate,
  globalFeatureEnabled,
  restrictedTestCandidate = false,
}: EntitlementInput): boolean => {
  const plan = subscriptionPlan?.toLowerCase() || '';
  const legacyPlan = ['premium', 'pro', 'enterprise'].includes(plan);
  const candidateOwned = subscriptionAudience === 'candidate'
    || (subscriptionAudience === null && legacyCandidateOwnershipConfirmed && legacyPlan);
  return authenticated
    && role === 'job_seeker'
    && careerStage === 'experienced'
    && candidateOwned
    && isCandidatePremium(plan)
    && subscriptionStatus === 'active'
    && isSubscriptionActive(subscriptionEndDate)
    && (globalFeatureEnabled || restrictedTestCandidate);
};

export const eligibleCandidatePlans = [
  'premium',
  'pro',
  'enterprise',
  'premium_monthly',
  'premium_3_month',
] as const;
