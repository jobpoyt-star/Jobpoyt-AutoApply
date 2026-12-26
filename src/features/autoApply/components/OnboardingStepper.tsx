import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  FormGroup,
  Grid,
  IconButton,
  LinearProgress,
  MenuItem,
  Paper,
  Slider,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { Add, Close, DeleteOutline, FileUpload, OpenInNew } from '@mui/icons-material';

import { autoApplyApi } from '../services/autoApplyApi';
import type {
  AutoApplyCandidateProfile,
  AutoApplyEducation,
  AutoApplyEmployment,
  AutoApplyOnboardingDraft,
  AutoApplyPreferences,
  AutoApplyResume,
} from '../types/onboarding.types';
import {
  createEmptyOnboardingDraft,
  validateOnboardingData,
  validateOnboardingStep,
} from '../utils/onboardingValidation';

const stepLabels = [
  'Candidate Profile',
  'Resume and Skills',
  'Job Preferences',
  'Platform Preferences',
  'Automation Preferences',
  'Review and Consent',
];

type Platform = {
  platform_id: string;
  name: string;
  platform_enabled: boolean;
  integration_status: string;
};

type Props = {
  onCompleted?: () => void;
  onClose?: () => void;
};

type TagEditorProps = {
  label: string;
  value: string[];
  onChange: (value: string[]) => void;
  helperText?: string;
};

const TagEditor: React.FC<TagEditorProps> = ({ label, value, onChange, helperText }) => {
  const [input, setInput] = useState('');
  const add = () => {
    const next = input.trim().replace(/,$/, '');
    if (next && !value.some((item) => item.toLowerCase() === next.toLowerCase())) {
      onChange([...value, next].slice(0, 100));
    }
    setInput('');
  };
  return (
    <Box>
      <TextField
        label={label}
        value={input}
        onChange={(event) => setInput(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            add();
          }
        }}
        onBlur={add}
        fullWidth
        helperText={helperText || 'Press Enter to add'}
      />
      {value.length > 0 && (
        <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap" sx={{ mt: 1 }}>
          {value.map((item) => (
            <Chip
              key={item}
              label={item}
              size="small"
              onDelete={() => onChange(value.filter((current) => current !== item))}
            />
          ))}
        </Stack>
      )}
    </Box>
  );
};

function isDraft(value: unknown): value is AutoApplyOnboardingDraft {
  if (!value || typeof value !== 'object') return false;
  const draft = value as Partial<AutoApplyOnboardingDraft>;
  return Boolean(draft.profile && typeof draft.profile === 'object'
    && draft.preferences && typeof draft.preferences === 'object');
}

