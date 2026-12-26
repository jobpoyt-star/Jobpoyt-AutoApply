import React, { useEffect, useMemo, useState } from 'react';
import {
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  MenuItem,
  Pagination,
  Slider,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  AutoAwesome,
  Bolt,
  BookmarkAdd,
  BookmarkRemove,
  Link,
  LinkOff,
  Refresh,
  WorkOutline,
} from '@mui/icons-material';
import { AutoApplyLayout } from '../../../components/AutoApplyLayout';
import { OnboardingStepper } from '../components/OnboardingStepper';
import { ManualApplyPanel } from '../components/ManualApplyPanel';
import { ApplicationTrackingPanel } from '../components/ApplicationTrackingPanel';
import { AUTO_APPLY_PLATFORMS } from '../config/platformRegistry';
import { normalizeConnectionState } from '../integrations/connectionLifecycle';
import type { AutoApplyDashboardSettings } from '../types/autoApply.types';
import { autoApplyApi } from '../services/autoApplyApi';
import {
  filterAndSortMatchedJobs,
  paginateMatchedJobs,
  type MatchedJobFilters,
} from '../utils/matchedJobs';

const initialMatchedJobFilters: MatchedJobFilters = {
  search: '',
  platform: '',
  minimumScore: 0,
  eligibility: '',
  location: '',
  workMode: '',
  sortBy: 'score',
};

const MATCHED_JOBS_PAGE_SIZE = 9;

type PlatformView = {
  id: string;
  name: string;
  status: string;
  enabled: boolean;
  discoverySupported: boolean;
  manualRedirectSupported: boolean;
  allowedRedirectDomains: string[];
  capabilityStatuses: Record<string, string>;
  verificationSources: string[];
  healthStatus: string;
  lastVerifiedAt: string | null;
  discoveryHealth: {
    last_success_at?: string | null;
    last_failure_at?: string | null;
    last_error_code?: string | null;
    last_http_status?: number | null;
  } | null;
};

type ConnectionView = {
  status: string;
  healthStatus: string;
  lastVerifiedAt: string | null;
  lastErrorCode: string | null;
};

type MatchView = {
  id?: string;
  external_job_id?: string;
  external_job?: Record<string, unknown> | null;
  match_score?: number | null;
  eligibility_status?: string | null;
  saved_at?: string;
  explanation?: Record<string, unknown> | null;
  score_breakdown?: Record<string, unknown> | null;
  algorithm_version?: string | null;
};

type BackgroundDiscoveryView = {
  enabled: boolean;
  paused: boolean;
  intervalMinutes: number;
  providerIds: string[];
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  status: string;
  jobsDiscovered: number;
  matchesFound: number;
  failedCount: number;
};

type ActivityLogView = {
  id: number;
  action: string;
  entity_type: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
};

type BackgroundNotificationView = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  read_at?: string | null;
  notification_type?: string;
};

const initialBackgroundDiscovery: BackgroundDiscoveryView = {
  enabled: false,
  paused: false,
  intervalMinutes: 60,
  providerIds: [],
  nextRunAt: null,
  lastRunAt: null,
  lastSuccessAt: null,
  status: 'DISABLED',
  jobsDiscovered: 0,
  matchesFound: 0,
  failedCount: 0,
};

const activityPageSize = 20;

const backgroundProviderOptions = [
  ['adzuna', 'Adzuna'],
  ['greenhouse', 'Greenhouse'],
  ['lever', 'Lever'],
  ['ashby', 'Ashby'],
] as const;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};

const asStringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const asFiniteNumber = (value: unknown): number | null => {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const activityActionLabels: Record<string, string> = {
  DISCOVERY_SCHEDULED: 'Discovery scheduled',
  DISCOVERY_STARTED: 'Discovery started',
  DISCOVERY_COMPLETED: 'Discovery completed',
  DISCOVERY_FAILED: 'Discovery failed',
  DISCOVERY_RETRY_SCHEDULED: 'Retry scheduled',
  DISCOVERY_CANCELLED: 'Discovery cancelled',
  PROVIDER_PROCESSING: 'Provider request',
  AUTOMATION_ENABLED: 'Background discovery enabled',
  AUTOMATION_PAUSED: 'Background discovery paused',
  AUTOMATION_RESUMED: 'Background discovery resumed',
  AUTOMATION_DISABLED: 'Background discovery disabled',
};

const summarizeActivity = (entry: ActivityLogView): string => {
  const details = asRecord(entry.details);
  const parts: string[] = [];
  if (typeof details.providerId === 'string') parts.push(details.providerId);
  if (typeof details.status === 'string') parts.push(details.status.replace(/_/g, ' ').toLowerCase());
  if (typeof details.jobsDiscovered === 'number') parts.push(`${details.jobsDiscovered} jobs`);
  if (typeof details.matchesFound === 'number') parts.push(`${details.matchesFound} matches`);
  if (typeof details.jobsFound === 'number') parts.push(`${details.jobsFound} listings`);
  if (typeof details.errorCode === 'string') parts.push(details.errorCode.replace(/_/g, ' ').toLowerCase());
  return parts.join(' · ') || 'Auto Apply background discovery event';
};

const platformStatusLabel = (status: string | undefined) => {
  const labels: Record<string, string> = {
    AVAILABLE: 'Integration Available',
    UNVERIFIED: 'Unverified',
    VERIFICATION_REQUIRED: 'Verification Required',
    PARTNER_APPROVAL_REQUIRED: 'Partner approval required',
    COMMERCIAL_AGREEMENT_REQUIRED: 'Commercial agreement required',
    MANUAL_APPLY_ONLY: 'Manual apply only',
    TEMPORARILY_DISABLED: 'Temporarily disabled',
    DISABLED: 'Disabled',
  };
  return status ? labels[status] || status.replace(/_/g, ' ').toLowerCase() : 'Verification Required';
};

const tabs = [
  'Overview',
  'Matched Jobs',
  'Applied Jobs',
  'Pending Actions',
  'Saved Jobs',
  'Failed Applications',
  'Activity History',
  'Notifications',
  'Connected Platforms',
  'Settings',
] as const;

type AutoApplyDashboardProps = {
  userId: string;
  onSignOut: () => Promise<void>;
};

const AutoApplyDashboard: React.FC<AutoApplyDashboardProps> = ({ userId, onSignOut }) => {
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const isSmallScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [tab, setTab] = useState(0);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [consentToRevoke, setConsentToRevoke] = useState<'data_processing' | 'automatic_application' | null>(null);
  const [consentSaving, setConsentSaving] = useState(false);
  const [consentMessage, setConsentMessage] = useState('');
  const [reloadToken, setReloadToken] = useState(0);
  const [onboardingStatus, setOnboardingStatus] = useState('NOT_STARTED');
  const [settings, setSettings] = useState<AutoApplyDashboardSettings>({
    autoApplyStatus: 'not_setup',
    minimumMatchScore: 85,
    dailyApplicationLimit: 20,
    preferredPlatforms: [],
    emailNotifications: true,
    inAppNotifications: true,
  });
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState('');
  const [storedSettings, setStoredSettings] = useState<Record<string, unknown>>({});
  const [excludedCompaniesText, setExcludedCompaniesText] = useState('');
  const [excludedJobTitlesText, setExcludedJobTitlesText] = useState('');
  const [candidateAutoApplyEnabled, setCandidateAutoApplyEnabled] = useState(false);
  const [candidateAutoApplyPaused, setCandidateAutoApplyPaused] = useState(false);
  const [applicationReviewRequired, setApplicationReviewRequired] = useState(true);
  const [backendDenied, setBackendDenied] = useState(false);
  const [backendStats, setBackendStats] = useState({
    discovered_jobs: 0,
    matched_jobs: 0,
    applications_submitted: 0,
    pending_actions: 0,
    manual_apply_required: 0,
    failed_applications: 0,
  });
  const [backendPlatforms, setBackendPlatforms] = useState<PlatformView[]>(
    AUTO_APPLY_PLATFORMS.map((platform) => ({
      id: platform.id,
      name: platform.name,
      status: platform.status,
      enabled: false,
      discoverySupported: false,
      manualRedirectSupported: false,
      allowedRedirectDomains: [],
      capabilityStatuses: {},
      verificationSources: [],
      healthStatus: 'UNKNOWN',
      lastVerifiedAt: null,
      discoveryHealth: null,
    })),
  );
  const [backendConnections, setBackendConnections] = useState<Record<string, ConnectionView>>({});
  const [connectionError, setConnectionError] = useState('');
  const [fixtureDiscoveryEnabled, setFixtureDiscoveryEnabled] = useState(false);
  const [externalDiscoveryEnabled, setExternalDiscoveryEnabled] = useState(false);
  const [backgroundDiscoveryAvailable, setBackgroundDiscoveryAvailable] = useState(false);
  const [backgroundDiscovery, setBackgroundDiscovery] = useState<BackgroundDiscoveryView>(initialBackgroundDiscovery);
  const [backgroundDiscoverySaving, setBackgroundDiscoverySaving] = useState(false);
  const [backgroundDiscoveryMessage, setBackgroundDiscoveryMessage] = useState('');
  const [backgroundNotifications, setBackgroundNotifications] = useState<BackgroundNotificationView[]>([]);
  const [backgroundNotificationsError, setBackgroundNotificationsError] = useState('');
  const [dataProcessingConsented, setDataProcessingConsented] = useState(false);
  const [activityLogs, setActivityLogs] = useState<ActivityLogView[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState('');
  const [activityFilter, setActivityFilter] = useState('all');
  const [activityPage, setActivityPage] = useState(1);
  const [activityTotal, setActivityTotal] = useState(0);
  const [externalPageTokens, setExternalPageTokens] = useState<Record<string, string>>({});
  const [matchedJobs, setMatchedJobs] = useState<MatchView[]>([]);
  const [savedJobs, setSavedJobs] = useState<MatchView[]>([]);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsSaving, setJobsSaving] = useState<string | null>(null);
  const [jobsError, setJobsError] = useState('');
  const [jobsMessage, setJobsMessage] = useState('');
  const [matchedJobFilters, setMatchedJobFilters] = useState<MatchedJobFilters>(initialMatchedJobFilters);
  const [matchedJobsPage, setMatchedJobsPage] = useState(1);
  const [explanationMatch, setExplanationMatch] = useState<MatchView | null>(null);

  const filteredMatchedJobs = useMemo(
    () => filterAndSortMatchedJobs(matchedJobs, matchedJobFilters),
    [matchedJobs, matchedJobFilters],
  );
  const matchedJobsPageCount = Math.max(1, Math.ceil(filteredMatchedJobs.length / MATCHED_JOBS_PAGE_SIZE));
  const paginatedMatchedJobs = useMemo(
    () => paginateMatchedJobs(filteredMatchedJobs, matchedJobsPage, MATCHED_JOBS_PAGE_SIZE),
    [filteredMatchedJobs, matchedJobsPage],
  );
  const availableMatchPlatforms = useMemo(() => [...new Set(matchedJobs
    .map((item) => {
      const platformId = asRecord(item.external_job).platform_id;
      return typeof platformId === 'string' ? platformId : '';
    })
    .filter(Boolean))].sort((left, right) => left.localeCompare(right)), [matchedJobs]);
  const hasActiveMatchedJobFilters = matchedJobFilters.search !== ''
    || matchedJobFilters.platform !== ''
    || matchedJobFilters.minimumScore !== 0
    || matchedJobFilters.eligibility !== ''
    || matchedJobFilters.location !== ''
    || matchedJobFilters.workMode !== ''
    || matchedJobFilters.sortBy !== 'score';

  const updateMatchedJobFilters = (updates: Partial<MatchedJobFilters>) => {
    setMatchedJobFilters((current) => ({ ...current, ...updates }));
    setMatchedJobsPage(1);
  };

  const clearMatchedJobFilters = () => {
    setMatchedJobFilters(initialMatchedJobFilters);
    setMatchedJobsPage(1);
  };

  useEffect(() => {
    let active = true;
    const loadBackend = async () => {
      try {
        setSettingsLoading(true);
        const entitlementResult = await autoApplyApi.getEntitlement();
        const entitlement = entitlementResult.entitlement as Record<string, unknown> | undefined;
        if (entitlement?.dashboard_access !== true) {
          if (active) setBackendDenied(true);
          return;
        }
        const [
          settingsResult,
          statsResult,
          platformsResult,
          onboardingResult,
          featureAvailabilityResult,
        ] = await Promise.all([
          autoApplyApi.getSettings(),
          autoApplyApi.getDashboardStats(),
          autoApplyApi.getPlatformRegistry(),
          autoApplyApi.getOnboarding(),
          autoApplyApi.getFeatureAvailability(),
        ]);
        if (!active) return;
        setBackendDenied(false);
        setFixtureDiscoveryEnabled(featureAvailabilityResult.fixtureDiscoveryEnabled === true);
        setExternalDiscoveryEnabled(featureAvailabilityResult.externalDiscoveryEnabled === true);
        setBackgroundDiscoveryAvailable(featureAvailabilityResult.backgroundDiscoveryAvailable === true);
        setOnboardingStatus(onboardingResult.onboarding_status);
        const hasDataProcessingConsent = asRecord(onboardingResult.consents).data_processing === true;
        setDataProcessingConsented(hasDataProcessingConsent);
        void autoApplyApi.getBackgroundNotifications(10, 0)
          .then((result) => {
            if (!active) return;
            setBackgroundNotifications(Array.isArray(result.items)
              ? result.items as BackgroundNotificationView[]
              : []);
            setBackgroundNotificationsError('');
          })
          .catch(() => {
            if (active) setBackgroundNotificationsError('Background notifications are unavailable.');
          });
        const row = settingsResult.settings as Record<string, unknown> | null;
        if (row) {
          setStoredSettings(row);
          setExcludedCompaniesText(asStringList(row.excluded_companies).join('\n'));
          setExcludedJobTitlesText(asStringList(row.excluded_job_titles).join('\n'));
          setCandidateAutoApplyEnabled(row.candidate_auto_apply_enabled === true);
          setCandidateAutoApplyPaused(row.candidate_auto_apply_paused === true);
          setApplicationReviewRequired(row.application_review_required !== false);
          setSettings((current) => ({
            ...current,
            minimumMatchScore: Number(row.minimum_match_score ?? 85),
            dailyApplicationLimit: Number(row.daily_application_limit ?? 20),
            preferredPlatforms: Array.isArray(row.preferred_platforms) ? row.preferred_platforms.map(String) : [],
            emailNotifications: Boolean((row.notification_preferences as Record<string, unknown> | undefined)?.email),
            inAppNotifications: Boolean((row.notification_preferences as Record<string, unknown> | undefined)?.in_app),
          }));
          setBackgroundDiscovery({
            enabled: row.background_discovery_enabled === true,
            paused: row.background_discovery_paused === true,
            intervalMinutes: Number(row.background_discovery_interval_minutes ?? 60),
            providerIds: Array.isArray(row.background_discovery_providers)
              ? row.background_discovery_providers.filter((id): id is string => typeof id === 'string')
              : [],
            nextRunAt: typeof row.background_discovery_next_run_at === 'string'
              ? row.background_discovery_next_run_at
              : null,
            lastRunAt: typeof row.background_discovery_last_run_at === 'string'
              ? row.background_discovery_last_run_at
              : null,
            lastSuccessAt: typeof row.background_discovery_last_success_at === 'string'
              ? row.background_discovery_last_success_at
              : null,
            status: typeof row.background_discovery_status === 'string'
              ? row.background_discovery_status
              : 'DISABLED',
            jobsDiscovered: Number(row.background_discovery_jobs_discovered ?? 0),
            matchesFound: Number(row.background_discovery_matches_found ?? 0),
            failedCount: Number(row.background_discovery_failed_count ?? 0),
          });
        }
        setBackendStats((statsResult.stats as typeof backendStats) || backendStats);
        const platforms = platformsResult.platforms as Array<{
          platform_id?: string;
          name?: string;
          integration_status?: string;
          platform_enabled?: boolean;
          discovery_supported?: boolean;
          manual_redirect_supported?: boolean;
          allowed_redirect_domains?: unknown;
          capability_statuses?: unknown;
          verification_sources?: unknown;
          health_status?: string;
          last_verified_at?: string | null;
          discovery_health?: PlatformView['discoveryHealth'];
        }> | undefined;
        if (platforms) {
          setBackendPlatforms(platforms.map((platform) => ({
            id: platform.platform_id || '',
            name: platform.name || platform.platform_id || 'Platform',
            status: platformStatusLabel(platform.integration_status),
            enabled: platform.platform_enabled === true,
            discoverySupported: platform.discovery_supported === true,
            manualRedirectSupported: platform.manual_redirect_supported === true,
            allowedRedirectDomains: Array.isArray(platform.allowed_redirect_domains)
              ? platform.allowed_redirect_domains.filter((domain): domain is string => typeof domain === 'string')
              : [],
            capabilityStatuses: platform.capability_statuses && typeof platform.capability_statuses === 'object'
              ? Object.fromEntries(Object.entries(platform.capability_statuses).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
              : {},
            verificationSources: Array.isArray(platform.verification_sources)
              ? platform.verification_sources.filter((source): source is string => typeof source === 'string')
              : [],
            healthStatus: platform.health_status || 'UNKNOWN',
            lastVerifiedAt: platform.last_verified_at || null,
            discoveryHealth: platform.discovery_health || null,
          })));
        }
        if (hasDataProcessingConsent) {
          void autoApplyApi.getPlatformConnections()
            .then((connectionsResult) => {
              if (!active) return;
              const rows = Array.isArray(connectionsResult.connections) ? connectionsResult.connections : [];
              setBackendConnections(Object.fromEntries(rows.flatMap((row) => {
                if (!row || typeof row !== 'object') return [];
                const connection = row as Record<string, unknown>;
                if (typeof connection.platform_id !== 'string') return [];
                return [[connection.platform_id, {
                  status: typeof connection.status === 'string'
                    ? normalizeConnectionState(connection.status) || 'UNKNOWN'
                    : 'UNKNOWN',
                  healthStatus: typeof connection.health_status === 'string' ? connection.health_status : 'UNKNOWN',
                  lastVerifiedAt: typeof connection.last_verified_at === 'string' ? connection.last_verified_at : null,
                  lastErrorCode: typeof connection.last_error_code === 'string' ? connection.last_error_code : null,
                }]];
              })));
              setConnectionError('');
            })
            .catch((error: unknown) => {
              if (active) {
                setConnectionError(error instanceof Error
                  ? error.message
                  : 'Platform connection metadata is unavailable.');
              }
            });
        } else {
          setBackendConnections({});
          setConnectionError('');
        }
      } catch (error) {
        if (active) {
          setBackendDenied(true);
          setSettingsMessage(error instanceof Error ? error.message : 'Unable to load backend settings.');
          setBackgroundNotificationsError('Background notifications are unavailable.');
        }
      } finally {
        if (active) setSettingsLoading(false);
      }
    };
    if (userId) void loadBackend();
    return () => { active = false; };
  }, [userId, reloadToken]);

  useEffect(() => {
    if (tab !== tabs.indexOf('Activity History')) return undefined;
    let active = true;
    setActivityLoading(true);
    setActivityError('');
    void autoApplyApi.getActivityHistory(
      activityPageSize,
      (activityPage - 1) * activityPageSize,
      activityFilter,
    ).then((result) => {
      if (!active) return;
      setActivityLogs(Array.isArray(result.items) ? result.items as ActivityLogView[] : []);
      setActivityTotal(typeof result.total === 'number' ? result.total : 0);
    }).catch((error: unknown) => {
      if (active) setActivityError(error instanceof Error ? error.message : 'Activity history is unavailable.');
    }).finally(() => {
      if (active) setActivityLoading(false);
    });
    return () => { active = false; };
  }, [tab, activityFilter, activityPage, reloadToken]);

  useEffect(() => {
    if (tab !== tabs.indexOf('Matched Jobs') && tab !== tabs.indexOf('Saved Jobs')) return undefined;
    let active = true;
    setJobsLoading(true);
    setJobsError('');
    const loadJobs = async () => {
      try {
        const [matchedResult, savedResult] = await Promise.all([
          autoApplyApi.getMatchedJobs(100, 0),
          autoApplyApi.getSavedJobs(100, 0),
        ]);
        if (!active) return;
        setMatchedJobs(Array.isArray(matchedResult.items) ? matchedResult.items as MatchView[] : []);
        setSavedJobs(Array.isArray(savedResult.items) ? savedResult.items as MatchView[] : []);
        setMatchedJobsPage(1);
      } catch (error) {
        if (active) setJobsError(error instanceof Error ? error.message : 'Unable to load matched jobs.');
      } finally {
        if (active) setJobsLoading(false);
      }
    };
    void loadJobs();
    return () => { active = false; };
  }, [tab, reloadToken]);

  const markNotificationRead = async (notificationId: string) => {
    try {
      await autoApplyApi.markNotificationRead(notificationId, true);
      setBackgroundNotifications((current) => current.map((notification) =>
        notification.id === notificationId
          ? { ...notification, read_at: new Date().toISOString() }
          : notification));
    } catch (error) {
      setBackgroundNotificationsError(error instanceof Error
        ? error.message
        : 'Unable to update notification.');
    }
  };

  const markAllNotificationsRead = async () => {
    try {
      await autoApplyApi.markAllNotificationsRead();
      setBackgroundNotifications((current) => current.map((notification) =>
        notification.read_at ? notification : { ...notification, read_at: new Date().toISOString() }));
    } catch (error) {
      setBackgroundNotificationsError(error instanceof Error
        ? error.message
        : 'Unable to mark notifications read.');
    }
  };

  const saveSettings = async () => {
    setSettingsSaving(true);
    setSettingsMessage('');
    try {
      const updatedSettings = {
        ...storedSettings,
        minimum_match_score: settings.minimumMatchScore,
        daily_application_limit: settings.dailyApplicationLimit,
        preferred_platforms: settings.preferredPlatforms,
        excluded_companies: excludedCompaniesText.split('\n').map((value) => value.trim()).filter(Boolean).slice(0, 50),
        excluded_job_titles: excludedJobTitlesText.split('\n').map((value) => value.trim()).filter(Boolean).slice(0, 50),
        candidate_auto_apply_enabled: candidateAutoApplyEnabled,
        candidate_auto_apply_paused: candidateAutoApplyPaused,
        application_review_required: applicationReviewRequired,
        screening_answers_require_review: true,
        notification_preferences: {
          email: settings.emailNotifications,
          in_app: settings.inAppNotifications,
        },
      };
      await autoApplyApi.saveSettings(updatedSettings);
      setStoredSettings(updatedSettings);
      setSettingsMessage('Settings saved.');
    } catch (error) {
      setSettingsMessage(error instanceof Error ? error.message : 'Unable to save settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const saveBackgroundDiscoveryPreferences = async (
    next = backgroundDiscovery,
  ) => {
    setBackgroundDiscoverySaving(true);
    setBackgroundDiscoveryMessage('');
    try {
      const result = await autoApplyApi.saveBackgroundDiscoveryPreferences({
        enabled: next.enabled,
        paused: next.paused,
        intervalMinutes: next.intervalMinutes,
        providerIds: next.providerIds,
      });
      const saved = asRecord(result.settings);
      setBackgroundDiscovery((current) => ({
        ...current,
        ...next,
        status: typeof saved.status === 'string' ? saved.status : current.status,
      }));
      setBackgroundDiscoveryMessage(next.enabled && !next.paused && !backgroundDiscoveryAvailable
        ? 'Preference saved. The service is unavailable, so no discovery is scheduled.'
        : next.enabled && !next.providerIds.length
          ? 'Choose at least one provider before discovery can be scheduled.'
          : next.paused
            ? 'Background discovery paused.'
            : next.enabled
              ? 'Background discovery preference saved.'
              : 'Background discovery disabled.');
      setReloadToken((current) => current + 1);
    } catch (error) {
      setBackgroundDiscoveryMessage(error instanceof Error
        ? error.message
        : 'Unable to save background discovery preferences.');
    } finally {
      setBackgroundDiscoverySaving(false);
    }
  };

  const refreshMatchedJobs = async () => {
    setJobsLoading(true);
    setJobsError('');
    setJobsMessage('');
    try {
      const result = await autoApplyApi.discoverFixtureMatches();
      const items = Array.isArray(result.items) ? result.items as MatchView[] : [];
      setMatchedJobs(items);
      setMatchedJobsPage(1);
      const savedResult = await autoApplyApi.getSavedJobs(100, 0);
      setSavedJobs(Array.isArray(savedResult.items) ? savedResult.items as MatchView[] : []);
      setJobsMessage(`Generated ${items.length} synthetic matches. No external provider or application site was contacted.`);
    } catch (error) {
      setJobsError(error instanceof Error ? error.message : 'Unable to discover synthetic matched jobs.');
    } finally {
      setJobsLoading(false);
    }
  };

  const refreshExternalJobs = async () => {
    setJobsLoading(true);
    setJobsError('');
    setJobsMessage('');
    try {
      const result = await autoApplyApi.discoverExternalMatches(externalPageTokens);
      const items = Array.isArray(result.items) ? result.items as MatchView[] : [];
      setMatchedJobs(items);
      setMatchedJobsPage(1);
      const savedResult = await autoApplyApi.getSavedJobs(100, 0);
      setSavedJobs(Array.isArray(savedResult.items) ? savedResult.items as MatchView[] : []);
      const providerResults = Array.isArray(result.providers)
        ? result.providers.filter((provider): provider is Record<string, unknown> =>
          Boolean(provider) && typeof provider === 'object')
        : [];
      setExternalPageTokens(Object.fromEntries(providerResults.flatMap((provider) =>
        typeof provider.providerId === 'string' && typeof provider.nextPageToken === 'string'
          ? [[provider.providerId, provider.nextPageToken]]
          : [])));
      const discoveredCount = providerResults.reduce((total, provider) =>
        total + (typeof provider.jobsFound === 'number' ? provider.jobsFound : 0), 0);
      setJobsMessage(`Found ${discoveredCount} external listings. Matching is deterministic; no applications were submitted.`);
    } catch (error) {
      setJobsError(error instanceof Error ? error.message : 'Unable to discover external matched jobs.');
    } finally {
      setJobsLoading(false);
    }
  };

  const setJobSaved = async (item: MatchView, saved: boolean) => {
    const externalJobId = item.external_job_id;
    if (!externalJobId) {
      setJobsError('This job does not have a valid Auto Apply listing ID.');
      return;
    }
    setJobsSaving(externalJobId);
    setJobsError('');
    setJobsMessage('');
    try {
      await autoApplyApi.setSavedJob(externalJobId, saved);
      if (saved) {
        setSavedJobs((current) => current.some((savedJob) => savedJob.external_job_id === externalJobId)
          ? current
          : [{ ...item, saved_at: new Date().toISOString() }, ...current]);
        setJobsMessage('Job saved to your Auto Apply list.');
      } else {
        setSavedJobs((current) => current.filter((savedJob) => savedJob.external_job_id !== externalJobId));
        setJobsMessage('Job removed from saved jobs.');
      }
    } catch (error) {
      setJobsError(error instanceof Error ? error.message : 'Unable to update saved jobs.');
    } finally {
      setJobsSaving(null);
    }
  };

  const createApplicationDecision = async (
    item: MatchView,
    decision: 'SKIP' | 'MANUAL_APPLY' | 'QUEUE_AUTOMATIC',
  ) => {
    const externalJobId = item.external_job_id;
    if (!externalJobId) {
      setJobsError('This matched job does not have a valid listing ID.');
      return;
    }
    setJobsSaving(externalJobId);
    setJobsError('');
    setJobsMessage('');
    try {
      await autoApplyApi.createApplicationDecision(externalJobId, decision);
      setReloadToken((current) => current + 1);
      setJobsMessage(decision === 'SKIP'
        ? 'Job skipped and decision recorded.'
        : decision === 'MANUAL_APPLY'
          ? 'Manual application action created. Complete it from Pending Actions.'
          : 'Automatic application decision queued only if all backend eligibility and consent checks pass.');
    } catch (error) {
      setJobsError(error instanceof Error ? error.message : 'Unable to record application decision.');
    } finally {
      setJobsSaving(null);
    }
  };

  const renderJobCard = (item: MatchView, savedView = false) => {
    const job = asRecord(item.external_job);
    const externalJobId = item.external_job_id || '';
    const explanation = asRecord(item.explanation);
    const scoreBreakdown = asRecord(item.score_breakdown);
    const reasons = [...asStringList(explanation.reasons), ...asStringList(explanation.reviewReasons)];
    const isSaved = savedJobs.some((savedJob) => savedJob.external_job_id === externalJobId);
    const title = typeof job.title === 'string' ? job.title : 'Untitled synthetic listing';
    const location = [job.location, job.country].filter((part): part is string => typeof part === 'string' && part.length > 0).join(', ');
    const company = typeof job.company_name === 'string' ? job.company_name : 'Company not specified';
    const score = typeof item.match_score === 'number' ? item.match_score : null;
    const eligibility = item.eligibility_status || 'REVIEW_REQUIRED';
    const platformId = typeof job.platform_id === 'string' ? job.platform_id : '';
    const synthetic = platformId === 'fixture';
    const providerName = backendPlatforms.find((platform) => platform.id === platformId)?.name
      || platformId.replace(/_/g, ' ');
    const applicationUrl = typeof job.external_application_url === 'string'
      ? job.external_application_url
      : '';
    const jobUrl = typeof job.canonical_url === 'string' ? job.canonical_url : '';
    const externalUrl = applicationUrl || jobUrl;
    const allowedDomains = backendPlatforms.find((platform) => platform.id === platformId)?.allowedRedirectDomains || [];
    const safeExternalUrl = (() => {
      if (synthetic || !externalUrl || job.active === false) return '';
      try {
        const parsed = new URL(externalUrl);
        const host = parsed.hostname.toLowerCase();
        const allowed = parsed.protocol === 'https:'
          && !parsed.username
          && !parsed.password
          && !parsed.port
          && allowedDomains.some((domain) => host === domain.toLowerCase()
            || host.endsWith(`.${domain.toLowerCase()}`));
        const expiresAt = typeof job.expires_at === 'string' ? Date.parse(job.expires_at) : Number.NaN;
        if (!allowed || (Number.isFinite(expiresAt) && expiresAt <= Date.now())) return '';
        return parsed.toString();
      } catch {
        return '';
      }
    })();
    const salaryMin = asFiniteNumber(job.salary_min);
    const salaryMax = asFiniteNumber(job.salary_max);
    const salary = salaryMin !== null || salaryMax !== null
      ? `${salaryMin !== null ? salaryMin.toLocaleString() : '—'}–${salaryMax !== null ? salaryMax.toLocaleString() : '—'} ${typeof job.salary_currency === 'string' ? job.salary_currency : ''}${typeof job.salary_period === 'string' ? ` / ${job.salary_period.toLowerCase()}` : ''}`.trim()
      : null;
    const minimumExperience = asFiniteNumber(job.minimum_experience);
    const maximumExperience = asFiniteNumber(job.maximum_experience);
    const experience = [
      minimumExperience !== null ? `${minimumExperience}+ yrs` : null,
      maximumExperience !== null ? `up to ${maximumExperience} yrs` : null,
    ].filter(Boolean).join(' · ');
    const postedAt = typeof job.posted_at === 'string' ? new Date(job.posted_at) : null;
    const lastVerifiedAt = typeof job.last_verified_at === 'string' ? new Date(job.last_verified_at) : null;
    const available = job.active !== false
      && !(typeof job.expires_at === 'string' && Date.parse(job.expires_at) <= Date.now());
    return (
      <Grid item xs={12} key={externalJobId || item.id || title}>
        <Card variant="outlined" sx={{ borderRadius: 3 }}>
          <CardContent>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} justifyContent="space-between">
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ mb: 0.75 }}>
                  <Typography variant="h6" sx={{ fontWeight: 800 }}>{title}</Typography>
                  <Chip
                    label={synthetic ? 'Synthetic demo' : `External · ${providerName}`}
                    size="small"
                    color={synthetic ? 'info' : 'primary'}
                    variant="outlined"
                  />
                  <Chip
                    label={available ? 'Available at last discovery' : 'No longer available'}
                    size="small"
                    color={available ? 'success' : 'default'}
                    variant="outlined"
                  />
                  <Chip
                    label={eligibility.replace(/_/g, ' ')}
                    size="small"
                    color={eligibility === 'ELIGIBLE' ? 'success' : eligibility === 'INELIGIBLE' ? 'error' : 'warning'}
                    variant="outlined"
                  />
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {company}{location ? ` · ${location}` : ''}
                </Typography>
                {(salary || experience || typeof job.work_mode === 'string' || typeof job.employment_type === 'string') && (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    {[salary, experience, job.work_mode, job.employment_type]
                      .filter((value): value is string => typeof value === 'string' && value.length > 0)
                      .join(' · ')}
                  </Typography>
                )}
                {postedAt && Number.isFinite(postedAt.getTime()) && (
                  <Typography variant="caption" color="text.secondary">
                    Posted {postedAt.toLocaleDateString()}
                  </Typography>
                )}
                {lastVerifiedAt && Number.isFinite(lastVerifiedAt.getTime()) && (
                  <Typography variant="caption" color="text.secondary" display="block">
                    Last seen on provider: {lastVerifiedAt.toLocaleDateString()}
                  </Typography>
                )}
                {typeof job.description === 'string' && (
                  <Typography variant="body2" sx={{ mt: 1 }}>{job.description}</Typography>
                )}
                {score !== null && (
                  <Typography variant="subtitle2" sx={{ mt: 1.5, fontWeight: 800 }}>
                    Deterministic match score: {score}%
                  </Typography>
                )}
                {reasons.length > 0 && (
                  <Box component="ul" sx={{ pl: 2.5, mb: 0, mt: 0.75 }}>
                    {reasons.slice(0, 5).map((reason, index) => (
                      <Typography component="li" variant="body2" color="text.secondary" key={`${index}-${reason}`}>
                        {reason}
                      </Typography>
                    ))}
                  </Box>
                )}
                {Object.entries(scoreBreakdown).some(([factor]) => factor !== 'metadata') && (
                  <Box sx={{ mt: 1.25 }}>
                    <Typography variant="caption" sx={{ fontWeight: 800 }}>Score factors</Typography>
                    <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" sx={{ mt: 0.5 }}>
                      {Object.entries(scoreBreakdown).filter(([factor]) => factor !== 'metadata').map(([factor, value]) => {
                        const details = asRecord(value);
                        return (
                          <Chip
                            key={factor}
                            size="small"
                            variant="outlined"
                            label={`${factor}: ${Number(details.points) || 0}/${Number(details.weight) || 0}`}
                            title={asStringList(details.evidence).join(' ')}
                          />
                        );
                      })}
                    </Stack>
                  </Box>
                )}
              </Box>
              <Stack direction={{ xs: 'row', sm: 'column' }} spacing={1} sx={{ flexShrink: 0 }}>
                <Button
                  variant="text"
                  onClick={() => setExplanationMatch(item)}
                  sx={{ alignSelf: { sm: 'flex-start' } }}
                >
                  Match explanation
                </Button>
                {safeExternalUrl && (
                  <Button
                    component="a"
                    href={safeExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    startIcon={<Link />}
                    sx={{ alignSelf: { sm: 'flex-start' } }}
                  >
                    View on provider
                  </Button>
                )}
                {!savedView && available && eligibility === 'ELIGIBLE' && (
                  <Button
                    variant="contained"
                    color="primary"
                    disabled={!externalJobId || jobsSaving === externalJobId}
                    onClick={() => void createApplicationDecision(item, 'MANUAL_APPLY')}
                    sx={{ alignSelf: { sm: 'flex-start' } }}
                  >
                    Plan manual application
                  </Button>
                )}
                {!savedView && (
                  <Button
                    variant="text"
                    color="inherit"
                    disabled={!externalJobId || jobsSaving === externalJobId}
                    onClick={() => void createApplicationDecision(item, 'SKIP')}
                    sx={{ alignSelf: { sm: 'flex-start' } }}
                  >
                    Skip job
                  </Button>
                )}
                <Button
                  variant={isSaved || savedView ? 'outlined' : 'contained'}
                  startIcon={isSaved || savedView ? <BookmarkRemove /> : <BookmarkAdd />}
                  disabled={!externalJobId || jobsSaving === externalJobId}
                  onClick={() => void setJobSaved(item, !(isSaved || savedView))}
                  sx={{ alignSelf: { sm: 'flex-start' } }}
                >
                  {jobsSaving === externalJobId ? 'Saving…' : isSaved || savedView ? 'Remove saved job' : 'Save job'}
                </Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>
      </Grid>
    );
  };

  const explanationDetails = asRecord(asRecord(explanationMatch?.score_breakdown).metadata);
  const explanationBody = asRecord(explanationMatch?.explanation);
  const explanationFactors = asRecord(explanationMatch?.score_breakdown);
  const explanationFactorDefinitions = [
    ['skills', 'Skills'],
    ['experience', 'Experience'],
    ['role', 'Role'],
    ['location', 'Location and work mode'],
    ['salary', 'Salary'],
    ['availability', 'Availability'],
  ] as const;
  const skillExplanationSections: Array<{ title: string; values: string[]; emptyText: string }> = [
    { title: 'Matched skills', values: asStringList(explanationDetails.matchedSkills), emptyText: 'No exact skills were recorded as matched.' },
    { title: 'Related skills', values: asStringList(explanationDetails.relatedSkills), emptyText: 'No related skills were recorded.' },
    { title: 'Missing mandatory skills', values: asStringList(explanationDetails.missingRequiredSkills), emptyText: 'No missing mandatory skills were recorded.' },
    { title: 'Missing preferred skills', values: asStringList(explanationDetails.missingPreferredSkills), emptyText: 'No missing preferred skills were recorded.' },
  ];
  const explanationReasons = asStringList(explanationBody.reasons);
  const explanationReviewReasons = asStringList(explanationBody.reviewReasons);
  const unknownFactorEvidence = explanationFactorDefinitions.flatMap(([key, label]) => {
    const factor = asRecord(explanationFactors[key]);
    if (factor.status !== 'UNKNOWN') return [];
    const evidence = asStringList(factor.evidence);
    return evidence.length > 0 ? evidence : [`${label} information is unknown.`];
  });
  const explanationAlgorithmVersion = typeof explanationMatch?.algorithm_version === 'string'
    ? explanationMatch.algorithm_version
    : typeof explanationBody.algorithmVersion === 'string'
      ? explanationBody.algorithmVersion
      : 'Unavailable';

  if (settingsLoading) {
    return <AutoApplyLayout onSignOut={onSignOut}><Box sx={{ minHeight: '60vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><CircularProgress /></Box></AutoApplyLayout>;
  }
  if (backendDenied) {
    return (
      <AutoApplyLayout onSignOut={onSignOut}>
        <Box sx={{ maxWidth: 720, mx: 'auto', p: { xs: 2, md: 4 } }}>
          <Card>
            <CardContent>
              <Typography variant="h5" sx={{ fontWeight: 900, mb: 1 }}>AI Auto Apply is unavailable</Typography>
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                Premium access or the feature flag is currently unavailable. You can still withdraw Auto Apply consent and remove this feature's saved data and private resumes.
              </Typography>
              {settingsMessage && <Typography color="error" variant="body2" sx={{ mb: 2 }}>{settingsMessage}</Typography>}
              {consentMessage && <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>{consentMessage}</Typography>}
              <Button
                color="error"
                variant="contained"
                disabled={consentSaving}
                onClick={async () => {
                  setConsentSaving(true);
                  setConsentMessage('');
                  try {
                    await autoApplyApi.recordConsent('automatic_application', false);
                    await autoApplyApi.recordConsent('data_processing', false);
                    setDataProcessingConsented(false);
                    setConsentMessage('All Auto Apply consents were withdrawn and feature-owned profile data was removed.');
                  } catch (error) {
                    setConsentMessage(error instanceof Error ? error.message : 'Unable to withdraw Auto Apply consent.');
                  } finally {
                    setConsentSaving(false);
                  }
                }}
              >
                {consentSaving ? <CircularProgress size={18} color="inherit" /> : 'Withdraw all consent and remove Auto Apply data'}
              </Button>
            </CardContent>
          </Card>
        </Box>
      </AutoApplyLayout>
    );
  }

  const statistics = [
    ['Discovered Jobs', backendStats.discovered_jobs],
    ['Matched Jobs', backendStats.matched_jobs],
    ['Applications Submitted', backendStats.applications_submitted],
    ['Pending Actions', backendStats.pending_actions],
    ['Manual Apply Required', backendStats.manual_apply_required],
    ['Failed Applications', backendStats.failed_applications],
  ] as const;
  const connectedPlatformCount = Object.values(backendConnections)
    .filter((connection) => connection.status === 'CONNECTED').length;
  const latestDiscoveryTimestamp = [
    backgroundDiscovery.lastSuccessAt,
    ...backendPlatforms.map((platform) => platform.discoveryHealth?.last_success_at || null),
  ]
    .filter((value): value is string => Boolean(value))
    .map((value) => Date.parse(value))
    .filter((value) => Number.isFinite(value))
    .reduce<number | null>((latest, value) => latest === null || value > latest ? value : latest, null);
  const lastSyncLabel = latestDiscoveryTimestamp === null
    ? 'Not synced yet'
    : new Date(latestDiscoveryTimestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  const nextRunLabel = backgroundDiscovery.enabled
    && !backgroundDiscovery.paused
    && dataProcessingConsented
    && backgroundDiscoveryAvailable
    && backgroundDiscovery.nextRunAt
    ? new Date(backgroundDiscovery.nextRunAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
    : 'Not scheduled';
  const autoApplyPreferenceLabel = candidateAutoApplyPaused
    && candidateAutoApplyEnabled
    ? 'Auto preference paused'
    : candidateAutoApplyEnabled
      ? 'Auto preference on'
      : 'Manual review mode';
  const emptyMessage = tabs[tab] === 'Overview'
    ? 'No recent AI Auto Apply activity is available yet.'
    : `No ${tabs[tab].toLowerCase()} are available yet.`;
  const backgroundDiscoveryStatusLabel = !backgroundDiscovery.enabled
    ? 'Disabled'
    : backgroundDiscovery.paused
      ? 'Paused'
      : !dataProcessingConsented
        ? 'Stopped — data-processing consent withdrawn'
        : !backgroundDiscoveryAvailable
          ? 'Unavailable — preference saved; no discovery is scheduled'
          : backgroundDiscovery.status === 'PROCESSING'
            ? 'Processing'
            : backgroundDiscovery.status === 'RETRY_SCHEDULED'
              ? 'Retry scheduled'
              : backgroundDiscovery.status === 'FAILED'
                ? 'Needs attention'
                : backgroundDiscovery.status === 'SCHEDULED'
                  ? 'Scheduled'
                  : 'Waiting for first scheduled run';
  const latestDiscoveryStatus = !backgroundDiscovery.enabled
    ? 'Discovery off'
    : backgroundDiscovery.paused
      ? 'Discovery paused'
      : !dataProcessingConsented
        ? 'Consent needed'
        : !backgroundDiscoveryAvailable
          ? 'Service unavailable'
          : backgroundDiscoveryStatusLabel;

  return (
    <AutoApplyLayout onSignOut={onSignOut}>
      <Box sx={{ maxWidth: 1480, mx: 'auto', px: { xs: 2, md: 3 }, pb: 4 }}>
        <Card sx={{
          mb: 3,
          borderRadius: 4,
          overflow: 'hidden',
          border: isDark ? '1px solid rgba(147,197,253,0.18)' : '1px solid rgba(37,99,235,0.14)',
          background: isDark
            ? 'linear-gradient(135deg, #172554 0%, #0F172A 58%, #164E63 100%)'
            : 'linear-gradient(135deg, #EFF6FF 0%, #FFFFFF 55%, #ECFEFF 100%)',
        }}>
          <CardContent sx={{ p: { xs: 2.5, md: 4 } }}>
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={3} alignItems={{ xs: 'stretch', md: 'center' }} justifyContent="space-between">
              <Box>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                  <Avatar sx={{ bgcolor: 'primary.main', width: 44, height: 44 }}><AutoAwesome /></Avatar>
                  <Chip label="Premium" color="primary" size="small" />
                </Stack>
                <Typography variant="h4" sx={{ fontWeight: 900 }}>Your job search, in motion.</Typography>
                <Typography color="text.secondary" sx={{ mt: 0.75, maxWidth: 540 }}>
                  Discover relevant roles, understand your matches, and keep every application organized.
                </Typography>
              </Box>
              <Box sx={{ minWidth: { md: 300 } }}>
                <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 1.5 }}>
                  <Chip
                    label={onboardingStatus === 'COMPLETED' ? 'Profile ready' : 'Complete your profile'}
                    color={onboardingStatus === 'COMPLETED' ? 'success' : 'default'}
                    variant="outlined"
                  />
                  <Chip
                    label={latestDiscoveryStatus}
                    color={backgroundDiscovery.enabled && !backgroundDiscovery.paused && dataProcessingConsented && backgroundDiscoveryAvailable
                      ? 'success'
                      : backgroundDiscovery.enabled
                        ? 'warning'
                        : 'default'}
                    variant="outlined"
                  />
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <Button variant="contained" startIcon={<Bolt />} onClick={() => setOnboardingOpen(true)}>
                    {onboardingStatus === 'COMPLETED' ? 'Review Setup' : 'Setup Auto Apply'}
                  </Button>
                  <Button
                    variant="outlined"
                    startIcon={<WorkOutline />}
                    onClick={() => setTab(tabs.indexOf('Matched Jobs'))}
                  >
                    Explore jobs
                  </Button>
                </Stack>
              </Box>
            </Stack>
            <Divider sx={{ my: 2.5 }} />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1.5, sm: 4 }} useFlexGap flexWrap="wrap">
              <Typography variant="body2"><strong>{connectedPlatformCount}</strong> connected platforms</Typography>
              <Typography variant="body2"><strong>Last discovery:</strong> {lastSyncLabel}</Typography>
              <Typography variant="body2"><strong>Next discovery:</strong> {nextRunLabel}</Typography>
              <Typography variant="body2" color="text.secondary">{autoApplyPreferenceLabel} · preferences never submit an application by themselves</Typography>
            </Stack>
          </CardContent>
        </Card>

        {tab === 0 && (
          <Grid container spacing={2} sx={{ mb: 3 }}>
            {statistics.map(([label, value]) => (
              <Grid item xs={12} sm={6} md={4} lg={2} key={label}>
                <Card sx={{ height: '100%', borderRadius: 3, transition: 'transform .18s ease, box-shadow .18s ease', '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 12px 28px rgba(26,31,56,.08)' } }}>
                  <CardContent sx={{ p: 2.25, '&:last-child': { pb: 2.25 } }}>
                    <Typography variant="body2" color="text.secondary">{label}</Typography>
                    <Typography variant="h4" sx={{ mt: 1.25, fontWeight: 850, color: 'text.primary' }}>{value}</Typography>
                    <Typography variant="caption" color="text.secondary">Account activity</Typography>
                  </CardContent>
                </Card>
              </Grid>
            ))}
          </Grid>
        )}

        <Box sx={{ borderRadius: 3, border: '1px solid', borderColor: 'divider', bgcolor: 'background.paper', overflow: 'hidden' }}>
          <Tabs
            value={tab}
            onChange={(_, nextTab) => setTab(nextTab)}
            variant="scrollable"
            scrollButtons="auto"
            allowScrollButtonsMobile
            sx={{ borderBottom: '1px solid', borderColor: 'divider' }}
          >
            {tabs.map((label) => <Tab key={label} label={label} />)}
          </Tabs>

          <Box sx={{ p: { xs: 2, md: 3 }, minHeight: 260 }}>
            {tab === tabs.indexOf('Applied Jobs') ? (
              <ApplicationTrackingPanel
                key="all-applications"
                variant="applications"
                active={tab === tabs.indexOf('Applied Jobs')}
                reloadToken={reloadToken}
              />
            ) : tab === tabs.indexOf('Pending Actions') ? (
              <Stack spacing={3}>
                <ManualApplyPanel
                  active={tab === tabs.indexOf('Pending Actions')}
                  reloadToken={reloadToken}
                  platforms={backendPlatforms}
                />
                <ApplicationTrackingPanel
                  variant="pending"
                  active={tab === tabs.indexOf('Pending Actions')}
                  reloadToken={reloadToken}
                />
              </Stack>
            ) : tab === tabs.indexOf('Failed Applications') ? (
              <ApplicationTrackingPanel
                key="failed-applications"
                variant="applications"
                active={tab === tabs.indexOf('Failed Applications')}
                reloadToken={reloadToken}
                initialStatus="FAILED"
              />
            ) : tab === tabs.indexOf('Matched Jobs') ? (
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'center' }} justifyContent="space-between">
                    <Box>
                      <Typography variant="h6" sx={{ fontWeight: 800 }}>Matched Jobs</Typography>
                      <Typography variant="body2" color="text.secondary">
                        Deterministic recommendations from approved providers and clearly labeled synthetic fixtures. Discovery does not authorize or submit applications.
                      </Typography>
                    </Box>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                      {externalDiscoveryEnabled && (
                        <Button
                          variant="contained"
                          startIcon={jobsLoading ? <CircularProgress size={16} color="inherit" /> : <Refresh />}
                          disabled={jobsLoading}
                          onClick={() => void refreshExternalJobs()}
                        >
                          {Object.keys(externalPageTokens).length ? 'Discover more external jobs' : 'Discover external jobs'}
                        </Button>
                      )}
                      {fixtureDiscoveryEnabled && (
                        <Button
                          variant="outlined"
                          startIcon={jobsLoading ? <CircularProgress size={16} color="inherit" /> : <Refresh />}
                          disabled={jobsLoading}
                          onClick={() => void refreshMatchedJobs()}
                        >
                          Discover demo matches
                        </Button>
                      )}
                    </Stack>
                  </Stack>
                </Grid>
                {!fixtureDiscoveryEnabled && !externalDiscoveryEnabled && (
                  <Grid item xs={12}>
                    <Typography role="status" variant="body2" color="text.secondary">
                      External discovery is disabled until a provider is approved, configured, and enabled by backend controls.
                    </Typography>
                  </Grid>
                )}
                <Grid item xs={12}>
                  <Card variant="outlined" sx={{ borderRadius: 3 }}>
                    <CardContent>
                      <Grid container spacing={1.5}>
                        <Grid item xs={12} sm={6} md={4}>
                          <TextField
                            fullWidth
                            size="small"
                            label="Search title or company"
                            value={matchedJobFilters.search}
                            onChange={(event) => updateMatchedJobFilters({ search: event.target.value })}
                          />
                        </Grid>
                        <Grid item xs={12} sm={6} md={4}>
                          <TextField
                            select
                            fullWidth
                            size="small"
                            label="Platform"
                            value={matchedJobFilters.platform}
                            onChange={(event) => updateMatchedJobFilters({ platform: event.target.value })}
                          >
                            <MenuItem value="">All platforms</MenuItem>
                            {availableMatchPlatforms.map((platformId) => (
                              <MenuItem key={platformId} value={platformId}>
                                {backendPlatforms.find((platform) => platform.id === platformId)?.name
                                  || platformId.replace(/_/g, ' ')}
                              </MenuItem>
                            ))}
                          </TextField>
                        </Grid>
                        <Grid item xs={12} sm={6} md={4}>
                          <TextField
                            fullWidth
                            size="small"
                            label="Minimum match score"
                            type="number"
                            value={matchedJobFilters.minimumScore}
                            inputProps={{ min: 0, max: 100 }}
                            onChange={(event) => updateMatchedJobFilters({
                              minimumScore: Math.min(100, Math.max(0, Number(event.target.value) || 0)),
                            })}
                          />
                        </Grid>
                        <Grid item xs={12} sm={6} md={3}>
                          <TextField
                            select
                            fullWidth
                            size="small"
                            label="Eligibility"
                            value={matchedJobFilters.eligibility}
                            onChange={(event) => updateMatchedJobFilters({ eligibility: event.target.value })}
                          >
                            <MenuItem value="">Any eligibility</MenuItem>
                            <MenuItem value="ELIGIBLE">Eligible</MenuItem>
                            <MenuItem value="INELIGIBLE">Ineligible</MenuItem>
                            <MenuItem value="REVIEW_REQUIRED">Manual review</MenuItem>
                            <MenuItem value="INSUFFICIENT_INFORMATION">Insufficient information</MenuItem>
                          </TextField>
                        </Grid>
                        <Grid item xs={12} sm={6} md={3}>
                          <TextField
                            fullWidth
                            size="small"
                            label="Location"
                            value={matchedJobFilters.location}
                            onChange={(event) => updateMatchedJobFilters({ location: event.target.value })}
                          />
                        </Grid>
                        <Grid item xs={12} sm={6} md={3}>
                          <TextField
                            select
                            fullWidth
                            size="small"
                            label="Work mode"
                            value={matchedJobFilters.workMode}
                            onChange={(event) => updateMatchedJobFilters({ workMode: event.target.value })}
                          >
                            <MenuItem value="">Any work mode</MenuItem>
                            <MenuItem value="REMOTE">Remote</MenuItem>
                            <MenuItem value="HYBRID">Hybrid</MenuItem>
                            <MenuItem value="ONSITE">On-site</MenuItem>
                            <MenuItem value="UNKNOWN">Not stated</MenuItem>
                          </TextField>
                        </Grid>
                        <Grid item xs={12} sm={6} md={3}>
                          <TextField
                            select
                            fullWidth
                            size="small"
                            label="Sort by"
                            value={matchedJobFilters.sortBy}
                            onChange={(event) => updateMatchedJobFilters({
                              sortBy: event.target.value as MatchedJobFilters['sortBy'],
                            })}
                          >
                            <MenuItem value="score">Match score</MenuItem>
                            <MenuItem value="newest">Newest jobs</MenuItem>
                            <MenuItem value="company">Company</MenuItem>
                          </TextField>
                        </Grid>
                      </Grid>
                      <Stack
                        direction={{ xs: 'column', sm: 'row' }}
                        spacing={1}
                        alignItems={{ sm: 'center' }}
                        justifyContent="space-between"
                        sx={{ mt: 1.5 }}
                      >
                        <Typography variant="body2" color="text.secondary">
                          {filteredMatchedJobs.length} of {matchedJobs.length} matched jobs
                        </Typography>
                        <Button
                          onClick={clearMatchedJobFilters}
                          disabled={!hasActiveMatchedJobFilters}
                        >
                          Clear filters
                        </Button>
                      </Stack>
                    </CardContent>
                  </Card>
                </Grid>
                {jobsError && <Grid item xs={12}><Typography role="alert" color="error">{jobsError}</Typography></Grid>}
                {jobsMessage && <Grid item xs={12}><Typography role="status" color="text.secondary">{jobsMessage}</Typography></Grid>}
                {jobsLoading && (
                  <Grid item xs={12}>
                    <Stack direction="row" spacing={1.25} alignItems="center" role="status">
                      <CircularProgress size={24} />
                      <Typography variant="body2" color="text.secondary">Loading matched jobs…</Typography>
                    </Stack>
                  </Grid>
                )}
                {!jobsLoading && !jobsError && matchedJobs.length > 0 && filteredMatchedJobs.length === 0 && (
                  <Grid item xs={12}>
                    <Typography variant="body2" color="text.secondary">
                      No jobs match these filters. Clear filters or adjust your search.
                    </Typography>
                  </Grid>
                )}
                {!jobsLoading && !jobsError && paginatedMatchedJobs.map((item) => renderJobCard(item))}
                {!jobsLoading && !jobsError && filteredMatchedJobs.length > 0 && matchedJobsPageCount > 1 && (
                  <Grid item xs={12} display="flex" justifyContent="center">
                    <Pagination
                      aria-label="Matched jobs pagination"
                      color="primary"
                      count={matchedJobsPageCount}
                      page={Math.min(matchedJobsPage, matchedJobsPageCount)}
                      onChange={(_, page) => setMatchedJobsPage(page)}
                    />
                  </Grid>
                )}
                {!jobsLoading && !jobsError && matchedJobs.length === 0 && (fixtureDiscoveryEnabled || externalDiscoveryEnabled) && (
                  <Grid item xs={12}>
                    <Typography variant="body2" color="text.secondary">
                      No matches have been generated yet. Start an enabled discovery pipeline to find jobs.
                    </Typography>
                  </Grid>
                )}
              </Grid>
            ) : tab === tabs.indexOf('Saved Jobs') ? (
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <Typography variant="h6" sx={{ fontWeight: 800 }}>Saved Jobs</Typography>
                  <Typography variant="body2" color="text.secondary">
                    Your saved Auto Apply listings are private to your account. Synthetic examples are clearly labeled and have no provider links.
                  </Typography>
                </Grid>
                {jobsError && <Grid item xs={12}><Typography role="alert" color="error">{jobsError}</Typography></Grid>}
                {jobsLoading && <Grid item xs={12}><CircularProgress size={24} /></Grid>}
                {!jobsLoading && savedJobs.length > 0 && savedJobs.map((item) => renderJobCard(item, true))}
                {!jobsLoading && savedJobs.length === 0 && (
                  <Grid item xs={12}>
                    <Typography variant="body2" color="text.secondary">No saved jobs yet.</Typography>
                  </Grid>
                )}
              </Grid>
            ) : tab === tabs.indexOf('Notifications') ? (
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1} alignItems={{ sm: 'center' }}>
                    <Box>
                      <Typography variant="h6" sx={{ fontWeight: 800 }}>Notifications</Typography>
                      <Typography variant="body2" color="text.secondary">
                        Independent in-app Auto Apply notifications. No email or SMS delivery is enabled.
                      </Typography>
                    </Box>
                    <Button
                      variant="outlined"
                      disabled={backgroundNotifications.every((notification) => Boolean(notification.read_at))}
                      onClick={() => void markAllNotificationsRead()}
                    >
                      Mark all read
                    </Button>
                  </Stack>
                </Grid>
                {backgroundNotificationsError && (
                  <Grid item xs={12}><Typography role="alert" color="error">{backgroundNotificationsError}</Typography></Grid>
                )}
                {backgroundNotifications.map((notification) => (
                  <Grid item xs={12} key={notification.id}>
                    <Card variant="outlined" sx={{ borderRadius: 2, opacity: notification.read_at ? 0.72 : 1 }}>
                      <CardContent>
                        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" spacing={1}>
                          <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>{notification.title}</Typography>
                            <Typography variant="body2" color="text.secondary">{notification.body}</Typography>
                            <Typography variant="caption" color="text.secondary" display="block">
                              {new Date(notification.created_at).toLocaleString()}
                            </Typography>
                            <Chip
                              size="small"
                              sx={{ mt: 1 }}
                              label={notification.read_at ? 'Read' : 'Unread'}
                              color={notification.read_at ? 'default' : 'primary'}
                            />
                          </Box>
                          {!notification.read_at && (
                            <Button
                              size="small"
                              onClick={() => void markNotificationRead(notification.id)}
                            >
                              Mark read
                            </Button>
                          )}
                        </Stack>
                      </CardContent>
                    </Card>
                  </Grid>
                ))}
                {backgroundNotifications.length === 0 && (
                  <Grid item xs={12}>
                    <Typography variant="body2" color="text.secondary">No Auto Apply notifications yet.</Typography>
                  </Grid>
                )}
              </Grid>
            ) : tab === tabs.indexOf('Connected Platforms') ? (
              <Grid container spacing={2}>
                <Grid item xs={12}>
                  <Typography variant="body2" color="text.secondary">
                    Platform accounts are not connected and automated submissions remain disabled. Manual redirection is available only for evidence-verified domains.
                  </Typography>
                </Grid>
                {connectionError && (
                  <Grid item xs={12}>
                    <Typography role="alert" variant="body2" color="error">
                      Connection health could not be loaded: {connectionError}
                    </Typography>
                  </Grid>
                )}
                {backendPlatforms.map((platform) => (
                  <Grid item xs={12} sm={6} md={4} key={platform.id}>
                    <Card variant="outlined" sx={{ height: '100%', borderRadius: 3 }}>
                      <CardContent>
                        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 2 }}>
                          <Avatar>{backendConnections[platform.id]?.status === 'CONNECTED' ? <Link /> : <LinkOff />}</Avatar>
                          <Box>
                            <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>{platform.name}</Typography>
                            <Chip label={platform.status} size="small" color="warning" variant="outlined" />
                          </Box>
                        </Stack>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                          Connection: {backendConnections[platform.id]?.status || 'NOT_CONNECTED'}
                          {' · '}Health: {backendConnections[platform.id]?.healthStatus || platform.healthStatus}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                          Capabilities: {Object.entries(platform.capabilityStatuses)
                            .filter(([, classification]) => classification === 'VERIFIED_SUPPORTED' || classification === 'MANUAL_REDIRECT_ONLY')
                            .map(([capability]) => capability.replace(/_/g, ' '))
                            .join(', ') || 'None verified yet'}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                          Job discovery: {platform.capabilityStatuses.job_discovery || 'UNVERIFIED'}
                        </Typography>
                        {platform.discoveryHealth?.last_success_at && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            Last successful discovery: {new Date(platform.discoveryHealth.last_success_at).toLocaleString()}
                          </Typography>
                        )}
                        {platform.discoveryHealth?.last_failure_at && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            Last failed discovery: {new Date(platform.discoveryHealth.last_failure_at).toLocaleString()}
                            {platform.discoveryHealth.last_error_code
                              ? ` · ${platform.discoveryHealth.last_error_code}`
                              : ''}
                          </Typography>
                        )}
                        {backendConnections[platform.id]?.lastVerifiedAt && (
                          <Typography variant="caption" color="text.secondary" display="block">
                            Last checked: {new Date(backendConnections[platform.id].lastVerifiedAt as string).toLocaleString()}
                          </Typography>
                        )}
                        {backendConnections[platform.id]?.lastErrorCode && (
                          <Typography variant="caption" color="error" display="block">
                            Connection action required: {backendConnections[platform.id].lastErrorCode}
                          </Typography>
                        )}
                        <FormControlLabel
                          control={
                            <Checkbox
                              checked={settings.preferredPlatforms.includes(platform.id)}
                              onChange={(event) => setSettings((current) => ({
                                ...current,
                                preferredPlatforms: event.target.checked
                                  ? [...new Set([...current.preferredPlatforms, platform.id])]
                                  : current.preferredPlatforms.filter((id) => id !== platform.id),
                              }))}
                            />
                          }
                          label={platform.discoverySupported ? 'Prefer for job discovery' : 'Use as a preferred platform'}
                        />
                        <Typography variant="caption" color="text.secondary" display="block">
                          Preference only; this does not approve provider access, connect an account, or start automation.
                        </Typography>
                      </CardContent>
                    </Card>
                  </Grid>
                ))}
                <Grid item xs={12}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Button
                      variant="contained"
                      disabled={settingsLoading || settingsSaving}
                      onClick={() => void saveSettings()}
                    >
                      Save platform preferences
                    </Button>
                    {settingsMessage && (
                      <Typography variant="caption" color="text.secondary">{settingsMessage}</Typography>
                    )}
                  </Stack>
                </Grid>
              </Grid>
            ) : tab === tabs.indexOf('Settings') ? (
              <Grid container spacing={3}>
                <Grid item xs={12} md={6}>
                  <Card variant="outlined" sx={{ borderRadius: 3 }}>
                    <CardContent>
                      <Typography variant="h6" sx={{ fontWeight: 800, mb: 2 }}>Automation Preferences</Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                        An automation preference never submits an application by itself. Candidate consent, review requirements, and backend eligibility checks still apply.
                      </Typography>
                      <Typography variant="body2" sx={{ mt: 2 }}>Minimum matching score: {settings.minimumMatchScore}%</Typography>
                      <Slider value={settings.minimumMatchScore} min={50} max={100} onChange={(_, value) => setSettings((current) => ({ ...current, minimumMatchScore: value as number }))} />
                      <TextField
                        label="Daily application limit"
                        type="number"
                        value={settings.dailyApplicationLimit}
                        onChange={(event) => setSettings((current) => ({ ...current, dailyApplicationLimit: Number(event.target.value) }))}
                        fullWidth
                        sx={{ mt: 2 }}
                        inputProps={{ min: 1, max: 100 }}
                      />
                      <FormControlLabel
                        control={
                          <Switch
                            checked={candidateAutoApplyEnabled}
                            onChange={(event) => setCandidateAutoApplyEnabled(event.target.checked)}
                          />
                        }
                        label="Enable automatic application preference"
                        sx={{ mt: 1 }}
                      />
                      <FormControlLabel
                        control={
                          <Switch
                            checked={candidateAutoApplyPaused}
                            onChange={(event) => setCandidateAutoApplyPaused(event.target.checked)}
                          />
                        }
                        label="Pause automatic applications"
                      />
                      <FormControlLabel
                        control={
                          <Switch
                            checked={applicationReviewRequired}
                            onChange={(event) => setApplicationReviewRequired(event.target.checked)}
                          />
                        }
                        label="Require application review before submission"
                      />
                      <TextField
                        fullWidth
                        multiline
                        minRows={2}
                        label="Excluded companies (one per line)"
                        value={excludedCompaniesText}
                        onChange={(event) => setExcludedCompaniesText(event.target.value)}
                        sx={{ mt: 1 }}
                      />
                      <TextField
                        fullWidth
                        multiline
                        minRows={2}
                        label="Excluded job titles (one per line)"
                        value={excludedJobTitlesText}
                        onChange={(event) => setExcludedJobTitlesText(event.target.value)}
                        sx={{ mt: 1 }}
                      />
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 2 }}>
                        <Button
                          variant="contained"
                          disabled={settingsLoading || settingsSaving}
                          onClick={() => void saveSettings()}
                        >
                          Save Settings
                        </Button>
                        {settingsLoading && <CircularProgress size={18} />}
                      </Stack>
                      {settingsMessage && (
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                          {settingsMessage}
                        </Typography>
                      )}
                      <Divider sx={{ my: 2.5 }} />
                      <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                        <Typography variant="h6" sx={{ fontWeight: 800 }}>Background Discovery</Typography>
                        <Chip
                          size="small"
                          label={backgroundDiscoveryStatusLabel}
                          color={backgroundDiscoveryAvailable && backgroundDiscovery.enabled && !backgroundDiscovery.paused
                            ? 'success'
                            : backgroundDiscovery.enabled && !backgroundDiscovery.paused
                              ? 'warning'
                              : 'default'}
                          variant="outlined"
                        />
                      </Stack>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                        {backgroundDiscoveryAvailable
                          ? 'The scheduler and at least one approved provider are configured.'
                          : 'Coming soon / unavailable. Your preference will not start discovery until backend flags, scheduler, and approved provider configuration are active.'}
                        {' '}This preference never authorizes or submits job applications.
                      </Typography>
                      <FormControlLabel
                        control={(
                          <Switch
                            checked={backgroundDiscovery.enabled}
                            onChange={(event) => setBackgroundDiscovery((current) => ({
                              ...current,
                              enabled: event.target.checked,
                              paused: event.target.checked ? current.paused : false,
                            }))}
                          />
                        )}
                        label="Enable background discovery preference"
                      />
                      <FormControlLabel
                        control={(
                          <Switch
                            checked={backgroundDiscovery.paused}
                            disabled={!backgroundDiscovery.enabled}
                            onChange={(event) => setBackgroundDiscovery((current) => ({
                              ...current,
                              paused: event.target.checked,
                            }))}
                          />
                        )}
                        label="Pause discovery"
                      />
                      <TextField
                        select
                        fullWidth
                        label="Discovery frequency"
                        value={backgroundDiscovery.intervalMinutes}
                        onChange={(event) => setBackgroundDiscovery((current) => ({
                          ...current,
                          intervalMinutes: Number(event.target.value),
                        }))}
                        sx={{ mt: 1, mb: 1 }}
                      >
                        {[
                          [60, 'Every hour'],
                          [120, 'Every 2 hours'],
                          [240, 'Every 4 hours'],
                          [480, 'Every 8 hours'],
                          [1440, 'Every 24 hours'],
                        ].map(([minutes, label]) => (
                          <MenuItem key={minutes} value={minutes}>{label}</MenuItem>
                        ))}
                      </TextField>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, mt: 1 }}>
                        Preferred discovery providers
                      </Typography>
                      <Stack spacing={0.25} sx={{ mb: 1 }}>
                        {backgroundProviderOptions.map(([providerId, providerName]) => {
                          const provider = backendPlatforms.find((platform) => platform.id === providerId);
                          const approved = provider?.enabled === true
                            && provider.discoverySupported
                            && provider.capabilityStatuses.job_discovery === 'VERIFIED_SUPPORTED';
                          return (
                            <FormControlLabel
                              key={providerId}
                              control={(
                                <Checkbox
                                  checked={backgroundDiscovery.providerIds.includes(providerId)}
                                  onChange={(event) => setBackgroundDiscovery((current) => ({
                                    ...current,
                                    providerIds: event.target.checked
                                      ? [...new Set([...current.providerIds, providerId])]
                                      : current.providerIds.filter((id) => id !== providerId),
                                  }))}
                                />
                              )}
                              label={`${providerName} · ${approved ? 'registry approved' : 'approval/configuration required'}`}
                            />
                          );
                        })}
                      </Stack>
                      {!dataProcessingConsented && (
                        <Typography role="status" variant="caption" color="warning.main" display="block" sx={{ mb: 1 }}>
                          Data-processing consent is withdrawn. Background discovery is stopped until you complete onboarding and consent again.
                        </Typography>
                      )}
                      <Button
                        variant="contained"
                        disabled={backgroundDiscoverySaving || settingsLoading || !dataProcessingConsented}
                        onClick={() => void saveBackgroundDiscoveryPreferences()}
                      >
                        {backgroundDiscoverySaving ? 'Saving…' : 'Save background discovery settings'}
                      </Button>
                      {backgroundDiscoverySaving && <CircularProgress size={18} sx={{ ml: 1 }} />}
                      {backgroundDiscoveryMessage && (
                        <Typography role="status" variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                          {backgroundDiscoveryMessage}
                        </Typography>
                      )}
                      <Divider sx={{ my: 2 }} />
                      <Grid container spacing={1.5}>
                        {[
                          ['Jobs discovered', backgroundDiscovery.jobsDiscovered],
                          ['Matches found', backgroundDiscovery.matchesFound],
                          ['Failed discoveries', backgroundDiscovery.failedCount],
                        ].map(([label, value]) => (
                          <Grid item xs={12} sm={4} key={label}>
                            <Typography variant="caption" color="text.secondary">{label}</Typography>
                            <Typography variant="h6" sx={{ fontWeight: 800 }}>{value}</Typography>
                          </Grid>
                        ))}
                      </Grid>
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
                        Last successful discovery: {backgroundDiscovery.lastSuccessAt
                          ? new Date(backgroundDiscovery.lastSuccessAt).toLocaleString()
                          : 'Not run'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Next scheduled discovery: {backgroundDiscovery.nextRunAt
                          ? new Date(backgroundDiscovery.nextRunAt).toLocaleString()
                          : 'Not scheduled'}
                      </Typography>
                    </CardContent>
                  </Card>
                </Grid>
                <Grid item xs={12} md={6}>
                  <Card variant="outlined" sx={{ borderRadius: 3 }}>
                    <CardContent>
                      <Typography variant="h6" sx={{ fontWeight: 800, mb: 2 }}>Notifications</Typography>
                      <FormControlLabel control={<Switch checked={settings.inAppNotifications} onChange={(event) => setSettings((current) => ({ ...current, inAppNotifications: event.target.checked }))} />} label="In-app notifications" />
                      <FormControlLabel control={<Switch checked={settings.emailNotifications} onChange={(event) => setSettings((current) => ({ ...current, emailNotifications: event.target.checked }))} />} label="Email notifications" />
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
                        Save Settings persists these choices. They never start automation.
                      </Typography>
                      <Divider sx={{ my: 2 }} />
                      <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>Background discovery notices</Typography>
                      {backgroundNotificationsError && (
                        <Typography role="status" variant="caption" color="text.secondary" display="block">
                          {backgroundNotificationsError}
                        </Typography>
                      )}
                      {backgroundNotifications.length === 0 && !backgroundNotificationsError && (
                        <Typography variant="body2" color="text.secondary">
                          No background discovery notifications yet. Notifications remain in-app only.
                        </Typography>
                      )}
                      <Stack spacing={1}>
                        {backgroundNotifications.map((notification) => (
                          <Box key={notification.id} sx={{ p: 1.25, borderRadius: 2, bgcolor: 'action.hover' }}>
                            <Typography variant="body2" sx={{ fontWeight: 700 }}>{notification.title}</Typography>
                            <Typography variant="caption" color="text.secondary" display="block">
                              {notification.body}
                            </Typography>
                            <Typography variant="caption" color="text.disabled">
                              {new Date(notification.created_at).toLocaleString()}
                            </Typography>
                          </Box>
                        ))}
                      </Stack>
                      <Divider sx={{ my: 2 }} />
                      <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>Consent controls</Typography>
                      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                        <Button
                          variant="outlined"
                          color="warning"
                          onClick={() => setConsentToRevoke('automatic_application')}
                        >
                          Revoke automation consent
                        </Button>
                        <Button
                          variant="outlined"
                          color="error"
                          onClick={() => setConsentToRevoke('data_processing')}
                        >
                          Withdraw data consent
                        </Button>
                      </Stack>
                      {consentMessage && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>{consentMessage}</Typography>}
                    </CardContent>
                  </Card>
                </Grid>
              </Grid>
            ) : tab === tabs.indexOf('Activity History') ? (
              <Stack spacing={2}>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between" alignItems={{ sm: 'center' }}>
                  <Box>
                    <Typography variant="h6" sx={{ fontWeight: 800 }}>Background Activity Logs</Typography>
                    <Typography variant="body2" color="text.secondary">
                      Sanitized scheduler, provider, retry, and automation events. No resume content or provider responses are shown.
                    </Typography>
                  </Box>
                  <TextField
                    select
                    size="small"
                    label="Filter activity"
                    value={activityFilter}
                    onChange={(event) => {
                      setActivityFilter(event.target.value);
                      setActivityPage(1);
                    }}
                    sx={{ minWidth: { xs: '100%', sm: 220 } }}
                  >
                    <MenuItem value="all">All events</MenuItem>
                    <MenuItem value="discovery">Discovery</MenuItem>
                    <MenuItem value="providers">Provider requests</MenuItem>
                    <MenuItem value="automation">Automation controls</MenuItem>
                  </TextField>
                </Stack>
                {activityError && (
                  <Typography role="alert" variant="body2" color="error">{activityError}</Typography>
                )}
                {activityLoading ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
                    <CircularProgress />
                  </Box>
                ) : activityLogs.length ? (
                  <Stack spacing={1}>
                    {activityLogs.map((entry) => (
                      <Card key={entry.id} variant="outlined" sx={{ borderRadius: 2 }}>
                        <CardContent sx={{ '&:last-child': { pb: 2 } }}>
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} justifyContent="space-between">
                            <Box>
                              <Chip
                                size="small"
                                variant="outlined"
                                label={activityActionLabels[entry.action] || entry.action.replace(/_/g, ' ')}
                              />
                              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                                {summarizeActivity(entry)}
                              </Typography>
                            </Box>
                            <Typography variant="caption" color="text.secondary">
                              {new Date(entry.created_at).toLocaleString()}
                            </Typography>
                          </Stack>
                        </CardContent>
                      </Card>
                    ))}
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
                    No background activity is available for this filter.
                  </Typography>
                )}
                {activityTotal > activityPageSize && (
                  <Pagination
                    count={Math.ceil(activityTotal / activityPageSize)}
                    page={activityPage}
                    onChange={(_, page) => setActivityPage(page)}
                    color="primary"
                    sx={{ alignSelf: 'center' }}
                  />
                )}
              </Stack>
            ) : (
              <Box sx={{ display: 'flex', minHeight: 220, alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                <Box>
                  <WorkOutline sx={{ fontSize: 42, color: 'text.disabled', mb: 1 }} />
                  <Typography variant="h6" sx={{ fontWeight: 800 }}>{tabs[tab]}</Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{emptyMessage}</Typography>
                  {tab === 0 && <Button sx={{ mt: 2 }} variant="contained" onClick={() => setOnboardingOpen(true)}>Set up Auto Apply</Button>}
                </Box>
              </Box>
            )}
          </Box>
        </Box>
      </Box>

      <Dialog
        open={explanationMatch !== null}
        onClose={() => setExplanationMatch(null)}
        fullWidth
        maxWidth="md"
        fullScreen={isSmallScreen}
      >
        <DialogTitle sx={{ fontWeight: 900 }}>
          Match explanation
          <Typography variant="subtitle2" color="text.secondary" sx={{ mt: 0.5 }}>
            {typeof asRecord(explanationMatch?.external_job).title === 'string'
              ? String(asRecord(explanationMatch?.external_job).title)
              : 'Job listing'}
            {typeof asRecord(explanationMatch?.external_job).company_name === 'string'
              ? ` · ${String(asRecord(explanationMatch?.external_job).company_name)}`
              : ''}
          </Typography>
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
              <Chip
                color="primary"
                label={`Deterministic match: ${typeof explanationMatch?.match_score === 'number' ? `${explanationMatch.match_score}%` : 'Unavailable'}`}
              />
              <Chip
                variant="outlined"
                label={`Eligibility: ${(explanationMatch?.eligibility_status || 'REVIEW_REQUIRED').replace(/_/g, ' ')}`}
              />
              <Chip variant="outlined" label={`Algorithm: ${explanationAlgorithmVersion}`} />
            </Stack>
            <Typography variant="body2" color="text.secondary">
              This is a deterministic, rules-based score; it is not semantic AI matching. Scores support discovery only and do not submit applications.
            </Typography>

            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 1 }}>Individual scoring factors</Typography>
              <Grid container spacing={1.5}>
                {explanationFactorDefinitions.map(([key, label]) => {
                  const factor = asRecord(explanationFactors[key]);
                  const points = Number(factor.points);
                  const weight = Number(factor.weight);
                  const evidence = asStringList(factor.evidence);
                  return (
                    <Grid item xs={12} sm={6} md={4} key={key}>
                      <Card variant="outlined" sx={{ height: '100%', borderRadius: 2 }}>
                        <CardContent sx={{ '&:last-child': { pb: 2 } }}>
                          <Stack direction="row" justifyContent="space-between" spacing={1} alignItems="center">
                            <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>{label}</Typography>
                            <Chip
                              size="small"
                              variant="outlined"
                              label={factor.status === 'UNKNOWN'
                                ? 'Unknown'
                                : `${Number.isFinite(points) ? points : 0}/${Number.isFinite(weight) ? weight : 0}`}
                            />
                          </Stack>
                          {evidence.length > 0 ? (
                            <Box component="ul" sx={{ pl: 2.5, mb: 0 }}>
                              {evidence.map((entry) => (
                                <Typography component="li" variant="body2" color="text.secondary" key={entry}>
                                  {entry}
                                </Typography>
                              ))}
                            </Box>
                          ) : (
                            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75 }}>
                              No factor evidence was recorded.
                            </Typography>
                          )}
                        </CardContent>
                      </Card>
                    </Grid>
                  );
                })}
              </Grid>
            </Box>

            <Grid container spacing={2}>
              {skillExplanationSections.map(({ title, values, emptyText }) => (
                <Grid item xs={12} sm={6} key={title}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 800, mb: 0.75 }}>{title}</Typography>
                  {values.length > 0 ? (
                    <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
                      {values.map((skill) => <Chip key={skill} label={skill} size="small" variant="outlined" />)}
                    </Stack>
                  ) : (
                    <Typography variant="body2" color="text.secondary">{emptyText}</Typography>
                  )}
                </Grid>
              ))}
            </Grid>

            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 0.75 }}>
                Reasons for rejection or manual review
              </Typography>
              {[...explanationReasons, ...explanationReviewReasons].length > 0 ? (
                <Box component="ul" sx={{ pl: 2.5, my: 0 }}>
                  {[...explanationReasons, ...explanationReviewReasons].map((reason, index) => (
                    <Typography component="li" variant="body2" key={`${index}-${reason}`}>{reason}</Typography>
                  ))}
                </Box>
              ) : (
                <Typography variant="body2" color="text.secondary">No rejection or review reason was recorded.</Typography>
              )}
            </Box>

            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 800, mb: 0.75 }}>
                Missing or unknown information
              </Typography>
              {unknownFactorEvidence.length > 0 ? (
                <Box component="ul" sx={{ pl: 2.5, my: 0 }}>
                  {unknownFactorEvidence.map((entry) => (
                    <Typography component="li" variant="body2" color="text.secondary" key={entry}>{entry}</Typography>
                  ))}
                </Box>
              ) : (
                <Typography variant="body2" color="text.secondary">
                  No unknown scoring information was recorded. Missing details are not inferred.
                </Typography>
              )}
              {explanationMatch && Object.keys(explanationDetails).length === 0 && (
                <Typography variant="body2" color="warning.main" sx={{ mt: 0.75 }}>
                  Skill details are unavailable for this stored match. New fixture discoveries store explicit skill evidence.
                </Typography>
              )}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setExplanationMatch(null)}>Close</Button>
        </DialogActions>
      </Dialog>

      <Dialog open={onboardingOpen} onClose={() => undefined} fullWidth maxWidth="md">
        <DialogTitle sx={{ fontWeight: 900 }}>AI Auto Apply Setup</DialogTitle>
        <DialogContent>
          <OnboardingStepper onCompleted={() => {
            setOnboardingOpen(false);
            setReloadToken((current) => current + 1);
          }} onClose={() => setOnboardingOpen(false)} />
        </DialogContent>
      </Dialog>
      <Dialog open={consentToRevoke !== null} onClose={() => !consentSaving && setConsentToRevoke(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 900 }}>
          {consentToRevoke === 'data_processing' ? 'Withdraw Auto Apply data consent?' : 'Revoke automated application consent?'}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {consentToRevoke === 'data_processing'
              ? 'This disables automation and removes Auto Apply profile data, drafts, preferences, screening answers, saved jobs, application history, queued work, connection metadata, notifications, and activity history. Private Auto Apply resume files are also removed. A minimal consent audit record is retained. Your existing Jobpoyt profile and resume are not changed.'
              : 'This records your withdrawal and disables automation. Your independent profile remains available until you withdraw data-processing consent.'}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button disabled={consentSaving} onClick={() => setConsentToRevoke(null)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            disabled={consentSaving || !consentToRevoke}
            onClick={async () => {
              if (!consentToRevoke) return;
              setConsentSaving(true);
              setConsentMessage('');
              try {
                await autoApplyApi.recordConsent(consentToRevoke, false);
                if (consentToRevoke === 'data_processing') setDataProcessingConsented(false);
                setConsentMessage(consentToRevoke === 'data_processing'
                  ? 'Data consent withdrawn. Auto Apply profile data and private resume copies were removed.'
                  : 'Automated application consent revoked. Automation remains paused.');
                setConsentToRevoke(null);
                setReloadToken((current) => current + 1);
              } catch (error) {
                setConsentMessage(error instanceof Error ? error.message : 'Unable to revoke consent.');
              } finally {
                setConsentSaving(false);
              }
            }}
          >
            {consentSaving ? <CircularProgress size={18} color="inherit" /> : 'Confirm withdrawal'}
          </Button>
        </DialogActions>
      </Dialog>
    </AutoApplyLayout>
  );
};

export default AutoApplyDashboard;
