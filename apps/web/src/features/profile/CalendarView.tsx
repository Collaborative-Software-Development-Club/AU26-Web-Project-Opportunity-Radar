import type { OpportunityView } from "@radar/contracts"
import { endOfMonth, format, isAfter, isSameDay, isSameMonth, max, min, parseISO } from "date-fns"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { deadlinePassed, getMeta, getOrganizationLabel, getTag } from "@/features/opportunities/components/opportunity-card"
import { badgeClassFor } from "@/features/opportunities/discovery-categories"
import { useOpportunityPopouts } from "@/features/opportunities/hooks/use-opportunity-popouts"
import { cn } from "@/lib/utils"
import { OpportunityCard } from "./OpportunityCard"
import { categoryOf } from "./SavedOpportunities"

function chipClass(opportunity: OpportunityView) {
  if (deadlinePassed(opportunity)) return "bg-gray-100 text-gray-600 line-through"
  return badgeClassFor(opportunity.categories).replace("text-orange-600", "text-orange-700") || "bg-muted text-foreground"
}

function DeadlineChip({ opportunity }: { opportunity: OpportunityView }) {
  const { open } = useOpportunityPopouts()
  return (
    <button
      type="button"
      tabIndex={-1}
      title={opportunity.title}
      onClick={() => open(opportunity.id, opportunity.title)}
      className={cn("hidden w-full cursor-pointer truncate rounded-[6px] px-1.5 py-0.5 text-left font-medium hover:underline md:block", chipClass(opportunity))}
    >
      {opportunity.title}
    </button>
  )
}

export function CalendarView({ opportunities }: { opportunities: OpportunityView[] }) {
  const [month, setMonth] = useState(new Date())
  const deadlines = opportunities
    .flatMap((opportunity) =>
      opportunity.applicationDeadline
        ? [{ date: parseISO(new Date(opportunity.applicationDeadline).toISOString().slice(0, 10)), opportunity }]
        : [],
    )
    .sort((a, b) => a.date.getTime() - b.date.getTime())
  const dates = [new Date(), ...deadlines.map((deadline) => deadline.date)]
  const shown = deadlines.filter((deadline) => isSameMonth(deadline.date, month))
  const next = deadlines.find((deadline) => isAfter(deadline.date, endOfMonth(month)))
  const undated = opportunities.length - deadlines.length

  return (
    <>
      <Calendar
        month={month}
        onMonthChange={setMonth}
        startMonth={min(dates)}
        endMonth={max(dates)}
        buttonVariant="outline"
        className="w-full p-0 [--cell-size:--spacing(8)]"
        classNames={{
          root: "w-full",
          caption_label: "font-serif text-lg font-semibold",
          weekdays: "grid grid-cols-7",
          weekday: "pb-1.5 text-center text-xs font-medium text-muted-foreground md:px-1.5 md:text-left",
          weeks: "grid gap-px overflow-hidden rounded-[6px] border border-[#dedad2] bg-[#dedad2]",
          week: "grid grid-cols-7 gap-px",
          day: "flex min-h-12 min-w-0 flex-col items-center gap-0.5 bg-white p-1 text-xs hover:bg-[#F5F2EC] md:min-h-24 md:items-stretch md:p-1.5",
          today: "",
        }}
        components={{
          MonthGrid: (props) => <table {...props} aria-hidden />,
          Day: ({ day, modifiers, children, ...props }) => {
            const items = modifiers.outside ? [] : deadlines.filter((deadline) => isSameDay(deadline.date, day.date))
            return (
              <td {...props}>
                <span className={cn("grid size-6 shrink-0 place-items-center rounded-full", modifiers.today && "bg-brand font-semibold text-brand-foreground")}>
                  {children}
                </span>
                {items.slice(0, 2).map(({ opportunity }) => (
                  <DeadlineChip key={opportunity.id} opportunity={opportunity} />
                ))}
                {items.length > 2 && <span className="hidden px-1.5 text-[11px] text-muted-foreground md:block">+{items.length - 2} more</span>}
                <span className="flex gap-0.5 md:hidden">
                  {items.slice(0, 3).map(({ opportunity }) => (
                    <span key={opportunity.id} className={cn(chipClass(opportunity), "size-1.5 rounded-full bg-current")} />
                  ))}
                </span>
              </td>
            )
          },
        }}
      />
      <div className="mt-5 mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[17px] font-semibold">
          Deadlines in {format(month, "MMMM")} <span className="font-sans text-sm font-normal text-muted-foreground">· {shown.length}</span>
        </h3>
        {!isSameMonth(month, new Date()) && (
          <Button variant="outline" size="sm" onClick={() => setMonth(new Date())}>
            Back to this month
          </Button>
        )}
      </div>
      {shown.length ? (
        shown.map(({ opportunity }) => (
          <OpportunityCard
            key={opportunity.id}
            opportunityId={opportunity.id}
            title={opportunity.title}
            organization={getOrganizationLabel(opportunity) ?? ""}
            badge={getTag(opportunity) ?? ""}
            date={getMeta(opportunity)}
            category={categoryOf(opportunity).slug}
          />
        ))
      ) : (
        <div className="flex flex-col items-center gap-2.5 rounded-[6px] border border-dashed border-[#dedad2] p-4 text-sm text-muted-foreground">
          <p>{deadlines.length ? `No saved deadlines in ${format(month, "MMMM yyyy")}.` : "None of your saved opportunities has a deadline yet."}</p>
          {next && (
            <Button variant="outline" size="sm" onClick={() => setMonth(next.date)}>
              Next deadline: {format(next.date, "MMM d")} →
            </Button>
          )}
        </div>
      )}
      {undated > 0 && (
        <p className="mt-2.5 text-xs text-muted-foreground">
          Not on the calendar: {undated} saved {undated === 1 ? "opportunity" : "opportunities"} with no deadline.
        </p>
      )}
    </>
  )
}
