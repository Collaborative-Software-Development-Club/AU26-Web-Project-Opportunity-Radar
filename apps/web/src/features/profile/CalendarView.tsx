
import { OpportunityView } from "@radar/contracts"
import { Calendar, CalendarDayButton } from "@/components/ui/calendar"
import { Card, CardContent } from "@/components/ui/card"
import React from "react"
import { OpportunityCard } from "./OpportunityCard"
import { badgeClassFor } from "../opportunities/discovery-categories"

export function CalendarView({
    opportunities
}:{
    opportunities?: OpportunityView[]
}) {
    const [date, setDate] = React.useState<Date | undefined>(new Date())

  const toDateKey = (value: string | Date) => {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return value.slice(0, 10)
    }
    const parsed = value instanceof Date ? value : new Date(value)
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`
  }

    return (
        <Card className="mx-auto w-fit p-0">
      <CardContent className="p-0">
        <Calendar
          mode="single"
          selected={date}
          numberOfMonths={1}
          captionLayout="dropdown"
          className="[--cell-size:--spacing(20)] md:[--cell-size:--spacing(20)]"
          formatters={{
            formatMonthDropdown: (date) => {
              return date.toLocaleString("default", { month: "long" })
            },
          }}
          components={{
            DayButton: ({ children, modifiers, day, ...props }) => {
              const dayOpportunities = opportunities?.filter((opportunity) => {
                const deadline = (opportunity as OpportunityView & { deadline?: string | Date }).deadline
                return deadline != null && toDateKey(deadline) === toDateKey(day.date)
              })

              return (
                <CalendarDayButton day={day} modifiers={modifiers} {...props}>
                  {children}
                  {!modifiers.outside && (
                    <span className="flex flex-col gap-3">
                      Hello
                        {/* {dayOpportunities?.map((opportunity, index) => (
                          <OpportunityCard
                            key={opportunity.id}
                            opportunity={opportunity}
                            badgeClass={badgeClassFor(opportunity.categories)}
                          />
                        ))} */}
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