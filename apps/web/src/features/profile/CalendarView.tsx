import type { OpportunityView } from "@radar/contracts"
import { Calendar } from "@/components/ui/calendar"
import { deadlinePassed } from "@/features/opportunities/components/opportunity-card"
import { badgeClassFor } from "@/features/opportunities/discovery-categories"
import { useOpportunityPopouts } from "@/features/opportunities/hooks/use-opportunity-popouts"
import { cn } from "@/lib/utils"

function chipClass(opportunity: OpportunityView) {
  if (deadlinePassed(opportunity)) return "bg-gray-100 text-gray-600 line-through"
  return badgeClassFor(opportunity.categories).replace("text-orange-600", "text-orange-700") || "bg-muted text-foreground"
}

function DeadlineChip({ opportunity }: { opportunity: OpportunityView }) {
  const { open } = useOpportunityPopouts()
  return (
    <button
      type="button"
      title={opportunity.title}
      onClick={() => open(opportunity.id, opportunity.title)}
      className={cn("w-full cursor-pointer truncate rounded-[6px] px-1.5 py-0.5 text-left font-medium hover:underline", chipClass(opportunity))}
    >
      {opportunity.title}
    </button>
  )
}

export function CalendarView({ opportunities }: { opportunities: OpportunityView[] }) {
  const deadlines = opportunities
    .flatMap((opportunity) =>
      opportunity.applicationDeadline
        ? [{ day: new Date(opportunity.applicationDeadline).toISOString().slice(0, 10), opportunity }]
        : [],
    )
    .sort((a, b) => a.day.localeCompare(b.day))

  return (
    <Calendar
      captionLayout="dropdown"
      endMonth={new Date(new Date().getFullYear() + 10, 11, 1)}
      className="w-full p-0 [--cell-size:--spacing(8)]"
      formatters={{
        formatMonthDropdown: (date) => date.toLocaleString("default", { month: "long" }),
      }}
      classNames={{
        root: "w-full",
        weekdays: "grid grid-cols-7",
        weekday: "px-1.5 pb-1.5 text-left text-xs font-medium text-muted-foreground",
        weeks: "grid gap-px overflow-hidden rounded-[6px] border border-[#dedad2] bg-[#dedad2]",
        week: "grid grid-cols-7 gap-px",
        day: "flex min-h-24 min-w-0 flex-col gap-0.5 bg-white p-1.5 text-xs hover:bg-[#F5F2EC]",
        today: "",
      }}
      components={{
        Day: ({ day, modifiers, children, ...props }) => {
          const items = modifiers.outside ? [] : deadlines.filter((deadline) => deadline.day === day.isoDate)
          return (
            <td {...props}>
              <span className={cn("grid size-6 shrink-0 place-items-center rounded-full", modifiers.today && "bg-brand font-semibold text-brand-foreground")}>
                {children}
              </span>
              {items.slice(0, 2).map(({ opportunity }) => (
                <DeadlineChip key={opportunity.id} opportunity={opportunity} />
              ))}
              {items.length > 2 && <span className="px-1.5 text-[11px] text-muted-foreground">+{items.length - 2} more</span>}
            </td>
          )
        },
      }}
    />
  )
}
