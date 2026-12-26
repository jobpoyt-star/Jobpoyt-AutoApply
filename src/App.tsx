import { useEffect, useState, type FormEvent } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import AutoApplyDashboard from './features/autoApply/pages/AutoApplyDashboard';
import { supabase } from './services/supabase';

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Authentication request failed.';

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
    <Container maxWidth="sm" sx={{ py: { xs: 6, md: 12 } }}>
      <Paper variant="outlined" sx={{ p: { xs: 3, md: 5 }, borderRadius: 4 }}>
        <Stack spacing={2.5} component="form" onSubmit={submit}>
          <Box>
            <Typography variant="h4" fontWeight={800}>Jobpoyt Auto Apply</Typography>
            <Typography color="text.secondary" sx={{ mt: 1 }}>
              {mode === 'sign-in' ? 'Sign in to continue.' : 'Create an account on the Auto Apply project.'}
            </Typography>
          </Box>
          {error && <Alert severity="error">{error}</Alert>}
          {message && <Alert severity="info">{message}</Alert>}
          <TextField
            label="Email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <TextField
            label="Password"
            type="password"
            autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            required
            inputProps={{ minLength: 8 }}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
          <Button type="submit" variant="contained" size="large" disabled={busy}>
            {busy ? <CircularProgress size={22} color="inherit" /> : mode === 'sign-in' ? 'Sign in' : 'Create account'}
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
            {mode === 'sign-in' ? 'Create a new account' : 'Already have an account? Sign in'}
          </Button>
          <Typography variant="body2" color="text.secondary">
            Access requires an experienced candidate profile and an active eligible premium subscription.
          </Typography>
        </Stack>
      </Paper>
    </Container>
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
    return <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}><CircularProgress /></Box>;
  }

  return (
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
  );
};

export default App;
