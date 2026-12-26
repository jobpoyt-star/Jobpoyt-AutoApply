import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  FormControlLabel,
  Grid,
  MenuItem,
  Pagination,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

import { autoApplyApi } from '../services/autoApplyApi';

type TrackedApplication = {
  id: string;
  status: string;
  platform_id?: string;
  updated_at?: string;
  created_at?: string;
  external_job?: {
    title?: string;
    company_name?: string | null;
    platform_id?: string;
  } | null;
  platform?: { name?: string } | null;
};

type PendingAction = {
  id: string;
  action_type: string;
  status: string;
  reason?: string | null;
  details?: Record<string, unknown> | null;
  created_at: string;
  application?: TrackedApplication | null;
};

type Props = {
  variant: 'applications' | 'pending';
  active: boolean;
  reloadToken: number;
  initialStatus?: string;
};

const PAGE_SIZE = 10;

const titleCase = (value: string) =>
  value.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());

const dateLabel = (value?: string) => {
  if (!value) return 'Time unavailable';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString();
};

const applicationPlatform = (application: TrackedApplication) =>
  application.platform?.name
  || application.external_job?.platform_id
  || application.platform_id
  || 'Unknown platform';

const applicationTitle = (application?: TrackedApplication | null) =>
  application?.external_job?.title || 'Application task';

const applicationCompany = (application?: TrackedApplication | null) =>
  application?.external_job?.company_name || 'Company unavailable';

