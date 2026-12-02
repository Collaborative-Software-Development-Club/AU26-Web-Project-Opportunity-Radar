import type { ApplicationStatus, AppliedOpportunityView } from '@radar/contracts';

export type { AppliedOpportunityView };

export type ListAppliedQuery = { limit: number; offset: number };

export type ListAppliedResult = { items: AppliedOpportunityView[]; total: number };

export type AppliedRepository = {
  findUserId(clerkUserId: string): Promise<string | null>;
  list(userId: string, query: ListAppliedQuery): Promise<ListAppliedResult>;
  listIds(userId: string): Promise<string[]>;
  add(userId: string, opportunityId: string): Promise<void>;
  remove(userId: string, opportunityId: string): Promise<void>;
  setStatus(userId: string, opportunityId: string, status: ApplicationStatus): Promise<boolean>;
};
