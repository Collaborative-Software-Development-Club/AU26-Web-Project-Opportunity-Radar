import { useEffect } from "react";
import { Navigate, useParams } from "react-router";
import { useOpportunity } from "./hooks/use-opportunity";
import { useOpportunityPopouts } from "./hooks/use-opportunity-popouts";

export function OpportunityRedirect() {
  const { id } = useParams();
  const { open } = useOpportunityPopouts();
  const { data, isLoading } = useOpportunity(id);

  useEffect(() => {
    if (id && !isLoading) open(id, data?.title ?? "Opportunity");
  }, [id, isLoading]);

  return isLoading ? null : <Navigate to="/" replace />;
}
