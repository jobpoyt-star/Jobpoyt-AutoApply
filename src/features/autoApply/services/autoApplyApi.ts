import { supabase } from '@services/supabase';
import type {
  AutoApplyCandidateProfile,
  AutoApplyOnboardingDraft,
  AutoApplyOnboardingState,
  AutoApplyPreferences,
  AutoApplyResume,
} from '../types/onboarding.types';

type AutoApplyOperation =
  | 'get_entitlement'
  | 'get_feature_availability'
  | 'get_settings'
  | 'save_settings'
  | 'save_background_discovery_preferences'
  | 'get_platform_registry'
  | 'get_platform_connections'
  | 'record_manual_redirect'
  | 'record_self_reported_application_status'
  | 'get_dashboard_stats'
  | 'get_matched_jobs'
  | 'discover_fixture_matches'
  | 'discover_external_matches'
  | 'get_application_history'
  | 'get_pending_actions'
  | 'get_saved_jobs'
  | 'set_saved_job'
  | 'get_activity_history'
  | 'get_background_notifications'
  | 'get_onboarding'
  | 'save_onboarding_draft'
  | 'import_existing_profile'
  | 'import_existing_resume'
  | 'complete_onboarding'
  | 'record_consent'
  | 'register_resume'
  | 'get_resume_url'
  | 'delete_resume'
  | 'create_application_decision'
  | 'resolve_pending_action'
  | 'get_screening_state'
  | 'save_screening_answer'
  | 'resolve_missing_profile'
  | 'candidate_application_status'
  | 'get_application_status_history'
  | 'mark_notification_read'
  | 'mark_all_notifications_read'
  | 'cancel_pending_submission';

const invoke = async (operation: AutoApplyOperation, body: Record<string, unknown> = {}) => {
  const { data, error } = await supabase.functions.invoke('auto-apply-api', {
    body: { operation, ...body },
  });
  if (error) throw error;
  if (!data || data.success !== true) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Auto Apply request failed.');
  }
  return data as Record<string, unknown>;
};

