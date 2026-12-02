import { ClerkProvider } from '@clerk/react';
import type { ComponentProps, PropsWithChildren } from 'react';

type ClerkProps = ComponentProps<typeof ClerkProvider>;

const HOVER = { '&:hover': { backgroundColor: '#F5F2EC' } };

const INPUT = {
  boxShadow: '0 0 0 1px #6b7280',
  '&[data-variant="default"], &[data-variant="default"]:hover': { boxShadow: '0 0 0 1px #6b7280' },
  '&[data-variant="default"]:focus-within, &[data-variant="default"][data-focus-within="true"]': {
    boxShadow: '0 0 0 1px #173b31, 0 0 0 4px rgba(23, 59, 49, 0.25)',
  },
};

const appearance = {
  options: {
    logoImageUrl: '/favicon.svg',
    socialButtonsVariant: 'blockButton',
    unsafe_disableDevelopmentModeWarnings: true,
  },
  variables: {
    colorPrimary: '#173b31',
    colorPrimaryForeground: '#ffffff',
    colorForeground: '#111827',
    colorMutedForeground: '#6b7280',
    colorBackground: '#ffffff',
    colorInput: '#ffffff',
    colorInputForeground: '#111827',
    colorBorder: '#dedad2',
    colorModalBackdrop: 'rgba(23, 59, 49, 0.25)',
    borderRadius: '6px',
    fontFamily: 'Inter, system-ui, sans-serif',
  },
  elements: {
    modalBackdrop: { alignItems: 'safe center' },
    cardBox: { border: '1px solid #dedad2', boxShadow: '0 10px 40px rgba(0, 0, 0, 0.1)' },
    headerTitle: { fontFamily: 'Lora, Georgia, serif', fontSize: '1.5rem', color: '#173b31' },
    formFieldInput: INPUT,
    otpCodeFieldInput: INPUT,
    socialButtonsBlockButton: HOVER,
    userButtonPopoverCard: { border: '1px solid #dedad2' },
    userButtonPopoverActionButton: HOVER,
    userButtonPopoverActionButton__manageAccount: { display: 'none' },
  },
} satisfies ClerkProps['appearance'];

const localization = {
  signIn: {
    start: {
      title: 'Welcome back to Opportunity Radar',
      subtitle: 'Sign in to see your saved and applied opportunities.',
    },
  },
  signUp: {
    start: { title: 'Join Opportunity Radar', subtitle: 'Every opportunity, on your radar.' },
  },
} satisfies ClerkProps['localization'];

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY?.trim();

export function Providers({ children }: PropsWithChildren) {
  if (!publishableKey) {
    return (
      <main className="setup-message">
        <span className="brand">Opportunity Radar</span>
        <h1>Authentication setup needed</h1>
        <p>
          Set <code>VITE_CLERK_PUBLISHABLE_KEY</code> in <code>apps/web/.env</code>,
          then restart the web development server.
        </p>
      </main>
    );
  }

  return (
    <ClerkProvider
      publishableKey={publishableKey}
      appearance={appearance}
      localization={localization}
      afterSignOutUrl="/"
      signUpForceRedirectUrl="/onboarding"
    >
      {children}
    </ClerkProvider>
  );
}
