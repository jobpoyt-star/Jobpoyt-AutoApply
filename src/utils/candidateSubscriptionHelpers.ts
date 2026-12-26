const premiumPlans = new Set([
  'premium',
  'pro',
  'enterprise',
  'premium_monthly',
  'premium_3_month',
]);

export function isCandidatePremium(plan: string | null | undefined): boolean {
  if (!plan) return false;
  return premiumPlans.has(plan.toLowerCase().trim());
}

export function isSubscriptionActive(endDate: string | Date | null | undefined): boolean {
  if (!endDate) return false;
  try {
    return new Date(endDate) > new Date();
  } catch {
    return false;
  }
}