export const ApplicationTrackingPanel: React.FC<Props> = ({
  variant,
  active,
  reloadToken,
  initialStatus = '',
}) => {
  const [applications, setApplications] = useState<TrackedApplication[]>([]);
  const [actions, setActions] = useState<PendingAction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [platformFilter, setPlatformFilter] = useState('');
  const [page, setPage] = useState(1);
  const [actionBusyId, setActionBusyId] = useState('');
  const [actionError, setActionError] = useState('');
  const [screeningState, setScreeningState] = useState<Record<string, unknown> | null>(null);
  const [screeningApplicationId, setScreeningApplicationId] = useState('');
  const [screeningAnswers, setScreeningAnswers] = useState<Record<string, string>>({});
  const [screeningSensitiveConfirmed, setScreeningSensitiveConfirmed] = useState<Record<string, boolean>>({});
  const [screeningReusable, setScreeningReusable] = useState<Record<string, boolean>>({});
  const [screeningBusy, setScreeningBusy] = useState(false);
  const [statusHistory, setStatusHistory] = useState<Record<string, unknown>[]>();
  const [statusHistoryApplicationId, setStatusHistoryApplicationId] = useState('');

  useEffect(() => {
    if (!active) return undefined;
    let mounted = true;
    setLoading(true);
    setError('');
    const request = variant === 'applications'
      ? autoApplyApi.getApplicationHistory(100, 0)
      : autoApplyApi.getPendingActions(100, 0);

    request.then((result) => {
      if (!mounted) return;
      if (variant === 'applications') {
        setApplications(Array.isArray(result.items) ? result.items as TrackedApplication[] : []);
      } else {
        setActions(Array.isArray(result.items) ? result.items as PendingAction[] : []);
      }
    }).catch((cause: unknown) => {
      if (mounted) setError(cause instanceof Error ? cause.message : 'Unable to load Auto Apply records.');
    }).finally(() => {
      if (mounted) setLoading(false);
    });

    return () => { mounted = false; };
  }, [active, reloadToken, variant]);

  const records = variant === 'applications' ? applications : actions;
  const statuses = useMemo(() => [...new Set([
    ...records.map((record) => variant === 'applications'
      ? (record as TrackedApplication).status
      : (record as PendingAction).status),
    ...(initialStatus ? [initialStatus] : []),
  ])].sort(), [initialStatus, records, variant]);
  const platforms = useMemo(() => [...new Set(
    variant === 'applications'
      ? applications.map(applicationPlatform)
      : actions.flatMap((action) => action.application ? [applicationPlatform(action.application)] : []),
  )].sort(), [actions, applications, variant]);

  const filteredApplications = variant === 'applications'
    ? applications.filter((application) => {
      const text = [
        applicationTitle(application),
        applicationCompany(application),
        applicationPlatform(application),
        application.status,
      ].join(' ').toLocaleLowerCase();
      return (!search || text.includes(search.trim().toLocaleLowerCase()))
        && (!statusFilter || application.status === statusFilter)
        && (!platformFilter || applicationPlatform(application) === platformFilter);
    })
    : [];
  const filteredActions = variant === 'pending'
    ? actions.filter((action) => {
      const text = [
        action.action_type,
        action.reason || '',
        applicationTitle(action.application),
        applicationCompany(action.application),
        action.application ? applicationPlatform(action.application) : '',
      ].join(' ').toLocaleLowerCase();
      return (!search || text.includes(search.trim().toLocaleLowerCase()))
        && (!statusFilter || action.status === statusFilter)
        && (!platformFilter || (action.application && applicationPlatform(action.application) === platformFilter));
    })
    : [];
  const filtered = variant === 'applications' ? filteredApplications : filteredActions;
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const resolveAction = async (
    actionId: string,
    resolution: 'RESOLVED' | 'DISMISSED' | 'CANCELLED' | 'SKIPPED',
  ) => {
    setActionBusyId(actionId);
    setActionError('');
    try {
      await autoApplyApi.resolvePendingAction(actionId, resolution);
      setActions((current) => current.filter((action) => action.id !== actionId));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to resolve pending action.');
    } finally {
      setActionBusyId('');
    }
  };

  const openScreening = async (applicationId: string, busyId: string) => {
    setActionBusyId(busyId);
    setActionError('');
    try {
      const result = await autoApplyApi.getScreeningState(applicationId);
      setScreeningApplicationId(applicationId);
      setScreeningState(result.screening && typeof result.screening === 'object'
        ? result.screening as Record<string, unknown>
        : null);
      setScreeningAnswers({});
      setScreeningSensitiveConfirmed({});
      setScreeningReusable({});
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to load screening questions.');
    } finally {
      setActionBusyId('');
    }
  };

  const saveScreeningAnswer = async (questionId: string, sensitive: boolean) => {
    const answerText = (screeningAnswers[questionId] || '').trim();
    if (!answerText) {
      setActionError('Enter a candidate-approved screening answer.');
      return;
    }
    if (sensitive && screeningSensitiveConfirmed[questionId] !== true) {
      setActionError('Confirm that this sensitive answer is accurate before saving.');
      return;
    }
    setScreeningBusy(true);
    setActionError('');
    try {
      await autoApplyApi.saveScreeningAnswer(
        questionId,
        answerText,
        screeningSensitiveConfirmed[questionId] === true,
        screeningReusable[questionId] === true,
      );
      setScreeningAnswers((current) => ({ ...current, [questionId]: '' }));
      setScreeningSensitiveConfirmed((current) => ({ ...current, [questionId]: false }));
      setScreeningReusable((current) => ({ ...current, [questionId]: false }));
      const result = await autoApplyApi.getScreeningState(screeningApplicationId);
      setScreeningState(result.screening && typeof result.screening === 'object'
        ? result.screening as Record<string, unknown>
        : null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to save screening answer.');
    } finally {
      setScreeningBusy(false);
    }
  };

  const renderScreeningForm = (applicationId: string) => {
    const questions = screeningState?.questions;
    if (screeningApplicationId !== applicationId || !Array.isArray(questions)) return null;
    if (questions.length === 0) {
      return <Alert severity="info">No screening questions are available for this application.</Alert>;
    }
    return (
      <Stack spacing={1}>
        {(questions as Record<string, unknown>[]).map((question) => {
          const questionId = String(question.id || '');
          const savedAnswer = question.answer && typeof question.answer === 'object'
            ? String((question.answer as Record<string, unknown>).answer_text || '')
            : '';
          const sensitive = question.sensitive === true;
          return (
            <Box key={questionId} sx={{ p: 1, borderRadius: 1, bgcolor: 'action.hover' }}>
              <Typography variant="body2" sx={{ fontWeight: 700 }}>
                {String(question.question_text || '')}
              </Typography>
              {savedAnswer && (
                <Typography variant="caption" color="text.secondary" display="block">
                  Saved: {savedAnswer}
                </Typography>
              )}
              <TextField
                fullWidth
                size="small"
                multiline
                minRows={2}
                sx={{ my: 1 }}
                label="Candidate-approved answer"
                value={screeningAnswers[questionId] || ''}
                onChange={(event) => setScreeningAnswers((current) => ({
                  ...current,
                  [questionId]: event.target.value,
                }))}
              />
              {sensitive && (
                <FormControlLabel
                  control={(
                    <Checkbox
                      size="small"
                      checked={screeningSensitiveConfirmed[questionId] === true}
                      onChange={(event) => setScreeningSensitiveConfirmed((current) => ({
                        ...current,
                        [questionId]: event.target.checked,
                      }))}
                    />
                  )}
                  label="I confirm this sensitive answer is accurate and approve saving it."
                />
              )}
              <FormControlLabel
                control={(
                  <Checkbox
                    size="small"
                    checked={screeningReusable[questionId] === true}
                    onChange={(event) => setScreeningReusable((current) => ({
                      ...current,
                      [questionId]: event.target.checked,
                    }))}
                  />
                )}
                label="Save this answer for future applications"
              />
              <Button
                size="small"
                variant="contained"
                disabled={screeningBusy || !questionId}
                onClick={() => void saveScreeningAnswer(questionId, sensitive)}
              >
                Save answer
              </Button>
            </Box>
          );
        })}
      </Stack>
    );
  };

  const cancelApplication = async (applicationId: string) => {
    setActionBusyId(applicationId);
    setActionError('');
    try {
      await autoApplyApi.cancelPendingSubmission(applicationId);
      setApplications((current) => current.filter((application) => application.id !== applicationId));
      setActions((current) => current.filter((action) => action.application?.id !== applicationId));
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to cancel application.');
    } finally {
      setActionBusyId('');
    }
  };

  const loadStatusHistory = async (applicationId: string) => {
    setActionBusyId(applicationId);
    setActionError('');
    try {
      const result = await autoApplyApi.getApplicationStatusHistory(applicationId);
      setStatusHistory(Array.isArray(result.items)
        ? result.items as Record<string, unknown>[]
        : []);
      setStatusHistoryApplicationId(applicationId);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Unable to load status history.');
    } finally {
      setActionBusyId('');
    }
  };

  const updateFilter = (update: () => void) => {
    update();
    setPage(1);
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h6" sx={{ fontWeight: 800 }}>
          {variant === 'applications' ? 'Application Tracking' : 'Pending Actions'}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {variant === 'applications'
            ? 'Application records and their current backend status. Candidate-reported actions are not provider-confirmed submissions.'
            : 'Review required candidate actions. Opening an external link or recording an update does not confirm an application submission.'}
        </Typography>
      </Box>

      <Grid container spacing={1.5}>
        <Grid item xs={12} sm={6} md={4}>
          <TextField
            fullWidth
            size="small"
            label="Search"
            value={search}
            onChange={(event) => updateFilter(() => setSearch(event.target.value))}
          />
        </Grid>
        <Grid item xs={12} sm={6} md={variant === 'applications' ? 4 : 6}>
          <TextField
            select
            fullWidth
            size="small"
            label="Status"
            value={statusFilter}
            onChange={(event) => updateFilter(() => setStatusFilter(event.target.value))}
          >
            <MenuItem value="">All statuses</MenuItem>
            {statuses.map((status) => <MenuItem key={status} value={status}>{titleCase(status)}</MenuItem>)}
          </TextField>
        </Grid>
        <Grid item xs={12} sm={6} md={4}>
          <TextField
            select
            fullWidth
            size="small"
            label="Platform"
            value={platformFilter}
            onChange={(event) => updateFilter(() => setPlatformFilter(event.target.value))}
          >
            <MenuItem value="">All platforms</MenuItem>
            {platforms.map((platform) => <MenuItem key={platform} value={platform}>{platform}</MenuItem>)}
          </TextField>
        </Grid>
      </Grid>

      {error && <Alert severity="error">{error}</Alert>}
      {actionError && <Alert severity="error">{actionError}</Alert>}
      {loading && (
        <Stack direction="row" spacing={1} alignItems="center" role="status">
          <CircularProgress size={20} />
          <Typography variant="body2" color="text.secondary">Loading Auto Apply records…</Typography>
        </Stack>
      )}
      {!loading && !error && pageItems.length === 0 && (
        <Typography color="text.secondary">
          {variant === 'applications' ? 'No application records found.' : 'No pending candidate actions found.'}
        </Typography>
      )}

      {!loading && !error && (
        <Grid container spacing={1.5}>
          {variant === 'applications'
            ? (pageItems as TrackedApplication[]).map((application) => (
              <Grid item xs={12} md={6} key={application.id}>
                <Card variant="outlined" sx={{ height: '100%', borderRadius: 2 }}>
                  <CardContent>
                    <Stack spacing={1}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                        {applicationTitle(application)}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {applicationCompany(application)} · {applicationPlatform(application)}
                      </Typography>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Chip size="small" variant="outlined" label={titleCase(application.status)} />
                        <Typography variant="caption" color="text.secondary">
                          Updated {dateLabel(application.updated_at || application.created_at)}
                        </Typography>
                      </Stack>
                      {['SCREENING_PENDING','MISSING_DETAILS'].includes(application.status) && (
                        <Button
                          size="small"
                          variant="outlined"
                          disabled={actionBusyId === application.id}
                          onClick={() => void openScreening(application.id, application.id)}
                        >
                          Review screening questions
                        </Button>
                      )}
                      {renderScreeningForm(application.id)}
                      <Button
                        size="small"
                        variant="text"
                        disabled={actionBusyId === application.id}
                        onClick={() => void loadStatusHistory(application.id)}
                      >
                        View status history
                      </Button>
                      {['QUEUED','PROCESSING','SCREENING_PENDING','MISSING_DETAILS','MANUAL_APPLY_REQUIRED','REDIRECT_REQUIRED'].includes(application.status) && (
                        <Button
                          size="small"
                          color="error"
                          disabled={actionBusyId === application.id}
                          onClick={() => void cancelApplication(application.id)}
                        >
                          Cancel application
                        </Button>
                      )}
                      {statusHistoryApplicationId === application.id && statusHistory && statusHistory.length > 0 && (
                        <Stack spacing={0.25}>
                          {statusHistory.slice(0, 5).map((entry, index) => (
                            <Typography variant="caption" color="text.secondary" key={`${application.id}-${index}`}>
                              {String(entry.previous_status || 'NEW')} → {String(entry.new_status)}
                              {entry.reason ? ` · ${String(entry.reason)}` : ''}
                            </Typography>
                          ))}
                        </Stack>
                      )}
                    </Stack>
                  </CardContent>
                </Card>
              </Grid>
            ))
            : (pageItems as PendingAction[]).map((action) => (
              <Grid item xs={12} md={6} key={action.id}>
                <Card variant="outlined" sx={{ height: '100%', borderRadius: 2 }}>
                  <CardContent>
                    <Stack spacing={1}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                        {applicationTitle(action.application)}
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        {applicationCompany(action.application)}
                        {action.application ? ` · ${applicationPlatform(action.application)}` : ''}
                      </Typography>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                        <Chip size="small" variant="outlined" label={titleCase(action.action_type)} />
                        <Chip size="small" color="warning" variant="outlined" label={titleCase(action.status)} />
                      </Stack>
                      <Typography variant="body2">
                        {action.reason || 'Candidate review is required.'}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Created {dateLabel(action.created_at)}
                      </Typography>
                      {action.action_type === 'SCREENING_QUESTION' && (
                        <Button
                          size="small"
                          variant="outlined"
                          disabled={actionBusyId === action.id}
                          onClick={() => {
                            const applicationId = action.application?.id;
                            if (!applicationId) {
                              setActionError('This pending action is not linked to an application.');
                              return;
                            }
                            void openScreening(applicationId, action.id);
                          }}
                        >
                          Answer screening question
                        </Button>
                      )}
                      {action.application && renderScreeningForm(action.application.id)}
                      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                        <Button
                          size="small"
                          variant="contained"
                          disabled={actionBusyId === action.id}
                          onClick={() => void resolveAction(action.id, 'RESOLVED')}
                        >
                          Resolve
                        </Button>
                        <Button
                          size="small"
                          disabled={actionBusyId === action.id}
                          onClick={() => void resolveAction(action.id, 'DISMISSED')}
                        >
                          Dismiss
                        </Button>
                        <Button
                          size="small"
                          color="error"
                          disabled={actionBusyId === action.id}
                          onClick={() => void resolveAction(action.id, 'CANCELLED')}
                        >
                          Cancel
                        </Button>
                      </Stack>
                    </Stack>
                  </CardContent>
                </Card>
              </Grid>
            ))}
        </Grid>
      )}

      {!loading && !error && pageCount > 1 && (
        <Pagination
          color="primary"
          count={pageCount}
          page={Math.min(page, pageCount)}
          onChange={(_, nextPage) => setPage(nextPage)}
          aria-label={`${variant === 'applications' ? 'Applications' : 'Pending actions'} pagination`}
        />
      )}
    </Stack>
  );
};
