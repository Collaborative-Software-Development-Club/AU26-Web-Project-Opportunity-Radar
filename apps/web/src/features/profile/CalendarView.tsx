
import { OpportunityView } from "@radar/contracts"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent } from "@/components/ui/card"
import { deadlinePassed } from "@/features/opportunities/components/opportunity-card"
import { useOpportunityPopouts } from "@/features/opportunities/hooks/use-opportunity-popouts"
import { cn } from "@/lib/utils"


export function CalendarView({
    opportunities
}:{
    opportunities?: OpportunityView[]
}) {
    const { open } = useOpportunityPopouts()

    return (
        <Card className="w-full min-w-0 p-0">
      <CardContent className="p-0">
        <Calendar
          numberOfMonths={1}
          captionLayout="dropdown"
          endMonth={new Date(new Date().getFullYear() + 10, 11, 1)}
          className="rounded-lg border w-full min-w-0 [&_.rdp-months]:w-full [&_.rdp-month]:w-full [&_.rdp-week]:w-full [&_.rdp-day_button]:!w-full [--cell-size:--spacing(10)] md:[--cell-size:--spacing(12)]"
          formatters={{
            formatMonthDropdown: (date) => {
              return date.toLocaleString("default", { month: "long" })
            },
          }}
          components={{
            Day: ({ children, modifiers, day, ...props }) => {
              const dayOpportunities = (opportunities ?? []).filter((opportunity) => {
                if (!opportunity.applicationDeadline) return false

                const deadline = new Date(opportunity.applicationDeadline)
                return (
                  deadline.getUTCFullYear() === day.date.getFullYear() &&
                  deadline.getUTCMonth() === day.date.getMonth() &&
                  deadline.getUTCDate() === day.date.getDate()
                )
              })

              return (
                <td {...props}>
                  {children}
                  {!modifiers.outside && (
                    <span className="flex flex-col">
                      {dayOpportunities.map((opportunity) => (
                        <button
                          key={opportunity.id}
                          type="button"
                          onClick={() => open(opportunity.id, opportunity.title)}
                          className={cn("cursor-pointer text-left truncate text-[10px] text-wrap text-primary rounded-lg border bg-olive-300 p-1 underline-offset-2 hover:underline text-gray-700", deadlinePassed(opportunity) && "line-through opacity-60")}
                        >
                          {opportunity.title}
                        </button>
                      ))}
                    </span>
                  )}
                </td>
              )
            },
          }}
        />
      </CardContent>
    </Card>
    )
}