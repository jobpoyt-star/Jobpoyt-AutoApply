type PreviewEnvironment = {
  DEV?: unknown;
  VITE_AUTO_APPLY_PREVIEW?: unknown;
  VITE_SUPABASE_URL?: unknown;
};

const isLoopbackSupabaseUrl = (value: unknown): boolean => {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && (url.protocol === 'http:' || url.protocol === 'https:')
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
};

export const isAutoApplyDevelopmentPreviewEnabled = (
  environment: PreviewEnvironment = import.meta.env as PreviewEnvironment,
): boolean => environment.DEV === true
  && environment.VITE_AUTO_APPLY_PREVIEW === 'true'
  && isLoopbackSupabaseUrl(environment.VITE_SUPABASE_URL);

export const validatePreviewScreeningAnswers = (
  answers: Record<string, string>,
  requiredQuestionIds: string[],
): boolean => requiredQuestionIds.every((questionId) => {
  const answer = answers[questionId];
  return typeof answer === 'string' && answer.trim().length > 0 && answer.length <= 2000;
});

export type PreviewApplicationStatus =
  | 'MANUAL_APPLY_REQUIRED'
  | 'CANDIDATE_REPORTED_APPLIED'
  | 'INTERVIEWING'
  | 'OFFER_RECEIVED'
  | 'REJECTED'
  | 'WITHDRAWN';

const previewStatusTransitions: Record<PreviewApplicationStatus, PreviewApplicationStatus[]> = {
  MANUAL_APPLY_REQUIRED: ['CANDIDATE_REPORTED_APPLIED', 'WITHDRAWN'],
  CANDIDATE_REPORTED_APPLIED: ['INTERVIEWING', 'OFFER_RECEIVED', 'REJECTED', 'WITHDRAWN'],
  INTERVIEWING: ['OFFER_RECEIVED', 'REJECTED', 'WITHDRAWN'],
  OFFER_RECEIVED: ['WITHDRAWN'],
  REJECTED: [],
  WITHDRAWN: [],
};

export const canTransitionPreviewApplication = (
  current: PreviewApplicationStatus,
  next: PreviewApplicationStatus,
): boolean => previewStatusTransitions[current].includes(next);
