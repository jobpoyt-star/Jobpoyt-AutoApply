import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, CardContent, CircularProgress, Stack, Typography } from '@mui/material';

import { autoApplyApi } from '../services/autoApplyApi';
import { validatePlatformJobUrl } from '../integrations/platformUrl';

type ManualApplyPlatform = {
  id: string;
  name: string;
  enabled: boolean;
  manualRedirectSupported: boolean;
  allowedRedirectDomains: string[];
};

type ManualApplication = {
  id: string;
  status: string;
  external_job?: {
    title?: string;
    company_name?: string | null;
    platform_id?: string;
    canonical_url?: string | null;
    external_application_url?: string | null;
  } | null;
};

type Props = {
  active: boolean;
  reloadToken: number;
  platforms: ManualApplyPlatform[];
};

const isManualApplication = (value: unknown): value is ManualApplication =>
  Boolean(value)
  && typeof value === 'object'
  && !Array.isArray(value)
  && typeof (value as Record<string, unknown>).id === 'string'
  && ['MANUAL_APPLY_REQUIRED', 'REDIRECT_REQUIRED'].includes(String((value as Record<string, unknown>).status));

export const ManualApplyPanel: React.FC<Props> = ({ active, reloadToken, platforms }) => {
  const [applications, setApplications] = useState<ManualApplication[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyApplicationId, setBusyApplicationId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const platformById = useMemo(
    () => new Map(platforms.map((platform) => [platform.id, platform] as const)),
    [platforms],
  );

  useEffect(() => {
    if (!active) return undefined;
    let mounted = true;
    setLoading(true);
    setErrorMessage('');
    autoApplyApi.getApplicationHistory(100, 0)
      .then((result) => {
        if (!mounted) return;
        const items = Array.isArray(result.items) ? result.items.filter(isManualApplication) : [];
        setApplications(items);
      })
      .catch((error: unknown) => {
        if (mounted) setErrorMessage(error instanceof Error ? error.message : 'Unable to load manual applications.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, [active, reloadToken]);

  const openApplication = async (application: ManualApplication, targetUrl: string) => {
    const popup = window.open('about:blank', '_blank');
    if (!popup) {
      setErrorMessage('Your browser blocked the new tab. Allow pop-ups and try again.');
      return;
    }
    popup.opener = null;
    setBusyApplicationId(application.id);
    setMessage('');
    setErrorMessage('');
    try {
      await autoApplyApi.recordManualRedirect(application.id, targetUrl);
      popup.location.replace(targetUrl);
      setMessage('Manual redirect recorded. Opening the platform; submitting remains your decision.');
    } catch (error) {
      popup.close();
      setErrorMessage(error instanceof Error ? error.message : 'Unable to safely open this application.');
    } finally {
      setBusyApplicationId(null);
    }
  };

  const recordSelfReportedStatus = async (
    applicationId: string,
    status: 'APPLIED' | 'IN_PROGRESS' | 'NOT_APPLIED',
  ) => {
    setBusyApplicationId(applicationId);
    setMessage('');
    setErrorMessage('');
    try {
      await autoApplyApi.candidateApplicationStatus(applicationId, status);
      setMessage('Your self-reported update was recorded. It does not mark the application as submitted or verified.');
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Unable to record your update.');
    } finally {
      setBusyApplicationId(null);
    }
  };

  return (
    <Stack spacing={2}>
      <Alert severity="info">
        Jobpoyt only opens the validated job URL. You review the job and submit the application yourself.
        A redirect or self-reported update never marks an application as submitted or verified.
      </Alert>
      {message && <Alert severity="success">{message}</Alert>}
      {errorMessage && <Alert severity="error">{errorMessage}</Alert>}
      {loading && <CircularProgress size={24} />}
      {!loading && applications.length === 0 && (
        <Typography color="text.secondary">No manual applications are waiting for action.</Typography>
      )}
      {applications.map((application) => {
        const job = application.external_job;
        const platform = job?.platform_id ? platformById.get(job.platform_id) : undefined;
        const targetUrl = job?.external_application_url || job?.canonical_url || '';
        const validation = platform
          ? validatePlatformJobUrl(targetUrl, platform.allowedRedirectDomains)
          : { ok: false as const, reason: 'UNAPPROVED_DOMAIN' as const };
        const canOpen = Boolean(
          platform?.enabled
          && platform.manualRedirectSupported
          && validation.ok,
        );
        return (
          <Card key={application.id} variant="outlined" sx={{ borderRadius: 2 }}>
            <CardContent>
              <Stack spacing={1.5}>
                <Typography variant="subtitle1" sx={{ fontWeight: 800 }}>
                  {job?.title || 'Job application'}
                  {job?.company_name ? ` at ${job.company_name}` : ''}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {platform?.name || 'External platform'} · {application.status.replace(/_/g, ' ').toLowerCase()}
                </Typography>
                {canOpen ? (
                  <Button
                    variant="contained"
                    disabled={busyApplicationId !== null}
                    onClick={() => void openApplication(application, targetUrl)}
                  >
                    {busyApplicationId === application.id ? <CircularProgress size={18} color="inherit" /> : 'Continue on platform'}
                  </Button>
                ) : (
                  <Alert severity="warning">A verified manual-redirect domain is not available for this job.</Alert>
                )}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                  <Button
                    size="small"
                    disabled={busyApplicationId !== null}
                    onClick={() => void recordSelfReportedStatus(application.id, 'APPLIED')}
                  >
                    I applied
                  </Button>
                  <Button
                    size="small"
                    disabled={busyApplicationId !== null}
                    onClick={() => void recordSelfReportedStatus(application.id, 'IN_PROGRESS')}
                  >
                    In progress
                  </Button>
                  <Button
                    size="small"
                    disabled={busyApplicationId !== null}
                    onClick={() => void recordSelfReportedStatus(application.id, 'NOT_APPLIED')}
                  >
                    Not applied
                  </Button>
                </Stack>
              </Stack>
            </CardContent>
          </Card>
        );
      })}
    </Stack>
  );
};
