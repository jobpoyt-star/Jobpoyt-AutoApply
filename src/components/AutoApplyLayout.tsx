import { useState, type PropsWithChildren } from 'react';
import { AppBar, Avatar, Box, Button, Stack, Toolbar, Typography } from '@mui/material';
import { AutoAwesome, Logout } from '@mui/icons-material';

type AutoApplyLayoutProps = PropsWithChildren<{
  onSignOut: () => Promise<void>;
}>;

export const AutoApplyLayout = ({ children, onSignOut }: AutoApplyLayoutProps) => {
  const [signOutError, setSignOutError] = useState('');

  const signOut = async () => {
    setSignOutError('');
    try {
      await onSignOut();
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : 'Unable to sign out.');
    }
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar
        position="sticky"
        color="inherit"
        elevation={0}
        sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: 'rgba(255,255,255,.92)', backdropFilter: 'blur(14px)' }}
      >
        <Toolbar sx={{ maxWidth: 1480, width: '100%', minHeight: { xs: 64, sm: 72 }, mx: 'auto', px: { xs: 2, md: 3 } }}>
          <Stack direction="row" spacing={1.25} alignItems="center" sx={{ flexGrow: 1 }}>
            <Avatar sx={{
              width: 38,
              height: 38,
              borderRadius: 2.5,
              color: '#fff',
              background: 'linear-gradient(145deg, #6258f2, #3930b9)',
            }}>
              <AutoAwesome sx={{ fontSize: 20 }} />
            </Avatar>
            <Box>
              <Typography variant="subtitle1" component="div" sx={{ fontWeight: 850, lineHeight: 1.15 }}>
                Jobpoyt
              </Typography>
              <Typography variant="caption" color="text.secondary">AUTO APPLY</Typography>
            </Box>
          </Stack>
          <Button color="inherit" onClick={signOut} startIcon={<Logout />} sx={{ color: 'text.secondary' }}>
            Sign out
          </Button>
        </Toolbar>
      </AppBar>
      {signOutError && (
        <Typography role="alert" color="error" sx={{ maxWidth: 1480, mx: 'auto', px: 3, pt: 2 }}>
          {signOutError}
        </Typography>
      )}
      <Box component="main">{children}</Box>
    </Box>
  );
};
