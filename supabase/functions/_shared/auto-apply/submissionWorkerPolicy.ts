export type SubmissionWorkerAvailability =
  | 'DISABLED'
  | 'NO_VERIFIED_SUBMISSION_PLATFORM'
  | 'NO_APPROVED_ADAPTER'
  | 'READY';

export const getSubmissionWorkerAvailability = (
  enabledFlags: ReadonlySet<string>,
  verifiedPlatforms: readonly string[],
  adapterPlatforms: ReadonlySet<string>,
): SubmissionWorkerAvailability => {
  if (!['global_module','submission_worker','live_submission'].every((flag) => enabledFlags.has(flag))) {
    return 'DISABLED';
  }
  if (verifiedPlatforms.length === 0) return 'NO_VERIFIED_SUBMISSION_PLATFORM';
  if (!verifiedPlatforms.some((platformId) => adapterPlatforms.has(platformId))) {
    return 'NO_APPROVED_ADAPTER';
  }
  return 'READY';
};
