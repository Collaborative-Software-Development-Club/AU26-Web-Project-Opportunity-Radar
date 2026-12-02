import { Show } from '@clerk/react';
import { createBrowserRouter } from 'react-router';
import { App } from './App';
import { NotFoundPage } from './NotFoundPage';
import { DiscoveryPage } from '../features/opportunities/discovery-page';
import { OrganizationPage } from '@/features/organizations/OrganizationPage';
import { ProfilePage } from '../features/profile/ProfilePage';
import { OnboardingPage } from '../features/onboarding/onboardingPage';
import { OpportunityRedirect } from '../features/opportunities/opportunity-redirect';

export const router = createBrowserRouter([
  {
    element: <App />,
    children: [
      { index: true, element: <DiscoveryPage /> },
      { path: 'organizations/:id', element: <OrganizationPage />},
      { path: 'opportunities/:id', element: <OpportunityRedirect /> },
      { path: 'profile', element: <ProfilePage /> },
      { path: 'onboarding', element: (
        <>
          <DiscoveryPage/>
          <Show when="signed-in">
            <OnboardingPage />
          </Show>
        </>
      ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
