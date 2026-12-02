import './App.css'
import { Show, SignInButton } from '@clerk/react'
import { Button } from '@/components/ui/button'
import { FeedMessage } from '@/features/opportunities/components/feed-message'
import { useApiQuery } from '@/hooks/use-api-query'
import { Preferences } from './Preferences'
import { ProfileCompletion } from './ProfileCompletion'
import { SavedOpportunities, UpcomingDeadlines } from './SavedOpportunities'
import { useState } from 'react'
import { CalendarView } from './CalendarView'
import { EditProfile } from './EditProfile'
import { AppliedOpportunities } from './applied-opportunities'
import { useApplied } from '@/features/applied/use-applied'


export function ProfilePage() {
  return (

    <div className="profile-main">
      <Show when="signed-in">
        <ProfileContent />
      </Show>
      <Show when="signed-out">
        <FeedMessage
          title="Sign in to see your profile"
          description="Your saved opportunities and upcoming deadlines live here."
          action={
            <SignInButton mode="modal">
              <Button>Sign in</Button>
            </SignInButton>
          }
        />
      </Show>
    </div>
  )
}

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase()
}

// Loaded once here so the saved list and Upcoming share one request.
function ProfileContent() {
  const [isEditing, setIsEditing] = useState(false)
  const { data: user, error: userError, retry: refreshProfile } = useApiQuery('me', (api, signal) => api.users.me({ signal }))
  
  // shortcut: tabs, sections and Upcoming use the newest 100 saves; add a category filter to /api/saved when users save more.
  const saved = useApiQuery('saved', (api, signal) => api.saved.list({ limit: 100 }, { signal }))
  const opportunities = saved.data?.data.map((item) => item.opportunity)
  const { version: appliedVersion } = useApplied()
  const applied = useApiQuery(`applied-${appliedVersion}`, (api, signal) => api.applied.list({ limit: 100 }, { signal }))
  const name = user ? `${user.firstName} ${user.lastName}`.trim() || user.email : ''
  const [isCalendarView, setIsCalendarView] = useState(false);

  const profileFields = [
    !!user && !!`${user.firstName} ${user.lastName}`.trim(),
    !!user?.email,
    !!user?.preferences.locations.length,
    !!user?.preferences.educationLevels.length,
    !!user?.preferences.fields.length,
    !!user?.preferences.categories.length,
  ]

  const completedFields = profileFields.filter(Boolean).length

  const percentage = Math.round(
      (completedFields / profileFields.length) * 100
  )

  return (
      <div className="profile-content">
        <div className="left-section">
          <section className="profile-card">
            <div className="profile-picture" aria-hidden>
            {initials(name)}
            </div>

            <div className="profile-info">
              <h1>{userError ? "Couldn't load your profile" : name}</h1>
              <p>{user?.email}</p>
            </div>

              <button
                className="edit-profile"
                onClick={() => setIsEditing(true)}
                disabled={!user || !!userError}
              >
                Edit Profile
              </button>

              {isEditing && user && (
                <EditProfile
                  user={user}
                  onClose={() => setIsEditing(false)}
                  onSaved={refreshProfile}
                />
              )}
          </section>

          <section className="saved-opportunities">
          <div className='flex flex-wrap items-baseline justify-between gap-x-8'>
            <h2>Saved Opportunities</h2>
            <Button className='button button-secondary mb-3' onClick={() => setIsCalendarView((state) => !state)}>
              {isCalendarView ? "Show as list" : "Show as calendar"}
            </Button>
          </div>
          
          {isCalendarView && opportunities?.length && !saved.error ? 
            <CalendarView opportunities={opportunities}></CalendarView>
          : 
            <SavedOpportunities opportunities={opportunities} error={saved.error} retry={saved.retry} />
          }
          </section>

          <section className="saved-opportunities">
            <h2>Applied</h2>
            <AppliedOpportunities items={applied.data?.data} error={applied.error} retry={applied.retry} />
          </section>

        </div>

        <div className="right-section">
          {user && !userError ? (
            <>
                <ProfileCompletion percentage={percentage} />

                <Preferences
                  preferences={user.preferences}
                />
            </>
        ) : (
            <p>
                {userError
                    ? "Profile information is currently unavailable."
                    : "Loading profile information..."}
            </p>
        )}

          <div className="upcoming-section">
            <h2>Upcoming</h2>
            <UpcomingDeadlines opportunities={opportunities} />
          </div>

        </div>

      </div>
  )
}
