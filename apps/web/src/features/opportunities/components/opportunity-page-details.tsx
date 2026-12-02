import type { OpportunityView } from "@radar/contracts";
import { Fragment, type ReactNode } from "react";
import { WORK_MODE_LABELS } from "../work-mode-labels";
import { getCompensationLabel } from "./opportunity-card";

const HEADING_CLASS = "mb-1 text-sm font-semibold";

export function opportunityPageDetails(opportunity: OpportunityView): ReactNode {
  const details: [string, string | null | undefined][] = [
    ["Fields", opportunity.fields.map(({ name }) => name).join(", ")],
    ["Education level", opportunity.educationLevels.map(({ name }) => name).join(", ")],
    ["Compensation", getCompensationLabel(opportunity.compensation)],
    [
      "Locations",
      opportunity.locations
        .map(({ city, stateRegion, country }) => [city, stateRegion, country].filter(Boolean).join(", "))
        .join("; "),
    ],
    ["Work mode", opportunity.workMode && WORK_MODE_LABELS[opportunity.workMode]],
    ["Work authorization", opportunity.workAuthorization],
  ];
  const rows = details.filter(([, value]) => value);
  const texts = [
    ["Description", opportunity.description],
    ["Summary", opportunity.summary],
  ].filter(([, value]) => value);

  if (!rows.length && !texts.length) return null;
  return (
    <div className="flex flex-col gap-4 text-sm">
      {rows.length > 0 && (
        <section>
          <h3 className={HEADING_CLASS}>Details</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {rows.map(([label, value]) => (
              <Fragment key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </Fragment>
            ))}
          </dl>
        </section>
      )}
      {texts.map(([label, value]) => (
        <section key={label}>
          <h3 className={HEADING_CLASS}>{label}</h3>
          <p>{value}</p>
        </section>
      ))}
    </div>
  );
}
