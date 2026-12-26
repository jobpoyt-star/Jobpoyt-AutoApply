export type AutomationStatus = 'not_setup' | 'paused' | 'enabled';

export type AutoApplyDashboardSettings = {
  autoApplyStatus: AutomationStatus;
  minimumMatchScore: number;
  dailyApplicationLimit: number;
  preferredPlatforms: string[];
  emailNotifications: boolean;
  inAppNotifications: boolean;
};

export type DashboardAccessContext = {
  authenticated: boolean;
  eligibleCandidateRole: boolean;
  candidateDashboardAudience: boolean;
  premiumSubscription: boolean;
  subscriptionActive: boolean;
  globalFeatureEnabled: boolean;
};