export const OnboardingStepper: React.FC<Props> = ({ onCompleted, onClose }) => {
  const isMobile = useMediaQuery('(max-width:600px)');
  const [draft, setDraft] = useState(createEmptyOnboardingDraft);
  const [step, setStep] = useState(0);
  const [resume, setResume] = useState<AutoApplyResume | null>(null);
  const [resumeWarning, setResumeWarning] = useState('');
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [resumeAction, setResumeAction] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'profile' | 'resume' | 'delete_resume' | null>(null);
  const [resumeUrl, setResumeUrl] = useState('');
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const loaded = useRef(false);

  const enqueueDraftSave = (saveStep: number, saveDraft: AutoApplyOnboardingDraft) => {
    const nextSave = saveQueue.current.catch(() => undefined).then(() =>
      autoApplyApi.saveOnboardingDraft(saveStep, saveDraft));
    saveQueue.current = nextSave;
    return nextSave;
  };

  useEffect(() => {
    let active = true;
    void Promise.all([autoApplyApi.getOnboarding(), autoApplyApi.getPlatformRegistry()])
      .then(([onboarding, platformResult]) => {
        if (!active) return;
        const emptyDraft = createEmptyOnboardingDraft();
        const serverDraft = isDraft(onboarding.onboarding_draft) ? onboarding.onboarding_draft : null;
        const savedProfile = onboarding.profile && typeof onboarding.profile === 'object'
          ? onboarding.profile
          : null;
        setDraft(serverDraft
          ? { ...emptyDraft, ...serverDraft }
          : {
            ...emptyDraft,
            ...(savedProfile ? { profile: { ...emptyDraft.profile, ...savedProfile } } : {}),
            ...(onboarding.preferences ? { preferences: { ...emptyDraft.preferences, ...onboarding.preferences } } : {}),
            dataProcessingConsent: onboarding.consents.data_processing,
            automaticApplicationConsent: onboarding.consents.automatic_application,
          });
        setStep(Math.max(0, Math.min(5, onboarding.onboarding_step || 0)));
        setResume(onboarding.resume);
        setPlatforms((platformResult.platforms as Platform[] | undefined) || []);
        loaded.current = true;
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Unable to load onboarding data.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!loaded.current || !draft.dataProcessingConsent) return undefined;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      setSaving(true);
      void enqueueDraftSave(step, draft)
        .catch((saveError: unknown) => {
          setError(saveError instanceof Error ? saveError.message : 'Unable to save onboarding draft.');
        })
        .finally(() => setSaving(false));
    }, 700);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [draft, step]);

  useEffect(() => {
    if (!loaded.current) return undefined;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, []);

  const updateProfile = <K extends keyof AutoApplyCandidateProfile>(
    key: K,
    value: AutoApplyCandidateProfile[K],
  ) => setDraft((current) => ({ ...current, profile: { ...current.profile, [key]: value } }));

  const updatePreferences = <K extends keyof AutoApplyPreferences>(
    key: K,
    value: AutoApplyPreferences[K],
  ) => setDraft((current) => ({ ...current, preferences: { ...current.preferences, [key]: value } }));

  const updateEducation = (index: number, key: keyof AutoApplyEducation, value: string) => {
    const education = [...draft.profile.education];
    education[index] = { ...education[index], [key]: value };
    updateProfile('education', education);
  };

  const updateEmployment = (index: number, key: keyof AutoApplyEmployment, value: string) => {
    const employment = [...draft.profile.employment_history];
    employment[index] = { ...employment[index], [key]: value };
    updateProfile('employment_history', employment);
  };

  const addEducation = () => updateProfile('education', [
    ...draft.profile.education,
    { degree: '', institution: '', graduationYear: '' },
  ]);
  const addEmployment = () => updateProfile('employment_history', [
    ...draft.profile.employment_history,
    { title: '', company: '', duration: '', description: '' },
  ]);

  const importProfile = async () => {
    setResumeAction(true);
    setError('');
    try {
      const imported = await autoApplyApi.importExistingProfile();
      setDraft((current) => ({
        ...current,
        profile: { ...current.profile, ...imported },
      }));
      setConfirmAction(null);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Unable to import your existing profile.');
    } finally {
      setResumeAction(false);
    }
  };

  const importResume = async () => {
    setResumeAction(true);
    setError('');
    try {
      const importedResume = await autoApplyApi.importExistingResume();
      setResume(importedResume);
      setResumeWarning(importedResume.cleanup_warning || '');
      setResumeUrl('');
      setConfirmAction(null);
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Unable to import your existing resume.');
    } finally {
      setResumeAction(false);
    }
  };

  const uploadResume = async (file?: File) => {
    if (!file) return;
    setResumeAction(true);
    setError('');
    try {
      const uploadedResume = await autoApplyApi.uploadResume(file);
      setResume(uploadedResume);
      setResumeWarning(uploadedResume.cleanup_warning || '');
      setResumeUrl('');
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'Unable to upload the resume.');
    } finally {
      setResumeAction(false);
    }
  };

  const removeResume = async () => {
    if (!resume) return;
    setResumeAction(true);
    setError('');
    try {
      const result = await autoApplyApi.deleteResume(resume.id);
      setResume(null);
      setResumeWarning(typeof result.warning === 'string' ? result.warning : '');
      setResumeUrl('');
      setConfirmAction(null);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Unable to remove the resume.');
    } finally {
      setResumeAction(false);
    }
  };

  const continueStep = async () => {
    setError('');
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const validationError = validateOnboardingStep(step, draft, Boolean(resume));
    if (validationError) {
      setError(validationError);
      return;
    }
    if (step < 5) {
      setSaving(true);
      try {
        await enqueueDraftSave(step + 1, draft);
        setStep((current) => Math.min(5, current + 1));
      } catch (saveError) {
        setError(saveError instanceof Error ? saveError.message : 'Unable to save your onboarding progress.');
      } finally {
        setSaving(false);
      }
      return;
    }
    const dataError = validateOnboardingData(draft.profile, draft.preferences, Boolean(resume));
    if (dataError) {
      setError(dataError);
      return;
    }
    setSaving(true);
    try {
      await saveQueue.current.catch(() => undefined);
      await autoApplyApi.completeOnboarding(
        draft.profile,
        draft.preferences,
        draft.dataProcessingConsent,
        draft.automaticApplicationConsent,
      );
      onCompleted?.();
    } catch (completeError) {
      setError(completeError instanceof Error ? completeError.message : 'Unable to complete onboarding.');
    } finally {
      setSaving(false);
    }
  };

  const closeWizard = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (draft.dataProcessingConsent) {
      setSaving(true);
      setError('');
      try {
        await enqueueDraftSave(step, draft);
      } catch (saveError) {
        setError(saveError instanceof Error ? saveError.message : 'Unable to save your onboarding draft.');
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    onClose?.();
  };

  const toggleOption = (values: string[], value: string, checked: boolean) =>
    checked ? [...values, value] : values.filter((item) => item !== value);

  if (loading) {
    return <Box sx={{ minHeight: 240, display: 'grid', placeItems: 'center' }}><CircularProgress /></Box>;
  }

  const profile = draft.profile;
  const preferences = draft.preferences;

  return (
    <Box sx={{ pb: 1 }}>
      <Stepper activeStep={step} alternativeLabel={!isMobile} orientation={isMobile ? 'vertical' : 'horizontal'} sx={{ mb: 3 }}>
        {stepLabels.map((label) => <Step key={label}><StepLabel>{label}</StepLabel></Step>)}
      </Stepper>
      <LinearProgress variant="determinate" value={((step + 1) / stepLabels.length) * 100} sx={{ mb: 2 }} />
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}
      {saving && <Typography variant="caption" color="text.secondary">Saving your private draft…</Typography>}
      <Box sx={{ minHeight: 360, py: 1 }}>
        {step === 0 && (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              This independent Auto Apply profile is copied only after you finish and consent. Your existing Jobpoyt profile is never changed.
            </Typography>
            <FormControlLabel
              control={<Checkbox
                checked={draft.dataProcessingConsent}
                disabled={draft.dataProcessingConsent || saving}
                onChange={async (event) => {
                  if (!event.target.checked) return;
                  setSaving(true);
                  setError('');
                  try {
                    await autoApplyApi.recordConsent('data_processing', true);
                    setDraft((current) => ({ ...current, dataProcessingConsent: true }));
                  } catch (consentError) {
                    setError(consentError instanceof Error ? consentError.message : 'Unable to record data consent.');
                  } finally {
                    setSaving(false);
                  }
                }}
              />}
              label="I consent to storing and processing the profile and preferences entered here for the independent Auto Apply feature."
            />
            {draft.dataProcessingConsent && (
              <Typography variant="caption" color="text.secondary">
                Data consent is recorded. You can withdraw it from Auto Apply settings to remove this feature's saved profile and private resume.
              </Typography>
            )}
            <Button
              variant="outlined"
              onClick={() => setConfirmAction('profile')}
              disabled={!draft.dataProcessingConsent}
              sx={{ alignSelf: 'flex-start' }}
            >
              Import selected fields from my existing profile
            </Button>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}><TextField required label="Full name" value={profile.full_name} onChange={(event) => updateProfile('full_name', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField required type="email" label="Email" value={profile.email} onChange={(event) => updateProfile('email', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField required label="Phone" value={profile.phone} onChange={(event) => updateProfile('phone', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField required label="City" value={profile.city} onChange={(event) => updateProfile('city', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="State / region" value={profile.state} onChange={(event) => updateProfile('state', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField required label="Country" value={profile.country} onChange={(event) => updateProfile('country', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Current job title" value={profile.current_designation} onChange={(event) => updateProfile('current_designation', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Current company" value={profile.current_company} onChange={(event) => updateProfile('current_company', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12}><TextField label="Professional summary" value={profile.professional_summary} onChange={(event) => updateProfile('professional_summary', event.target.value)} multiline minRows={3} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Years of experience" type="number" inputProps={{ min: 0, step: 0.5 }} value={profile.total_experience_years ?? ''} onChange={(event) => updateProfile('total_experience_years', event.target.value === '' ? null : Number(event.target.value))} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Work authorization" value={profile.work_authorization} onChange={(event) => updateProfile('work_authorization', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="LinkedIn URL" value={profile.linkedin_url} onChange={(event) => updateProfile('linkedin_url', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="Portfolio URL" value={profile.portfolio_url} onChange={(event) => updateProfile('portfolio_url', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12} sm={6}><TextField label="GitHub URL" value={profile.github_url} onChange={(event) => updateProfile('github_url', event.target.value)} fullWidth /></Grid>
              <Grid item xs={12}><FormControlLabel control={<Checkbox checked={profile.willing_to_relocate} onChange={(event) => updateProfile('willing_to_relocate', event.target.checked)} />} label="I am willing to relocate" /></Grid>
            </Grid>
          </Stack>
        )}

        {step === 1 && (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">
              Upload a PDF or DOCX (maximum 2 MB). Files are stored privately; no resume is sent to an AI provider.
            </Typography>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
              <Button component="label" variant="contained" startIcon={<FileUpload />} disabled={resumeAction}>
                Upload PDF / DOCX
                <input hidden type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(event) => { void uploadResume(event.target.files?.[0]); event.target.value = ''; }} />
              </Button>
              <Button variant="outlined" disabled={resumeAction} onClick={() => setConfirmAction('resume')}>
                Import existing resume
              </Button>
            </Stack>
            {resume && (
              <Paper variant="outlined" sx={{ p: 1.5 }}>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <Typography sx={{ flex: 1, overflowWrap: 'anywhere' }}>{resume.file_name}</Typography>
                  <Typography variant="caption" color="text.secondary">{(resume.size_bytes / 1024).toFixed(0)} KB</Typography>
                  <IconButton aria-label="Remove resume" onClick={() => setConfirmAction('delete_resume')}><DeleteOutline /></IconButton>
                </Stack>
                {resumeUrl
                  ? <Button size="small" href={resumeUrl} target="_blank" rel="noreferrer" endIcon={<OpenInNew />}>Open private preview</Button>
                  : <Button size="small" onClick={async () => {
                    try {
                      setResumeUrl(await autoApplyApi.getResumeUrl(resume.id));
                    } catch (previewError) {
                      setError(previewError instanceof Error ? previewError.message : 'Unable to prepare resume preview.');
                    }
                  }}>Prepare private preview</Button>}
              </Paper>
            )}
            {resumeWarning && <Alert severity="warning">{resumeWarning}</Alert>}
            <TagEditor label="Skills" value={profile.skills} onChange={(value) => updateProfile('skills', value)} />
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Education</Typography>
            {profile.education.map((item, index) => (
              <Paper key={`education-${index}`} variant="outlined" sx={{ p: 1.5 }}>
                <Grid container spacing={1}>
                  <Grid item xs={12} sm={5}><TextField label="Degree" value={item.degree} onChange={(event) => updateEducation(index, 'degree', event.target.value)} fullWidth /></Grid>
                  <Grid item xs={12} sm={5}><TextField label="Institution" value={item.institution} onChange={(event) => updateEducation(index, 'institution', event.target.value)} fullWidth /></Grid>
                  <Grid item xs={10} sm={1}><TextField label="Year" value={item.graduationYear} onChange={(event) => updateEducation(index, 'graduationYear', event.target.value)} fullWidth /></Grid>
                  <Grid item xs={2} sm={1}><IconButton aria-label="Remove education" onClick={() => updateProfile('education', profile.education.filter((_, itemIndex) => itemIndex !== index))}><Close /></IconButton></Grid>
                </Grid>
              </Paper>
            ))}
            <Button startIcon={<Add />} onClick={addEducation} sx={{ alignSelf: 'flex-start' }}>Add education</Button>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Employment history</Typography>
            {profile.employment_history.map((item, index) => (
              <Paper key={`employment-${index}`} variant="outlined" sx={{ p: 1.5 }}>
                <Grid container spacing={1}>
                  <Grid item xs={12} sm={6}><TextField label="Job title" value={item.title} onChange={(event) => updateEmployment(index, 'title', event.target.value)} fullWidth /></Grid>
                  <Grid item xs={12} sm={6}><TextField label="Company" value={item.company} onChange={(event) => updateEmployment(index, 'company', event.target.value)} fullWidth /></Grid>
                  <Grid item xs={10} sm={5}><TextField label="Dates / duration" value={item.duration} onChange={(event) => updateEmployment(index, 'duration', event.target.value)} fullWidth /></Grid>
                  <Grid item xs={2} sm={1}><IconButton aria-label="Remove employment" onClick={() => updateProfile('employment_history', profile.employment_history.filter((_, itemIndex) => itemIndex !== index))}><Close /></IconButton></Grid>
                  <Grid item xs={12}><TextField label="Description" value={item.description} onChange={(event) => updateEmployment(index, 'description', event.target.value)} multiline minRows={2} fullWidth /></Grid>
                </Grid>
              </Paper>
            ))}
            <Button startIcon={<Add />} onClick={addEmployment} sx={{ alignSelf: 'flex-start' }}>Add employment</Button>
          </Stack>
        )}

        {step === 2 && (
          <Stack spacing={2}>
            <Typography variant="body2" color="text.secondary">These preferences are saved only in Auto Apply and do not start job discovery.</Typography>
            <TagEditor label="Target job titles" value={preferences.preferred_job_titles} onChange={(value) => updatePreferences('preferred_job_titles', value)} />
            <TagEditor label="Preferred locations" value={preferences.preferred_locations} onChange={(value) => updatePreferences('preferred_locations', value)} />
            <TagEditor label="Preferred skills" value={preferences.preferred_skills} onChange={(value) => updatePreferences('preferred_skills', value)} />
            <Grid container spacing={2}>
              <Grid item xs={12} md={6}><TagEditor label="Preferred companies" value={preferences.preferred_companies} onChange={(value) => updatePreferences('preferred_companies', value)} /></Grid>
              <Grid item xs={12} md={6}><TagEditor label="Excluded companies" value={preferences.excluded_companies} onChange={(value) => updatePreferences('excluded_companies', value)} /></Grid>
              <Grid item xs={12} md={6}><TagEditor label="Preferred industries" value={preferences.preferred_industries} onChange={(value) => updatePreferences('preferred_industries', value)} /></Grid>
              <Grid item xs={12} md={6}><TagEditor label="Excluded industries" value={preferences.excluded_industries} onChange={(value) => updatePreferences('excluded_industries', value)} /></Grid>
            </Grid>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Work mode</Typography>
            <FormGroup row>
              {['remote','hybrid','onsite'].map((mode) => (
                <FormControlLabel key={mode} control={<Checkbox checked={preferences.work_modes.includes(mode)} onChange={(event) => updatePreferences('work_modes', toggleOption(preferences.work_modes, mode, event.target.checked))} />} label={mode[0].toUpperCase() + mode.slice(1)} />
              ))}
            </FormGroup>
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Employment type</Typography>
            <FormGroup row>
              {['full-time','contract','part-time','internship'].map((type) => (
                <FormControlLabel key={type} control={<Checkbox checked={preferences.employment_types.includes(type)} onChange={(event) => updatePreferences('employment_types', toggleOption(preferences.employment_types, type, event.target.checked))} />} label={type} />
              ))}
            </FormGroup>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={4}><TextField select label="Salary currency" value={preferences.salary_currency} onChange={(event) => updatePreferences('salary_currency', event.target.value)} fullWidth>{['INR','USD','EUR','GBP','CAD','AUD'].map((currency) => <MenuItem key={currency} value={currency}>{currency}</MenuItem>)}</TextField></Grid>
              <Grid item xs={12} sm={4}><TextField label="Minimum salary" type="number" value={preferences.salary_min ?? ''} onChange={(event) => updatePreferences('salary_min', event.target.value === '' ? null : Number(event.target.value))} fullWidth /></Grid>
              <Grid item xs={12} sm={4}><TextField label="Maximum salary" type="number" value={preferences.salary_max ?? ''} onChange={(event) => updatePreferences('salary_max', event.target.value === '' ? null : Number(event.target.value))} fullWidth /></Grid>
            </Grid>
          </Stack>
        )}

        {step === 3 && (
          <Stack spacing={1.5}>
            <Alert severity="info">
              Selecting a platform records a preference only. No account is connected, and all integrations remain disabled until separately verified.
            </Alert>
            {platforms.map((platform) => (
              <Paper key={platform.platform_id} variant="outlined" sx={{ px: 1.5, py: 0.5 }}>
                <FormControlLabel
                  control={<Checkbox
                    checked={preferences.preferred_platforms.includes(platform.platform_id)}
                    onChange={(event) => updatePreferences('preferred_platforms', toggleOption(
                      preferences.preferred_platforms, platform.platform_id, event.target.checked,
                    ))}
                  />}
                  label={<Box><Typography>{platform.name}</Typography><Typography variant="caption" color="text.secondary">{platform.platform_enabled ? platform.integration_status : 'Not available for connection or automation'}</Typography></Box>}
                />
              </Paper>
            ))}
          </Stack>
        )}

        {step === 4 && (
          <Stack spacing={3}>
            <Alert severity="warning">Automation stays paused after onboarding. This screen does not enable discovery, submission, workers, or scheduled jobs.</Alert>
            <Box>
              <Typography gutterBottom>Minimum match score: {preferences.minimum_match_score}%</Typography>
              <Slider value={preferences.minimum_match_score} min={50} max={100} step={1} onChange={(_, value) => updatePreferences('minimum_match_score', value as number)} />
            </Box>
            <TextField label="Daily application limit" type="number" value={preferences.daily_application_limit} onChange={(event) => updatePreferences('daily_application_limit', Number(event.target.value))} inputProps={{ min: 1, max: 100 }} fullWidth />
            <TextField label="Notice period" value={preferences.notice_period} onChange={(event) => updatePreferences('notice_period', event.target.value)} fullWidth />
            <TextField label="Timezone" value={preferences.timezone} onChange={(event) => updatePreferences('timezone', event.target.value)} fullWidth />
            <FormControlLabel control={<Checkbox checked={preferences.notification_preferences.email} onChange={(event) => updatePreferences('notification_preferences', { ...preferences.notification_preferences, email: event.target.checked })} />} label="Email notifications" />
            <FormControlLabel control={<Checkbox checked={preferences.notification_preferences.in_app} onChange={(event) => updatePreferences('notification_preferences', { ...preferences.notification_preferences, in_app: event.target.checked })} />} label="In-app notifications" />
          </Stack>
        )}

        {step === 5 && (
          <Stack spacing={2}>
            <Typography variant="h6" sx={{ fontWeight: 800 }}>Review your setup</Typography>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography><strong>Candidate:</strong> {profile.full_name || 'Not provided'}</Typography>
              <Typography><strong>Target roles:</strong> {preferences.preferred_job_titles.join(', ') || 'None'}</Typography>
              <Typography><strong>Locations:</strong> {preferences.preferred_locations.join(', ') || 'None'}</Typography>
              <Typography><strong>Skills:</strong> {profile.skills.join(', ') || 'None'}</Typography>
              <Typography><strong>Platforms:</strong> {preferences.preferred_platforms.map((id) => platforms.find((platform) => platform.platform_id === id)?.name || id).join(', ') || 'None'}</Typography>
              <Typography><strong>Resume:</strong> {resume?.file_name || 'Not uploaded'}</Typography>
            </Paper>
            <FormControlLabel
              control={<Checkbox checked={draft.dataProcessingConsent} disabled />}
              label="Data-processing consent is active for this saved Auto Apply profile."
            />
            <FormControlLabel
              control={<Checkbox checked={draft.automaticApplicationConsent} onChange={(event) => setDraft((current) => ({ ...current, automaticApplicationConsent: event.target.checked }))} />}
              label="I explicitly authorize automated application submission if the feature is separately enabled and the chosen platform supports it."
            />
            <Alert severity="info">
              Completing setup will not enable automation. You can revoke either consent later; live discovery, submission, and worker execution remain disabled.
            </Alert>
          </Stack>
        )}
      </Box>

      <Stack direction="row" justifyContent="space-between" sx={{ pt: 2, borderTop: 1, borderColor: 'divider' }}>
        <Stack direction="row" spacing={1}>
          <Button variant="text" disabled={saving} onClick={() => { void closeWizard(); }}>Close</Button>
          <Button variant="outlined" disabled={step === 0 || saving} onClick={() => setStep((current) => Math.max(0, current - 1))}>Back</Button>
        </Stack>
        <Button variant="contained" disabled={saving || resumeAction || platforms.length === 0} onClick={() => { void continueStep(); }}>
          {saving ? <CircularProgress size={20} color="inherit" /> : step === stepLabels.length - 1 ? 'Complete setup' : 'Save and continue'}
        </Button>
      </Stack>

      <Dialog open={confirmAction !== null} onClose={() => setConfirmAction(null)} maxWidth="sm" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>
          {confirmAction === 'profile' ? 'Import existing profile fields?'
            : confirmAction === 'resume' ? 'Import existing resume?'
              : 'Remove this Auto Apply resume?'}
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            {confirmAction === 'profile'
              ? 'Only selected contact, experience, skills, education, work history, and public profile-link fields are copied into the independent Auto Apply profile. The existing profile is read-only and unchanged.'
              : confirmAction === 'resume'
                ? 'The existing Jobpoyt resume will be copied into private Auto Apply storage. Only a Jobpoyt-owned PDF or DOCX file is accepted; no other URL is fetched.'
                : 'The private Auto Apply copy will be removed. Your existing Jobpoyt resume will not be changed.'}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmAction(null)} disabled={resumeAction}>Cancel</Button>
          <Button
            variant="contained"
            disabled={resumeAction}
            onClick={() => {
              if (confirmAction === 'profile') void importProfile();
              if (confirmAction === 'resume') void importResume();
              if (confirmAction === 'delete_resume') void removeResume();
            }}
          >
            {resumeAction ? <CircularProgress size={18} /> : 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};
