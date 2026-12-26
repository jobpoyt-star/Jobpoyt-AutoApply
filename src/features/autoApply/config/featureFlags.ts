export type AutoApplyFeatureFlags = {
  globalEnabled: boolean;
  candidateAutomationEnabled: boolean;
  platformAvailabilityEnabled: boolean;
  liveDiscoveryEnabled: boolean;
  liveSubmissionEnabled: boolean;
};

const explicitFlag = (name: 'VITE_AUTO_APPLY_ENABLED' | 'VITE_AUTO_APPLY_CANDIDATE_AUTOMATION_ENABLED' | 'VITE_AUTO_APPLY_PLATFORM_AVAILABILITY_ENABLED' | 'VITE_AUTO_APPLY_LIVE_DISCOVERY_ENABLED' | 'VITE_AUTO_APPLY_LIVE_SUBMISSION_ENABLED'): boolean => {
  const env = import.meta.env as Record<string, string | boolean | undefined>;
  return env[name] === true || env[name] === 'true';
};

export const getAutoApplyFeatureFlags = (): AutoApplyFeatureFlags => ({
  globalEnabled: explicitFlag('VITE_AUTO_APPLY_ENABLED') || import.meta.env.DEV,
  candidateAutomationEnabled: explicitFlag('VITE_AUTO_APPLY_CANDIDATE_AUTOMATION_ENABLED'),
  platformAvailabilityEnabled: explicitFlag('VITE_AUTO_APPLY_PLATFORM_AVAILABILITY_ENABLED'),
  liveDiscoveryEnabled: explicitFlag('VITE_AUTO_APPLY_LIVE_DISCOVERY_ENABLED'),
  liveSubmissionEnabled: explicitFlag('VITE_AUTO_APPLY_LIVE_SUBMISSION_ENABLED'),
});
