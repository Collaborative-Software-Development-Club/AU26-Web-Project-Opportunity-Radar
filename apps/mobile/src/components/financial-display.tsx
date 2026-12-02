import {
  OpportunityDisplay,
  type OpportunityDisplayProps,
} from "./job-display";

export default function FinancialDisplay(props: OpportunityDisplayProps) {
  return <OpportunityDisplay {...props} kind="financial" />;
}
