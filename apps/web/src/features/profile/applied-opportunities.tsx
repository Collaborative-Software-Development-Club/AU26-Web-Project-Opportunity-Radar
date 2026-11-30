import type { AppliedOpportunityView } from "@radar/contracts";
import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useApplied } from "@/features/applied/use-applied";
import { FeedMessage } from "@/features/opportunities/components/feed-message";
import { getTag } from "@/features/opportunities/components/opportunity-card";
import { OpportunityCard } from "./OpportunityCard";
import { categoryOf } from "./SavedOpportunities";

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export function AppliedOpportunities({
  items,
  error,
  retry,
}: {
  items?: AppliedOpportunityView[];
  error?: unknown;
  retry: () => void;
}) {
  const { isApplied, setApplied } = useApplied();
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());

  if (error)
    return (
      <FeedMessage
        role="alert"
        title="Couldn't load your applications"
        description="Something went wrong reaching the server. Check your connection and try again."
        action={<Button onClick={retry}>Try again</Button>}
      />
    );
  if (!items) return <p role="status">Loading applications…</p>;

  const visible = items.filter(
    ({ opportunity }) => !removed.has(opportunity.id) || isApplied(opportunity.id),
  );
  if (visible.length === 0)
    return (
      <FeedMessage
        role="status"
        title="No applications tracked yet"
        description="After you open an Apply link, tell us you applied and it shows up here."
      />
    );

  return visible.map(({ opportunity, appliedAt }) => (
    <OpportunityCard
      key={opportunity.id}
      opportunityId={opportunity.id}
      title={opportunity.title}
      organization={opportunity.organization?.name ?? ""}
      badge={getTag(opportunity) ?? ""}
      date={`Applied ${dateFormat.format(new Date(appliedAt))}`}
      category={categoryOf(opportunity).slug}
      trailing={
        <Button
          variant="ghost"
          size="icon-sm"
          className="self-start"
          aria-label={`Remove ${opportunity.title} from applied`}
          onClick={() => {
            setRemoved((previous) => new Set(previous).add(opportunity.id));
            setApplied(opportunity.id, false);
          }}
        >
          <X />
        </Button>
      }
    />
  ));
}
