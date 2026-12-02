import { Show, useUser } from "@clerk/react";
import { LandingPage } from "@/features/landing/landing-page";
import { useApiQuery } from "@/hooks/use-api-query";
import { OpportunityFeed } from "./opportunity-feed";

export function DiscoveryPage() {
  return (
    <>
      <Show when="signed-out">
        <LandingPage />
      </Show>
      <Show when="signed-in">
        <MemberFeed />
      </Show>
    </>
  );
}

function MemberFeed() {
  const { user } = useUser();
  const me = useApiQuery("me", (api, signal) => api.users.me({ signal }));
  const firstName = me.isLoading ? undefined : me.data?.firstName || user?.firstName;

  return (
    <OpportunityFeed
      sort="recommended"
      heading={
        <h1 className="font-serif text-5xl font-bold">
          Welcome back
          {firstName && (
            <>
              , <span className="text-teal-700">{firstName}</span>
            </>
          )}
        </h1>
      }
    />
  );
}
