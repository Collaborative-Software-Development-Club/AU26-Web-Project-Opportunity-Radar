import { useOpportunityPopouts } from "../hooks/use-opportunity-popouts";

export function OpportunityPopoutLink({ id, title }: { id: string; title: string }) {
  const { open } = useOpportunityPopouts();

  return (
    <button type="button" className="cursor-pointer text-left" onClick={() => open(id, title)}>
      <span className="line-clamp-2">{title}</span>
    </button>
  );
}
