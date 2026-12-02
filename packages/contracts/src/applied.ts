// Opportunities the signed-in user said they applied to.
import type { OpportunityView } from './opportunity';
import type { Paginated } from './pagination';

export const APPLICATION_STATUSES = [
  'applied', 'online_assessment', 'phone_screen', 'interview', 'offer', 'accepted', 'attended', 'awarded', 'rejected',
] as const;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export type AppliedOpportunityView = {
  opportunity: OpportunityView;
  appliedAt: string;
  status: ApplicationStatus;
  statusChangedAt: string;
};

export type UpdateAppliedStatusRequest = { status: ApplicationStatus };

export type AppliedListResponse = Paginated<AppliedOpportunityView>;

// Every applied opportunity ID, unpaginated, so apply links know whether to ask.
export type AppliedIdsResponse = { data: string[] };
