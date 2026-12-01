
import { OpportunityView } from "@radar/contracts"
import { Calendar, CalendarDayButton } from "@/components/ui/calendar"
import { Card, CardContent } from "@/components/ui/card"
import { Link } from "react-router"
import React from "react"


export function CalendarView({
    opportunities
}:{
    opportunities?: OpportunityView[]
}) {
    const [date, setDate] = React.useState<Date | undefined>(new Date())



    return (
        <Card className="w-full min-w-0 p-0">
      <CardContent className="p-0">
        <Calendar
          mode="single"
          selected={date}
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
            DayButton: ({ children, modifiers, day, ...props }) => {
              const dayOpportunities = (opportunities ?? []).filter((opportunity) => {
                if (!opportunity.applicationDeadline) return false

                const deadline = new Date(String(opportunity.applicationDeadline))
                return (
                  deadline.getFullYear() === day.date.getFullYear() &&
                  deadline.getMonth() === day.date.getMonth() &&
                  deadline.getDate() === day.date.getDate()
                )
              })

              return (
                <CalendarDayButton day={day} modifiers={modifiers} {...props}>
                  {children}
                  {!modifiers.outside && (
                    <span className="flex flex-col">
                      {dayOpportunities.map((opportunity) => (
                        <Link
                          key={opportunity.id}
                          to={`/opportunities/${opportunity.id}`}
                          className="truncate text-[10px] text-wrap text-primary rounded-lg border bg-olive-300 p-1 underline-offset-2 hover:underline text-gray-700"
                        >
                          {opportunity.title}
                        </Link>
                      ))}
                    </span>
                  )}
                </CalendarDayButton>
              )
            },
          }}
        />
      </CardContent>
    </Card>
    )
}