import { useEffect, useState, type FormEvent } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  CircularProgress,
  Container,
  CssBaseline,
  Grid,
  Paper,
  Stack,
  TextField,
  ThemeProvider,
  Typography,
  createTheme,
} from '@mui/material';
import { AutoAwesome, CheckCircleOutline, WorkOutline } from '@mui/icons-material';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import AutoApplyDashboard from './features/autoApply/pages/AutoApplyDashboard';
import { supabase } from './services/supabase';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Authentication request failed.';

const theme = createTheme({
  palette: {
    mode: 'light',
    primary: { main: '#5148e5', dark: '#4036c8', light: '#7770f0' },
    secondary: { main: '#0f8b8d' },
    background: { default: '#f6f7fb', paper: '#ffffff' },
    text: { primary: '#1b1d31', secondary: '#6d7085' },
    divider: '#e8eaf2',
  },
  shape: { borderRadius: 14 },
  typography: {
    fontFamily: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    h1: { fontWeight: 800, letterSpacing: '-0.045em' },
    h2: { fontWeight: 800, letterSpacing: '-0.04em' },
    h3: { fontWeight: 800, letterSpacing: '-0.035em' },
    h4: { fontWeight: 800, letterSpacing: '-0.03em' },
    h5: { fontWeight: 750, letterSpacing: '-0.02em' },
    h6: { fontWeight: 700, letterSpacing: '-0.01em' },
    button: { fontWeight: 700, textTransform: 'none' },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: { borderRadius: 11, minHeight: 42, boxShadow: 'none' },
        contained: { boxShadow: '0 6px 16px rgba(81, 72, 229, 0.16)' },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: { borderColor: '#e8eaf2', boxShadow: '0 8px 28px rgba(26, 31, 56, 0.035)' },
      },
    },
    MuiPaper: {
      styleOverrides: {
        outlined: { borderColor: '#e8eaf2' },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: { minHeight: 54, fontWeight: 650, textTransform: 'none' },
      },
    },
  },
});

type AuthPageProps = {
  session: Session | null;
  initialError: string;
};

