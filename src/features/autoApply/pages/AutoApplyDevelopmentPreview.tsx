import React, { useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  Grid,
  InputLabel,
  MenuItem,
  Select,
  Slider,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import {
  Bookmark,
  BookmarkBorder,
  CheckCircleOutline,
  ErrorOutline,
  History,
  NotificationsNone,
  Tune,
  WorkOutline,
} from '@mui/icons-material';
import {
  canTransitionPreviewApplication,
  validatePreviewScreeningAnswers,
  type PreviewApplicationStatus,
} from '../developmentPreview';

type PreviewJob = {
  id: string;
  title: string;
  company: string;
  source: string;
  location: string;
  workMode: 'Remote' | 'Hybrid' | 'Onsite';
  experience: string;
  salary: string;
  published: string;
  score: number;
  requiredSkills: string[];
  missingSkills: string[];
  url: string;
};

type PreviewApplication = {
  id: string;
  jobId: string;
  status: PreviewApplicationStatus;
  history: string[];
};

type PreviewPendingAction = {
  id: string;
  applicationId: string;
  title: string;
  detail: string;
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED' | 'CANCELLED';
};

type PreviewNotification = {
  id: string;
  title: string;
  body: string;
  read: boolean;
};

const previewJobs: PreviewJob[] = [
  {
    id: 'preview-job-1',
    title: 'Senior Product Engineer',
    company: 'Northstar Labs',
    source: 'Greenhouse',
    location: 'Bengaluru, India',
    workMode: 'Hybrid',
    experience: '5–8 years',
    salary: '₹32–45 LPA',
    published: '2 days ago',
    score: 94,
    requiredSkills: ['React', 'TypeScript', 'Node.js'],
    missingSkills: [],
    url: 'https://careers.example.com/northstar/senior-product-engineer',
  },
  {
    id: 'preview-job-2',
    title: 'Staff Frontend Engineer',
    company: 'Riverbank Systems',
    source: 'Lever',
    location: 'Remote, India',
    workMode: 'Remote',
    experience: '7+ years',
    salary: '₹38–52 LPA',
    published: '1 day ago',
    score: 89,
    requiredSkills: ['React', 'TypeScript', 'Accessibility'],
    missingSkills: ['Accessibility'],
    url: 'https://jobs.example.com/riverbank/staff-frontend-engineer',
  },
  {
    id: 'preview-job-3',
    title: 'Engineering Manager',
    company: 'Pinecone Health',
    source: 'Ashby',
    location: 'Hyderabad, India',
    workMode: 'Hybrid',
    experience: '8–12 years',
    salary: '₹42–58 LPA',
    published: '4 days ago',
    score: 87,
    requiredSkills: ['People leadership', 'System design', 'TypeScript'],
    missingSkills: [],
    url: 'https://jobs.example.com/pinecone/engineering-manager',
  },
  {
    id: 'preview-job-4',
    title: 'Senior Platform Developer',
    company: 'Cedar Cloud',
    source: 'Adzuna',
    location: 'Pune, India',
    workMode: 'Onsite',
    experience: '5–9 years',
    salary: 'Not provided',
    published: '6 days ago',
    score: 82,
    requiredSkills: ['Node.js', 'PostgreSQL', 'AWS'],
    missingSkills: ['AWS'],
    url: 'https://jobs.example.com/cedar/platform-developer',
  },
];

const sections = [
  'Overview',
  'Matched Jobs',
  'Applied Jobs',
  'Pending Actions',
  'Saved Jobs',
  'Failed Applications',
  'Connected Platforms',
  'Activity Logs',
  'Notifications',
  'Settings',
] as const;

const statusTransitions: PreviewApplicationStatus[] = [
  'CANDIDATE_REPORTED_APPLIED',
  'INTERVIEWING',
  'OFFER_RECEIVED',
  'REJECTED',
  'WITHDRAWN',
];

const initialApplications: PreviewApplication[] = [
  {
    id: 'preview-application-1',
    jobId: 'preview-job-1',
    status: 'CANDIDATE_REPORTED_APPLIED',
    history: ['Candidate reported applying manually'],
  },
  {
    id: 'preview-application-2',
    jobId: 'preview-job-4',
    status: 'MANUAL_APPLY_REQUIRED',
    history: ['Matched job added to the manual-apply preview'],
  },
  {
    id: 'preview-application-3',
    jobId: 'preview-job-3',
    status: 'INTERVIEWING',
    history: ['Candidate reported an interview invitation'],
  },
];

const initialActions: PreviewPendingAction[] = [
  {
    id: 'preview-action-1',
    applicationId: 'preview-application-2',
    title: 'Confirm application status',
    detail: 'Tell the preview whether you applied on the external site.',
    status: 'OPEN',
  },
];

const initialNotifications: PreviewNotification[] = [
  {
    id: 'preview-notification-1',
    title: 'A new strong match is available',
    body: 'Senior Product Engineer at Northstar Labs scored 94%.',
    read: false,
  },
  {
    id: 'preview-notification-2',
    title: 'Manual follow-up needed',
    body: 'Review the pending action for Cedar Cloud.',
    read: false,
  },
];

const platformNames = ['Adzuna', 'Greenhouse', 'Lever', 'Ashby', 'LinkedIn', 'Naukri', 'Indeed', 'Shine', 'Glassdoor', 'foundit', 'Wellfound'];

const makePreviewId = (kind: string) => `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const formatStatus = (value: string) => value.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());

export const AutoApplyDevelopmentPreview: React.FC = () => {
  const [section, setSection] = useState<(typeof sections)[number]>('Overview');
  const [savedJobIds, setSavedJobIds] = useState<string[]>(['preview-job-3']);
  const [applications, setApplications] = useState(initialApplications);
  const [pendingActions, setPendingActions] = useState(initialActions);
  const [notifications, setNotifications] = useState(initialNotifications);
  const [activities, setActivities] = useState([
    'Preview opened with synthetic-only fixtures',
    'A candidate-reported application is shown for demonstration',
  ]);
  const [minimumScore, setMinimumScore] = useState(85);
  const [dailyLimit, setDailyLimit] = useState(5);
  const [excludedCompanies, setExcludedCompanies] = useState(['Example Staffing']);
  const [newExcludedCompany, setNewExcludedCompany] = useState('');
  const [search, setSearch] = useState('');
  const [selectedSource, setSelectedSource] = useState('All sources');
  const [notice, setNotice] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [screeningAnswer, setScreeningAnswer] = useState('');
  const [saveReusableAnswer, setSaveReusableAnswer] = useState(false);
  const [reusableAnswer, setReusableAnswer] = useState('');
  const [simulatedConnections, setSimulatedConnections] = useState<string[]>([]);
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);

  const addActivity = (message: string) => {
    setActivities((current) => [`${new Date().toLocaleString()} — ${message}`, ...current]);
  };

  const selectedJob = previewJobs.find((job) => job.id === selectedJobId) ?? null;
  const filteredJobs = useMemo(() => previewJobs.filter((job) =>
    job.score >= minimumScore
      && !excludedCompanies.some((company) => company.toLowerCase() === job.company.toLowerCase())
      && (selectedSource === 'All sources' || job.source === selectedSource)
      && `${job.title} ${job.company} ${job.location} ${job.requiredSkills.join(' ')}`
        .toLowerCase()
        .includes(search.toLowerCase().trim())), [minimumScore, excludedCompanies, selectedSource, search]);
  const savedJobs = previewJobs.filter((job) => savedJobIds.includes(job.id));
  const openActions = pendingActions.filter((action) => action.status === 'OPEN');
  const unreadNotifications = notifications.filter((notification) => !notification.read).length;
  const matchedJobs = filteredJobs;

  const toggleSaved = (job: PreviewJob) => {
    const currentlySaved = savedJobIds.includes(job.id);
    setSavedJobIds((current) => currentlySaved
      ? current.filter((id) => id !== job.id)
      : [...current, job.id]);
    addActivity(`${currentlySaved ? 'Removed' : 'Saved'} ${job.title} at ${job.company} (preview only)`);
    setNotice(currentlySaved ? 'Removed from preview Saved Jobs.' : 'Saved in this preview session only.');
  };

  const beginManualApply = (job: PreviewJob) => {
    if (applications.some((application) => application.jobId === job.id)) {
      setNotice('A preview application already exists for this job.');
      return;
    }
    setSelectedJobId(job.id);
    setScreeningAnswer(reusableAnswer);
    setSaveReusableAnswer(false);
  };

  const submitManualApplyPreview = () => {
    if (!selectedJob || !validatePreviewScreeningAnswers({ notice_period: screeningAnswer }, ['notice_period'])) {
      setNotice('Enter your own answer to the required screening question before continuing.');
      return;
    }
    const applicationId = makePreviewId('preview-application');
    setApplications((current) => [{
      id: applicationId,
      jobId: selectedJob.id,
      status: 'MANUAL_APPLY_REQUIRED',
      history: ['Candidate completed the preview screening question', 'Manual application follow-up is pending'],
    }, ...current]);
    setPendingActions((current) => [{
      id: makePreviewId('preview-action'),
      applicationId,
      title: 'Confirm application status',
      detail: `After applying externally to ${selectedJob.company}, report the status here.`,
      status: 'OPEN',
    }, ...current]);
    if (saveReusableAnswer) setReusableAnswer(screeningAnswer.trim());
    addActivity(`Started manual-apply workflow for ${selectedJob.title} (preview only)`);
    setSelectedJobId(null);
    setSection('Applied Jobs');
    setNotice('Preview workflow started. No external application was submitted.');
  };

  const transitionApplication = (applicationId: string, nextStatus: PreviewApplicationStatus) => {
    const application = applications.find((item) => item.id === applicationId);
    if (!application || !canTransitionPreviewApplication(application.status, nextStatus)) {
      setNotice('That status change is not allowed in the preview workflow.');
      return;
    }
    setApplications((current) => current.map((application) => {
      if (application.id !== applicationId || !canTransitionPreviewApplication(application.status, nextStatus)) {
        return application;
      }
      return {
        ...application,
        status: nextStatus,
        history: [...application.history, `Candidate updated status to ${formatStatus(nextStatus)}`],
      };
    }));
    addActivity(`Updated application status to ${formatStatus(nextStatus)} (preview only)`);
    setPendingActions((current) => current.map((action) =>
      action.applicationId === applicationId && action.status === 'OPEN'
        ? { ...action, status: 'RESOLVED' }
        : action));
    setNotice('Status updated in memory for this preview session.');
  };

  const resolvePendingAction = (action: PreviewPendingAction, status: 'RESOLVED' | 'DISMISSED' | 'CANCELLED') => {
    if (status === 'RESOLVED') {
      const application = applications.find((item) => item.id === action.applicationId);
      if (application?.status === 'MANUAL_APPLY_REQUIRED') {
        transitionApplication(action.applicationId, 'CANDIDATE_REPORTED_APPLIED');
      } else {
        setPendingActions((current) => current.map((item) => item.id === action.id ? { ...item, status } : item));
        addActivity('Resolved a preview follow-up action');
        setNotice('Resolved in this preview session only.');
      }
    } else {
      setPendingActions((current) => current.map((item) => item.id === action.id ? { ...item, status } : item));
      if (status === 'CANCELLED') transitionApplication(action.applicationId, 'WITHDRAWN');
      addActivity(`${formatStatus(status)} pending action (preview only)`);
      setNotice(`${formatStatus(status)} in this preview session only.`);
    }
  };

  const addCompanyExclusion = () => {
    const company = newExcludedCompany.trim();
    if (!company || excludedCompanies.some((item) => item.toLowerCase() === company.toLowerCase())) return;
    setExcludedCompanies((current) => [...current, company]);
    setNewExcludedCompany('');
    addActivity(`Added ${company} to preview company exclusions`);
  };

  const toggleSimulatedConnection = (name: string) => {
    const connected = simulatedConnections.includes(name);
    setSimulatedConnections((current) => connected
      ? current.filter((item) => item !== name)
      : [...current, name]);
    addActivity(`${connected ? 'Removed' : 'Simulated'} ${name} connection (preview only)`);
  };

  const renderJobCard = (job: PreviewJob, allowManualApply = true) => {
    const isSaved = savedJobIds.includes(job.id);
    return (
      <Grid item xs={12} md={6} key={job.id}>
        <Card variant="outlined" sx={{ height: '100%', borderRadius: 3 }}>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" spacing={2} alignItems="flex-start">
              <Box>
                <Typography variant="h6" fontWeight={700}>{job.title}</Typography>
                <Typography color="text.secondary">{job.company} · {job.source}</Typography>
              </Box>
              <Chip color={job.score >= 90 ? 'success' : 'primary'} label={`${job.score}% match`} />
            </Stack>
            <Stack direction="row" gap={1} flexWrap="wrap" sx={{ my: 2 }}>
              <Chip size="small" label={job.location} />
              <Chip size="small" label={job.workMode} />
              <Chip size="small" label={job.experience} />
              <Chip size="small" label={job.salary} />
              <Chip size="small" color="info" variant="outlined" label="Synthetic fixture" />
            </Stack>
            <Typography variant="body2" sx={{ mb: 1 }}>
              <strong>Why it matched:</strong> Strong overlap with the synthetic profile’s role, skills, and preferred work mode.
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Required skills: {job.requiredSkills.join(', ')}
            </Typography>
            <Typography variant="body2" color={job.missingSkills.length ? 'warning.main' : 'success.main'} sx={{ mt: 0.5 }}>
              {job.missingSkills.length ? `Missing skills: ${job.missingSkills.join(', ')}` : 'Mandatory eligibility met in fixture'}
            </Typography>
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 1 }}>
              Published {job.published} · availability: fixture only
            </Typography>
          </CardContent>
          <CardActions sx={{ px: 2, pb: 2 }}>
            <Button
              size="small"
              startIcon={isSaved ? <Bookmark /> : <BookmarkBorder />}
              onClick={() => toggleSaved(job)}
            >
              {isSaved ? 'Remove saved' : 'Save job'}
            </Button>
            {allowManualApply && (
              <Button size="small" variant="contained" onClick={() => beginManualApply(job)}>
                Manual apply preview
              </Button>
            )}
          </CardActions>
        </Card>
      </Grid>
    );
  };

  const renderApplication = (application: PreviewApplication) => {
    const job = previewJobs.find((item) => item.id === application.jobId);
    if (!job) return null;
    const availableTransitions = statusTransitions.filter((status) =>
      canTransitionPreviewApplication(application.status, status));
    return (
      <Grid item xs={12} md={6} key={application.id}>
        <Card variant="outlined" sx={{ height: '100%', borderRadius: 3 }}>
          <CardContent>
            <Stack direction="row" justifyContent="space-between" gap={2}>
              <Box>
                <Typography variant="h6" fontWeight={700}>{job.title}</Typography>
                <Typography color="text.secondary">{job.company} · {job.source}</Typography>
              </Box>
              <Chip label={formatStatus(application.status)} color={application.status === 'REJECTED' ? 'default' : 'primary'} />
            </Stack>
            <Typography variant="body2" sx={{ mt: 2 }}>Platform board: {job.source}</Typography>
            <Typography variant="subtitle2" sx={{ mt: 1 }}>Status history</Typography>
            {application.history.map((entry, index) => (
              <Typography variant="body2" color="text.secondary" key={`${application.id}-${index}`}>• {entry}</Typography>
            ))}
          </CardContent>
          {availableTransitions.length > 0 && (
            <CardActions sx={{ px: 2, pb: 2 }}>
              <FormControl size="small" fullWidth>
                <InputLabel id={`preview-status-${application.id}`}>Update status</InputLabel>
                <Select
                  labelId={`preview-status-${application.id}`}
                  label="Update status"
                  value=""
                  onChange={(event) => transitionApplication(application.id, event.target.value as PreviewApplicationStatus)}
                >
                  {availableTransitions.map((status) => (
                    <MenuItem value={status} key={status}>{formatStatus(status)}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </CardActions>
          )}
        </Card>
      </Grid>
    );
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default', py: { xs: 2, md: 4 } }}>
      <Box sx={{ width: 'min(1200px, calc(100% - 32px))', mx: 'auto' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ xs: 'stretch', sm: 'center' }} gap={2} sx={{ mb: 2 }}>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Avatar sx={{ bgcolor: 'primary.main' }}><WorkOutline /></Avatar>
            <Box>
              <Typography variant="h4" fontWeight={800}>AI Auto Apply</Typography>
              <Typography color="text.secondary">Candidate dashboard</Typography>
            </Box>
          </Stack>
          <Chip color="warning" variant="filled" label="DEVELOPMENT PREVIEW" />
        </Stack>

        <Alert severity="warning" sx={{ mb: 2 }}>
          Synthetic fixtures only. Preview state stays in memory; no candidate records, resumes, provider calls, application submissions, or Supabase writes are used.
        </Alert>
        {notice && (
          <Alert severity="info" onClose={() => setNotice('')} sx={{ mb: 2 }}>
            {notice}
          </Alert>
        )}

        <Card variant="outlined" sx={{ borderRadius: 3, mb: 3 }}>
          <Tabs
            value={section}
            onChange={(_, value: (typeof sections)[number]) => setSection(value)}
            variant="scrollable"
            scrollButtons="auto"
            aria-label="Auto Apply preview sections"
          >
            {sections.map((name) => <Tab key={name} value={name} label={name} />)}
          </Tabs>
        </Card>

        {section === 'Overview' && (
          <Stack spacing={3}>
            <Typography variant="h5" fontWeight={700}>Welcome, Alex (synthetic candidate)</Typography>
            <Grid container spacing={2}>
              {[
                ['Matched jobs', matchedJobs.length, 'Strong deterministic matches'],
                ['Tracked applications', applications.length, 'Candidate-reported demo data'],
                ['Pending actions', openActions.length, 'Resolve locally in this preview'],
                ['Saved jobs', savedJobs.length, 'Memory-only saved state'],
              ].map(([label, value, detail]) => (
                <Grid item xs={12} sm={6} md={3} key={label}>
                  <Card variant="outlined" sx={{ borderRadius: 3 }}>
                    <CardContent>
                      <Typography color="text.secondary">{label}</Typography>
                      <Typography variant="h3" fontWeight={800}>{value}</Typography>
                      <Typography variant="caption" color="text.secondary">{detail}</Typography>
                    </CardContent>
                  </Card>
                </Grid>
              ))}
            </Grid>
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent>
                <Typography variant="h6" fontWeight={700} gutterBottom>Recommended next steps</Typography>
                <Stack spacing={1}>
                  <Button sx={{ justifyContent: 'flex-start' }} onClick={() => setSection('Matched Jobs')}>Review synthetic matched jobs</Button>
                  <Button sx={{ justifyContent: 'flex-start' }} onClick={() => setSection('Pending Actions')}>Resolve candidate follow-up actions</Button>
                  <Button sx={{ justifyContent: 'flex-start' }} onClick={() => setSection('Settings')}>Adjust preview matching preferences</Button>
                </Stack>
              </CardContent>
            </Card>
          </Stack>
        )}

        {section === 'Matched Jobs' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Matched Jobs</Typography>
            <Alert severity="info">Deterministic preview matches only. Score and explanations use synthetic fixture data.</Alert>
            <Stack direction={{ xs: 'column', md: 'row' }} gap={2}>
              <TextField fullWidth label="Search title, company, skill, or location" value={search} onChange={(event) => setSearch(event.target.value)} />
              <FormControl sx={{ minWidth: 200 }}>
                <InputLabel id="preview-source-label">Source</InputLabel>
                <Select labelId="preview-source-label" label="Source" value={selectedSource} onChange={(event) => setSelectedSource(event.target.value)}>
                  {['All sources', ...new Set(previewJobs.map((job) => job.source))].map((source) => <MenuItem key={source} value={source}>{source}</MenuItem>)}
                </Select>
              </FormControl>
            </Stack>
            <Typography>Minimum match: {minimumScore}%</Typography>
            <Slider value={minimumScore} min={50} max={100} step={1} onChange={(_, value) => setMinimumScore(value as number)} aria-label="Preview minimum match score" />
            <Grid container spacing={2}>{matchedJobs.map((job) => renderJobCard(job))}</Grid>
            {matchedJobs.length === 0 && <Alert severity="info">No synthetic jobs match the current preview filters.</Alert>}
          </Stack>
        )}

        {section === 'Applied Jobs' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Applied Jobs</Typography>
            <Alert severity="info">This board contains synthetic, candidate-reported examples. Status changes are not persisted to a server.</Alert>
            <Grid container spacing={2}>{applications.map(renderApplication)}</Grid>
            {applications.length === 0 && <Alert severity="info">No preview applications yet. Start from Matched Jobs.</Alert>}
          </Stack>
        )}

        {section === 'Pending Actions' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Pending Actions</Typography>
            {pendingActions.map((action) => {
              const application = applications.find((item) => item.id === action.applicationId);
              const job = previewJobs.find((item) => item.id === application?.jobId);
              return (
                <Card variant="outlined" key={action.id} sx={{ borderRadius: 3 }}>
                  <CardContent>
                    <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" gap={2}>
                      <Box>
                        <Typography variant="h6">{action.title}</Typography>
                        <Typography color="text.secondary">{job?.company ?? 'Synthetic company'} · {action.detail}</Typography>
                      </Box>
                      <Chip label={formatStatus(action.status)} color={action.status === 'OPEN' ? 'warning' : 'default'} />
                    </Stack>
                  </CardContent>
                  {action.status === 'OPEN' && (
                    <CardActions sx={{ px: 2, pb: 2 }}>
                      <Button variant="contained" onClick={() => resolvePendingAction(action, 'RESOLVED')}>I applied externally</Button>
                      <Button onClick={() => resolvePendingAction(action, 'DISMISSED')}>Dismiss</Button>
                      <Button color="error" onClick={() => resolvePendingAction(action, 'CANCELLED')}>Cancel</Button>
                    </CardActions>
                  )}
                </Card>
              );
            })}
            {pendingActions.length === 0 && <Alert severity="success">No preview actions remain.</Alert>}
          </Stack>
        )}

        {section === 'Saved Jobs' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Saved Jobs</Typography>
            <Alert severity="info">Saved and removed listings exist only in this browser session.</Alert>
            <Grid container spacing={2}>{savedJobs.map((job) => renderJobCard(job, false))}</Grid>
            {savedJobs.length === 0 && <Alert severity="info">No preview jobs saved. Save one from Matched Jobs.</Alert>}
          </Stack>
        )}

        {section === 'Failed Applications' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Failed Applications</Typography>
            <Alert severity="warning">Synthetic failure example. The preview does not retry or submit an application.</Alert>
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  <ErrorOutline color="warning" />
                  <Box>
                    <Typography variant="h6">Senior Platform Developer · Cedar Cloud</Typography>
                    <Typography color="text.secondary">Fixture: provider authorization is not enabled. No submission was attempted.</Typography>
                  </Box>
                </Stack>
              </CardContent>
              <CardActions sx={{ px: 2, pb: 2 }}>
                <Button onClick={() => {
                  setPendingActions((current) => [{
                    id: makePreviewId('preview-action'),
                    applicationId: 'preview-application-3',
                    title: 'Review synthetic failure',
                    detail: 'This is a local fixture; no real application was created.',
                    status: 'OPEN',
                  }, ...current]);
                  addActivity('Created a synthetic follow-up action for the fixture failure');
                  setNotice('Synthetic follow-up added to Pending Actions.');
                }}>Create follow-up action</Button>
              </CardActions>
            </Card>
          </Stack>
        )}

        {section === 'Connected Platforms' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Connected Platforms</Typography>
            <Alert severity="warning">Connections below are illustrative. No credentials, account access, authorization, or provider requests are used.</Alert>
            <Grid container spacing={2}>
              {platformNames.map((name) => {
                const connected = simulatedConnections.includes(name);
                const discovery = ['Greenhouse', 'Lever', 'Ashby', 'Adzuna'].includes(name);
                return (
                  <Grid item xs={12} sm={6} md={4} key={name}>
                    <Card variant="outlined" sx={{ borderRadius: 3 }}>
                      <CardContent>
                        <Stack direction="row" justifyContent="space-between" alignItems="center">
                          <Typography fontWeight={700}>{name}</Typography>
                          <Chip size="small" label={connected ? 'Simulated only' : discovery ? 'Disabled' : 'Manual only'} color={connected ? 'info' : 'default'} />
                        </Stack>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                          {discovery ? 'Documented discovery adapter; live use requires provider approval and credentials.' : 'No authorized discovery or submission integration is installed.'}
                        </Typography>
                      </CardContent>
                      <CardActions sx={{ px: 2, pb: 2 }}>
                        <Button size="small" onClick={() => toggleSimulatedConnection(name)}>
                          {connected ? 'Clear simulation' : 'Simulate status'}
                        </Button>
                      </CardActions>
                    </Card>
                  </Grid>
                );
              })}
            </Grid>
          </Stack>
        )}

        {section === 'Activity Logs' && (
          <Stack spacing={2}>
            <Typography variant="h5" fontWeight={700}>Activity Logs</Typography>
            <Alert severity="info">Only interactions made in this preview session are shown.</Alert>
            {activities.map((activity, index) => (
              <Card variant="outlined" key={`${index}-${activity}`} sx={{ borderRadius: 2 }}>
                <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <History color="action" fontSize="small" />
                    <Typography variant="body2">{activity}</Typography>
                  </Stack>
                </CardContent>
              </Card>
            ))}
          </Stack>
        )}

        {section === 'Notifications' && (
          <Stack spacing={2}>
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Typography variant="h5" fontWeight={700}>Notifications</Typography>
              <Button onClick={() => setNotifications((current) => current.map((item) => ({ ...item, read: true })))}>Mark all read</Button>
            </Stack>
            {notifications.map((notification) => (
              <Card variant="outlined" key={notification.id} sx={{ borderRadius: 3, opacity: notification.read ? 0.65 : 1 }}>
                <CardContent>
                  <Stack direction="row" spacing={2} alignItems="flex-start">
                    <NotificationsNone color={notification.read ? 'disabled' : 'primary'} />
                    <Box>
                      <Typography fontWeight={700}>{notification.title}</Typography>
                      <Typography color="text.secondary">{notification.body}</Typography>
                      <Chip size="small" sx={{ mt: 1 }} label={notification.read ? 'Read' : 'Unread'} />
                    </Box>
                  </Stack>
                </CardContent>
                {!notification.read && (
                  <CardActions sx={{ px: 2, pb: 2 }}>
                    <Button onClick={() => setNotifications((current) => current.map((item) =>
                      item.id === notification.id ? { ...item, read: true } : item))}>Mark read</Button>
                  </CardActions>
                )}
              </Card>
            ))}
            {unreadNotifications === 0 && <Alert severity="success">All preview notifications are read.</Alert>}
          </Stack>
        )}

        {section === 'Settings' && (
          <Stack spacing={3}>
            <Typography variant="h5" fontWeight={700}>Settings</Typography>
            <Alert severity="warning">Preferences are temporary UI state. Discovery and automatic application remain disabled.</Alert>
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 2 }}>
                  <Tune color="primary" />
                  <Typography variant="h6">Matching preferences</Typography>
                </Stack>
                <Typography>Minimum match score: {minimumScore}%</Typography>
                <Slider value={minimumScore} min={50} max={100} onChange={(_, value) => setMinimumScore(value as number)} aria-label="Preview settings minimum match score" />
                <Typography>Daily application limit preference: {dailyLimit}</Typography>
                <Slider value={dailyLimit} min={1} max={20} step={1} onChange={(_, value) => setDailyLimit(value as number)} aria-label="Preview daily application limit" />
                <FormControlLabel
                  control={<Switch checked={notificationsEnabled} onChange={(event) => setNotificationsEnabled(event.target.checked)} />}
                  label={`Preview notifications ${notificationsEnabled ? 'on' : 'off'}`}
                />
              </CardContent>
            </Card>
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent>
                <Typography variant="h6" fontWeight={700} gutterBottom>Company exclusions</Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} gap={1}>
                  <TextField fullWidth label="Company name" value={newExcludedCompany} onChange={(event) => setNewExcludedCompany(event.target.value)} />
                  <Button variant="contained" onClick={addCompanyExclusion}>Add</Button>
                </Stack>
                <Stack direction="row" gap={1} flexWrap="wrap" sx={{ mt: 2 }}>
                  {excludedCompanies.map((company) => (
                    <Chip key={company} label={company} onDelete={() => setExcludedCompanies((current) => current.filter((item) => item !== company))} />
                  ))}
                </Stack>
              </CardContent>
            </Card>
            <Card variant="outlined" sx={{ borderRadius: 3 }}>
              <CardContent>
                <Stack direction="row" spacing={1} alignItems="center">
                  <CheckCircleOutline color="success" />
                  <Typography fontWeight={700}>Safety status</Typography>
                </Stack>
                <Typography color="text.secondary" sx={{ mt: 1 }}>
                  No live discovery, background worker, provider authorization, or automatic submission is enabled by this preview.
                </Typography>
              </CardContent>
            </Card>
          </Stack>
        )}
      </Box>

      <Dialog open={Boolean(selectedJob)} onClose={() => setSelectedJobId(null)} fullWidth maxWidth="sm">
        <DialogTitle>Manual application preview</DialogTitle>
        <DialogContent>
          {selectedJob && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <Alert severity="info">
                {selectedJob.company} is a synthetic fixture. This workflow will not open the placeholder external link or submit an application.
              </Alert>
              <Typography fontWeight={700}>{selectedJob.title}</Typography>
              <TextField
                label="Screening question: What is your notice period?"
                value={screeningAnswer}
                onChange={(event) => setScreeningAnswer(event.target.value)}
                required
                multiline
                minRows={2}
                inputProps={{ maxLength: 2000 }}
                helperText="Enter your own answer. The preview will not generate qualifications or screening responses."
              />
              <FormControlLabel
                control={<Switch checked={saveReusableAnswer} onChange={(event) => setSaveReusableAnswer(event.target.checked)} />}
                label="Save this answer for reuse in this preview session"
              />
              {reusableAnswer && <Typography variant="caption" color="text.secondary">A candidate-approved preview answer is available to prefill.</Typography>}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelectedJobId(null)}>Cancel</Button>
          <Button variant="contained" onClick={submitManualApplyPreview}>Continue in preview</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default AutoApplyDevelopmentPreview;
