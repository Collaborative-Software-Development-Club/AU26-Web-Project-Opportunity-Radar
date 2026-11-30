// Opportunities the signed-in user said they applied to.
import type { OpportunityView } from './opportunity';
import type { Paginated } from './pagination';

export type AppliedOpportunityView = {
  opportunity: OpportunityView;
  appliedAt: string;
};

export type AppliedListResponse = Paginated<AppliedOpportunityView>;

// Every applied opportunity ID, unpaginated, so apply links know whether to ask.
export type AppliedIdsResponse = { data: string[] };
