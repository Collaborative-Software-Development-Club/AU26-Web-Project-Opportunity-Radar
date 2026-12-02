import {
  OpportunityDisplay,
  type OpportunityDisplayProps,
} from "./job-display";

export default function EventDisplay(props: OpportunityDisplayProps) {
  return <OpportunityDisplay {...props} kind="event" />;
}