const AuthPage = ({ session, initialError }: AuthPageProps) => {
  const navigate = useNavigate();
  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState(initialError);

  if (session) return <Navigate to="/" replace />;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (mode === 'sign-in') {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
        navigate('/', { replace: true });
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          navigate('/', { replace: true });
        } else {
          setMessage('Account created. Check your email to confirm it, then sign in.');
        }
      }
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', py: { xs: 3, md: 6 } }}>
      <Container maxWidth="lg">
        <Grid container spacing={{ xs: 3, md: 8 }} alignItems="center" justifyContent="center">
          <Grid item xs={12} md={6}>
            <Stack spacing={{ xs: 2.5, md: 4 }} sx={{ maxWidth: 540, mx: 'auto' }}>
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Avatar sx={{
                  width: 46,
                  height: 46,
                  borderRadius: 3,
                  color: '#fff',
                  background: 'linear-gradient(145deg, #6258f2, #3930b9)',
                  boxShadow: '0 8px 20px rgba(81,72,229,.24)',
                }}>
                  <AutoAwesome />
                </Avatar>
                <Box>
                  <Typography variant="subtitle1" sx={{ fontWeight: 850, lineHeight: 1.2 }}>Jobpoyt</Typography>
                  <Typography variant="caption" color="text.secondary">AUTO APPLY</Typography>
                </Box>
              </Stack>
              <Box>
                <Typography
                  variant="h2"
                  sx={{ fontSize: { xs: '2.15rem', md: '3.45rem' }, lineHeight: 1.06, maxWidth: 520 }}
                >
                  Your next role starts with a better search.
                </Typography>
                <Typography color="text.secondary" sx={{ mt: 2, maxWidth: 460, fontSize: { md: '1.05rem' }, lineHeight: 1.75 }}>
                  Keep promising roles, see why they match, and stay on top of every application — all in one place.
                </Typography>
              </Box>
              <Stack spacing={1.5}>
                {[
                  'Discover roles matched to your experience',
                  'Track applications and follow-up actions',
                  'You stay in control of every submission',
                ].map((feature) => (
                  <Stack key={feature} direction="row" spacing={1.25} alignItems="center">
                    <CheckCircleOutline sx={{ color: 'secondary.main', fontSize: 21 }} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{feature}</Typography>
                  </Stack>
                ))}
              </Stack>
              <Box sx={{
                display: { xs: 'none', md: 'flex' },
                alignItems: 'center',
                gap: 1.5,
                p: 2,
                borderRadius: 3,
                bgcolor: 'rgba(81,72,229,.055)',
                border: '1px solid rgba(81,72,229,.09)',
              }}>
                <WorkOutline sx={{ color: 'primary.main' }} />
                <Typography variant="body2" color="text.secondary">
                  Thoughtful job discovery. Clear progress. No surprise applications.
                </Typography>
              </Box>
            </Stack>
          </Grid>
          <Grid item xs={12} md={6}>
            <Paper
              variant="outlined"
              sx={{
                maxWidth: 480,
                mx: 'auto',
                p: { xs: 2.5, sm: 4 },
                borderRadius: 4,
                boxShadow: '0 24px 70px rgba(26,31,56,.09)',
              }}
            >
              <Stack spacing={2.5} component="form" onSubmit={submit}>
                <Box>
                  <Typography variant="h5">
                    {mode === 'sign-in' ? 'Welcome back' : 'Create your account'}
                  </Typography>
                  <Typography color="text.secondary" variant="body2" sx={{ mt: 0.75 }}>
                    {mode === 'sign-in'
                      ? 'Sign in to pick up where you left off.'
                      : 'Get started with your Auto Apply workspace.'}
                  </Typography>
                </Box>
                {error && <Alert severity="error">{error}</Alert>}
                {message && <Alert severity="info">{message}</Alert>}
                <TextField
                  label="Email address"
                  type="email"
                  autoComplete="email"
                  required
                  fullWidth
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
                <TextField
                  label="Password"
                  type="password"
                  autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                  required
                  fullWidth
                  inputProps={{ minLength: 8 }}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <Button type="submit" variant="contained" size="large" disabled={busy} fullWidth>
                  {busy
                    ? <CircularProgress size={22} color="inherit" />
                    : mode === 'sign-in' ? 'Sign in' : 'Create account'}
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setMode((current) => current === 'sign-in' ? 'sign-up' : 'sign-in');
                    setError('');
                    setMessage('');
                  }}
                >
                  {mode === 'sign-in' ? 'New to Jobpoyt? Create an account' : 'Already have an account? Sign in'}
                </Button>
                <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center', lineHeight: 1.6 }}>
                  Dashboard access requires an eligible candidate profile and premium subscription.
                </Typography>
              </Stack>
            </Paper>
          </Grid>
        </Grid>
      </Container>
    </Box>
  );
};

const App = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    let active = true;
    let authEventReceived = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      authEventReceived = true;
      setSession(nextSession);
      setLoading(false);
    });

    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setAuthError(error.message);
      if (!authEventReceived) setSession(data.session);
      setLoading(false);
    }).catch((error: unknown) => {
      if (!active) return;
      setAuthError(errorText(error));
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  };

  if (loading) {
    return (
      <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', gap: 2 }}>
        <Stack spacing={1.5} alignItems="center">
          <Avatar sx={{ width: 48, height: 48, bgcolor: 'primary.main', borderRadius: 3 }}><AutoAwesome /></Avatar>
          <CircularProgress size={24} />
        </Stack>
      </Box>
    );
  }

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <BrowserRouter>
        <Routes>
          <Route
            path="/"
            element={session
              ? <AutoApplyDashboard userId={session.user.id} onSignOut={signOut} />
              : <Navigate to="/login" replace />}
          />
          <Route path="/login" element={<AuthPage session={session} initialError={authError} />} />
          <Route path="*" element={<Navigate to={session ? '/' : '/login'} replace />} />
        </Routes>
      </BrowserRouter>
    </ThemeProvider>
  );
};

export default App;