export const autoApplyApi = {
  createApplicationDecision: (externalJobId: string, decision: 'SKIP' | 'MANUAL_APPLY' | 'QUEUE_AUTOMATIC') =>
    invoke('create_application_decision', { externalJobId, decision, requestId: crypto.randomUUID() }),
  resolvePendingAction: (actionId: string, resolution: 'RESOLVED' | 'DISMISSED' | 'CANCELLED' | 'SKIPPED', reason?: string) =>
    invoke('resolve_pending_action', { actionId, resolution, reason }),
  getScreeningState: (applicationId: string) =>
    invoke('get_screening_state', { applicationId }),
  saveScreeningAnswer: (
    questionId: string,
    answerText: string,
    sensitiveConfirmed = false,
    reusable = false,
    answerId?: string,
  ) => invoke('save_screening_answer', { questionId, answerText, sensitiveConfirmed, reusable, answerId }),
  resolveMissingProfile: (updates: Record<string, unknown>) =>
    invoke('resolve_missing_profile', { updates }),
  candidateApplicationStatus: (
    applicationId: string,
    reportedStatus: 'APPLIED' | 'IN_PROGRESS' | 'NOT_APPLIED',
  ) => invoke('candidate_application_status', {
    applicationId,
    reportedStatus,
    requestId: crypto.randomUUID(),
  }),
  getApplicationStatusHistory: (applicationId: string) =>
    invoke('get_application_status_history', { applicationId }),
  markNotificationRead: (notificationId: string, read = true) =>
    invoke('mark_notification_read', { notificationId, read }),
  markAllNotificationsRead: () =>
    invoke('mark_all_notifications_read'),
  cancelPendingSubmission: (applicationId: string) =>
    invoke('cancel_pending_submission', { applicationId }),
  getEntitlement: () => invoke('get_entitlement'),
  getFeatureAvailability: () => invoke('get_feature_availability'),
  getSettings: () => invoke('get_settings'),
  saveSettings: (settings: Record<string, unknown>) => invoke('save_settings', { settings }),
  saveBackgroundDiscoveryPreferences: (settings: {
    enabled: boolean;
    paused: boolean;
    intervalMinutes: number;
    providerIds: string[];
  }) => invoke('save_background_discovery_preferences', settings),
  getPlatformRegistry: () => invoke('get_platform_registry'),
  getPlatformConnections: () => invoke('get_platform_connections'),
  recordManualRedirect: (applicationId: string, targetUrl: string) =>
    invoke('record_manual_redirect', { applicationId, targetUrl, requestId: crypto.randomUUID() }),
  recordSelfReportedApplicationStatus: (
    applicationId: string,
    reportedStatus: 'APPLIED' | 'IN_PROGRESS' | 'NOT_APPLIED',
  ) => invoke('record_self_reported_application_status', {
    applicationId,
    reportedStatus,
    requestId: crypto.randomUUID(),
  }),
  getDashboardStats: () => invoke('get_dashboard_stats'),
  getMatchedJobs: (limit = 50, offset = 0) => invoke('get_matched_jobs', { limit, offset }),
  discoverFixtureMatches: () => invoke('discover_fixture_matches'),
  discoverExternalMatches: (pageTokens?: Record<string, string>) =>
    invoke('discover_external_matches', { pageTokens }),
  getApplicationHistory: (limit = 50, offset = 0) => invoke('get_application_history', { limit, offset }),
  getPendingActions: (limit = 50, offset = 0) => invoke('get_pending_actions', { limit, offset }),
  getSavedJobs: (limit = 50, offset = 0) => invoke('get_saved_jobs', { limit, offset }),
  setSavedJob: (externalJobId: string, saved: boolean) =>
    invoke('set_saved_job', { externalJobId, saved }),
  getActivityHistory: (limit = 20, offset = 0, filter = 'all') =>
    invoke('get_activity_history', { limit, offset, filter }),
  getBackgroundNotifications: (limit = 5, offset = 0) =>
    invoke('get_background_notifications', { limit, offset }),
  getOnboarding: async () => (await invoke('get_onboarding')).onboarding as AutoApplyOnboardingState,
  saveOnboardingDraft: (step: number, draft: AutoApplyOnboardingDraft) =>
    invoke('save_onboarding_draft', { step, draft }),
  importExistingProfile: async () =>
    (await invoke('import_existing_profile', { confirmed: true })).profile as Partial<AutoApplyCandidateProfile>,
  importExistingResume: async () => {
    const result = await invoke('import_existing_resume', { confirmed: true });
    const resume = result.resume as AutoApplyResume;
    return { ...resume, cleanup_warning: typeof result.warning === 'string' ? result.warning : undefined };
  },
  completeOnboarding: (
    profile: AutoApplyCandidateProfile,
    preferences: AutoApplyPreferences,
    dataProcessingConsent: boolean,
    automaticApplicationConsent: boolean,
  ) => invoke('complete_onboarding', {
    profile,
    preferences,
    consents: { data_processing: dataProcessingConsent, automatic_application: automaticApplicationConsent },
  }),
  recordConsent: (consentType: 'data_processing' | 'automatic_application' | 'profile_import', consented: boolean) =>
    invoke('record_consent', { consentType, consented }),
  uploadResume: async (file: File, importedFromLegacy = false) => {
    const extension = file.name.split('.').pop()?.toLowerCase();
    const contentTypeByExtension: Record<string, string> = {
      pdf: 'application/pdf',
      docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
    const contentType = extension ? contentTypeByExtension[extension] : undefined;
    if (!contentType || (file.type && file.type !== contentType)) {
      throw new Error('Choose a PDF or DOCX resume.');
    }
    if (file.size < 1 || file.size > 2 * 1024 * 1024) {
      throw new Error('Resume must be 2 MB or smaller.');
    }
    const header = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const isPdf = contentType === 'application/pdf'
      && new TextDecoder().decode(header).startsWith('%PDF-');
    const isDocx = contentType !== 'application/pdf'
      && header[0] === 0x50 && header[1] === 0x4b;
    if (!isPdf && !isDocx) throw new Error('The selected file does not match its PDF or DOCX format.');

    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!authData.user) throw new Error('Sign in before uploading a resume.');
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-120) || `resume.${extension}`;
    const path = `${authData.user.id}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from('auto-apply-resumes')
      .upload(path, file, { contentType, upsert: false });
    if (uploadError) throw uploadError;
    try {
      const result = await invoke('register_resume', {
        objectPath: path,
        fileName: safeName,
        contentType,
        sizeBytes: file.size,
        importedFromLegacy,
      });
      return {
        ...(result.resume as AutoApplyResume),
        cleanup_warning: typeof result.warning === 'string' ? result.warning : undefined,
      };
    } catch (error) {
      const { error: cleanupError } = await supabase.storage.from('auto-apply-resumes').remove([path]);
      if (cleanupError) {
        throw new Error(`${error instanceof Error ? error.message : 'Resume registration failed.'} The uploaded file could not be removed.`);
      }
      throw error;
    }
  },
  getResumeUrl: async (resumeId: string) => {
    const result = await invoke('get_resume_url', { resumeId });
    if (typeof result.signedUrl !== 'string') throw new Error('Resume preview URL was not returned.');
    return result.signedUrl;
  },
  deleteResume: (resumeId: string) => invoke('delete_resume', { resumeId }),
};
