import { Show } from '@clerk/react';
import { createBrowserRouter } from 'react-router';
import { App } from './App';
import { NotFoundPage } from './NotFoundPage';
import { DiscoveryPage } from '../features/opportunities/discovery-page';
import { OpportunityRedirect } from '../features/opportunities/opportunity-redirect';

const Blank = () => null;

export const router = createBrowserRouter([
  {
    element: <App />,
    children: [
      { index: true, element: <DiscoveryPage /> },
      { path: 'organizations/:id', HydrateFallback: Blank, lazy: () => import('@/features/organizations/OrganizationPage').then((m) => ({ Component: m.OrganizationPage })) },
      { path: 'opportunities/:id', element: <OpportunityRedirect /> },
      { path: 'profile', HydrateFallback: Blank, lazy: () => import('../features/profile/ProfilePage').then((m) => ({ Component: m.ProfilePage })) },
      { path: 'onboarding', HydrateFallback: Blank, lazy: () => import('../features/onboarding/onboardingPage').then(({ OnboardingPage }) => ({
        element: (
          <>
            <DiscoveryPage/>
            <Show when="signed-in">
              <OnboardingPage />
            </Show>
          </>
        ),
      })) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
