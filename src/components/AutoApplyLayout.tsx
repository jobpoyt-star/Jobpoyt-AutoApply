import { useState, type PropsWithChildren } from 'react';
import { AppBar, Box, Button, Toolbar, Typography } from '@mui/material';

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
      <AppBar position="static" color="inherit" elevation={0} sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Toolbar sx={{ maxWidth: 1480, width: '100%', mx: 'auto' }}>
          <Typography variant="h6" component="div" sx={{ flexGrow: 1, fontWeight: 800 }}>
            Jobpoyt Auto Apply
          </Typography>
          <Button color="inherit" onClick={signOut}>Sign out</Button>
        </Toolbar>
      </AppBar>
      {signOutError && (
        <Typography role="alert" color="error" sx={{ px: 3, pt: 2, textAlign: 'center' }}>
          {signOutError}
        </Typography>
      )}
      <Box component="main">{children}</Box>
    </Box>
  );
};
