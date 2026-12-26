import { supabase } from './supabase';

export type PendingScreeningJob = {
  id: string;
  title: string;
  companyName: string;
  questions: string[];
};

const normalizeScreeningQuestions = (value: unknown): string[] => {
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return [];

    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return normalizeScreeningQuestions(parsed);
    } catch {
      return [text];
    }

    return [text];
  }

  if (Array.isArray(value)) {
    return value.flatMap(normalizeScreeningQuestions);
  }

  if (value && typeof value === 'object') {
    const question = value as Record<string, unknown>;
    return normalizeScreeningQuestions(question.question ?? question.text ?? question.label);
  }

  return [];
};

export const autoApplyService = {
  async getEnabled(userId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('candidate_auto_apply_preferences')
      .select('auto_apply_enabled')
      .eq('user_id', userId)
      .maybeSingle();

    if (error) throw error;
    return data?.auto_apply_enabled === true;
  },

  async setEnabled(userId: string, enabled: boolean): Promise<void> {
    const { error } = await supabase
      .from('candidate_auto_apply_preferences')
      .upsert(
        { user_id: userId, auto_apply_enabled: enabled, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      );

    if (error) throw error;
  },

  async getPendingScreeningJobs(userId: string): Promise<PendingScreeningJob[]> {
    const { data: matches, error: matchesError } = await supabase
      .from('job_match_notifications')
      .select('job_id')
      .eq('candidate_id', userId)
      .eq('notification_tier', 'premium')
      .is('suppressed_at', null)
      .order('created_at', { ascending: false })
      .limit(50);

    if (matchesError) throw matchesError;

    const jobIds = Array.from(new Set((matches || []).map((match) => match.job_id).filter(Boolean)));

    if (jobIds.length === 0) return [];

    const { data: jobs, error: jobsError } = await supabase
      .from('jobs')
      .select('id, posted_by, title, company_name, screening_questions, application_link, application_deadline')
      .in('id', jobIds)
      .eq('status', 'published');

    if (jobsError) throw jobsError;

    const { data: blockedRecruiters, error: blockedRecruitersError } =
      await supabase.rpc('get_active_blocked_recruiter_ids');
    if (blockedRecruitersError) throw blockedRecruitersError;
    const blockedRecruiterIds = new Set(
      (blockedRecruiters || []).map((row: { recruiter_id: string }) => row.recruiter_id)
    );

    const screeningJobs = (jobs || [])
      .map((job) => ({
        id: String(job.id),
        recruiterId: String(job.posted_by || ''),
        title: String(job.title || 'New job'),
        companyName: String(job.company_name || 'Company not listed'),
        questions: normalizeScreeningQuestions(job.screening_questions),
        applicationLink: String(job.application_link || '').trim(),
        applicationDeadline: job.application_deadline ? new Date(job.application_deadline).getTime() : null,
      }))
      .filter((job) =>
        !blockedRecruiterIds.has(job.recruiterId) &&
        job.questions.length > 0 &&
        !job.applicationLink &&
        (job.applicationDeadline === null || job.applicationDeadline >= Date.now())
      );

    if (screeningJobs.length === 0) return [];

    const screeningJobIds = screeningJobs.map((job) => job.id);
    const { data: applications, error: applicationsError } = await supabase
      .from('job_applications')
      .select('job_id')
      .eq('user_id', userId)
      .in('job_id', screeningJobIds);

    if (applicationsError) throw applicationsError;

    const appliedJobIds = new Set((applications || []).map((application) => application.job_id));
    const notificationOrder = new Map(jobIds.map((jobId, index) => [jobId, index]));

    return screeningJobs
      .filter((job) => !appliedJobIds.has(job.id))
      .sort((left, right) => (notificationOrder.get(left.id) ?? 0) - (notificationOrder.get(right.id) ?? 0))
      .map(({ id, title, companyName, questions }) => ({ id, title, companyName, questions }));
  },
};
