import { AUTO_APPLY_PLATFORM_MANIFESTS } from './platformManifests';
import type { PlatformCapability } from '../integrations/types';

export type AutoApplyPlatform = {
  id: (typeof AUTO_APPLY_PLATFORM_MANIFESTS)[number]['id'];
  name: string;
  status: 'Verification Required';
  supportedCapabilities: PlatformCapability[];
};

export const AUTO_APPLY_PLATFORMS: AutoApplyPlatform[] = AUTO_APPLY_PLATFORM_MANIFESTS.map((manifest) => ({
  id: manifest.id,
  name: manifest.name,
  status: 'Verification Required',
  supportedCapabilities: Object.entries(manifest.capabilities)
    .filter(([, evidence]) => evidence.classification === 'VERIFIED_SUPPORTED')
    .map(([capability]) => capability as PlatformCapability),
}));
