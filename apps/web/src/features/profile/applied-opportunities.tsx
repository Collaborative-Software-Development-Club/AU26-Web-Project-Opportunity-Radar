import { APPLICATION_STATUSES, type ApplicationStatus, type AppliedOpportunityView } from "@radar/contracts";
import { X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { STATUS_COLORS, statusLabel, statusOptions } from "@/features/applied/application-statuses";
import { useApplied } from "@/features/applied/use-applied";
import { FeedMessage } from "@/features/opportunities/components/feed-message";
import { deadlinePassed, getMeta, getOrganizationLabel, getTag } from "@/features/opportunities/components/opportunity-card";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { OpportunityCard } from "./OpportunityCard";
import { FilterChips, categoryOf } from "./SavedOpportunities";

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

const ALL = { slug: "all", label: "All" };

type StatusChange = Pick<AppliedOpportunityView, "status" | "statusChangedAt">;

export function AppliedOpportunities({
  items,
  error,
  retry,
}: {
  items?: AppliedOpportunityView[];
  error?: unknown;
  retry: () => void;
}) {
  const api = useApi();
  const { isApplied, setApplied } = useApplied();
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [changes, setChanges] = useState<ReadonlyMap<string, StatusChange>>(new Map());
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [query, setQuery] = useState("");
  const queues = useRef(new Map<string, Promise<unknown>>());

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

  const visible = items
    .filter(({ opportunity }) => !removed.has(opportunity.id) || isApplied(opportunity.id))
    .map((item) => ({ ...item, ...changes.get(item.opportunity.id) }));
  if (visible.length === 0)
    return (
      <FeedMessage
        role="status"
        title="No applications tracked yet"
        description="After you open an Apply link, tell us you applied and it shows up here."
      />
    );

  const changeStatus = (id: string, previous: StatusChange, next: ApplicationStatus) => {
    const change = { status: next, statusChangedAt: new Date().toISOString() };
    setChanges((map) => new Map(map).set(id, change));
    const request = (queues.current.get(id) ?? Promise.resolve())
      .then(() => api.applied.setStatus(id, next))
      .catch((error: unknown) => {
        console.error(error);
        setChanges((map) => (map.get(id) === change ? new Map(map).set(id, previous) : map));
      });
    queues.current.set(id, request);
  };

  const categories = [
    ...new Map(visible.map(({ opportunity }) => categoryOf(opportunity)).map((entry) => [entry.slug, entry])).values(),
  ];
  const statuses = APPLICATION_STATUSES.flatMap((value) => {
    const matching = visible.filter((item) => item.status === value);
    const labels = new Set(matching.map((item) => statusLabel(item.opportunity, value)));
    return labels.size ? [{ slug: value, label: [...labels].join(" / ") }] : [];
  });
  const activeCategory = categories.some(({ slug }) => slug === category) ? category : "all";
  const activeStatus = statuses.some(({ slug }) => slug === status) ? status : "all";
  const search = query.trim().toLowerCase();
  const shown = visible.filter(
    ({ opportunity, status }) =>
      (activeCategory === "all" || categoryOf(opportunity).slug === activeCategory) &&
      (activeStatus === "all" || status === activeStatus) &&
      [opportunity.title, getOrganizationLabel(opportunity) ?? ""].some((text) => text.toLowerCase().includes(search)),
  );

  return (
    <>
      <div className="my-3 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-2 [&_button]:my-1!">
        <span className="font-[family-name:Lora,Georgia,serif] text-sm text-[#817F78]">Category</span>
        <FilterChips
          label="Filter applications by category"
          options={[ALL, ...categories]}
          active={activeCategory}
          onChange={setCategory}
        />
        <span className="font-[family-name:Lora,Georgia,serif] text-sm text-[#817F78]">Status</span>
        <FilterChips
          label="Filter applications by status"
          options={[ALL, ...statuses]}
          active={activeStatus}
          onChange={setStatus}
        />
        <Input
          className="col-span-2"
          type="search"
          aria-label="Search applications"
          placeholder="Search by title or organization"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {shown.length === 0 && <p role="status">No applications match.</p>}
      {shown.map(({ opportunity, appliedAt, status, statusChangedAt }) => {
        const options = statusOptions(opportunity, status).map((value) => ({
          value,
          label: statusLabel(opportunity, value),
        }));
        return (
          <OpportunityCard
            key={opportunity.id}
            opportunityId={opportunity.id}
            title={opportunity.title}
            organization={getOrganizationLabel(opportunity) ?? ""}
            badge={getTag(opportunity) ?? ""}
            date={`Applied ${dateFormat.format(new Date(appliedAt))}${
              status === "applied" ? "" : ` · Updated ${dateFormat.format(new Date(statusChangedAt))}`
            }${deadlinePassed(opportunity) ? ` · ${getMeta(opportunity)}` : ""}`}
            category={categoryOf(opportunity).slug}
            trailing={
              <div className="flex items-center gap-1 self-start" onClick={(event) => event.stopPropagation()}>
                <Select
                  items={options}
                  value={status}
                  onValueChange={(next: ApplicationStatus | null) => {
                    if (next && next !== status) changeStatus(opportunity.id, { status, statusChangedAt }, next);
                  }}
                >
                  <SelectTrigger
                    aria-label={`Status for ${opportunity.title}`}
                    className={cn(
                      "rounded-[6px] border-[#dedad2] bg-white font-[family-name:Lora,Georgia,serif] font-medium text-[#111827] hover:bg-[#F5F2EC] data-popup-open:bg-[#F5F2EC]",
                      STATUS_COLORS[status],
                    )}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="rounded-[6px] font-[family-name:Lora,Georgia,serif] ring-[#dedad2]">
                    {options.map(({ value, label }) => (
                      <SelectItem key={value} value={value} className="focus:bg-[#F5F2EC] focus:text-[#111827]">
                        <span className={cn("rounded-[4px] px-1.5", STATUS_COLORS[value])}>{label}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${opportunity.title} from applied`}
                  onClick={() => {
                    setRemoved((previous) => new Set(previous).add(opportunity.id));
                    setChanges((map) => {
                      const next = new Map(map);
                      next.delete(opportunity.id);
                      return next;
                    });
                    setApplied(opportunity.id, false);
                  }}
                >
                  <X />
                </Button>
              </div>
            }
          />
        );
      })}
    </>
  );
}
