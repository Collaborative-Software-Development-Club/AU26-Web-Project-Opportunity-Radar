import { FOREIGN_KEY_VIOLATION, databaseFailure } from '../../lib/database-error';
import { notFound } from '../../lib/http-error';
import type { ApplicationStatus } from '@radar/contracts';
import type { AppliedRepository, ListAppliedQuery, ListAppliedResult } from './applied.types';

export function createAppliedService(resolveRepository: () => Promise<AppliedRepository>) {
  const forUser = async <T>(clerkUserId: string, operation: (repository: AppliedRepository, userId: string) => Promise<T>) => {
    const repository = await resolveRepository();
    const userId = await repository.findUserId(clerkUserId);
    if (!userId) throw notFound('User not found.');
    return operation(repository, userId);
  };

  return {
    list(clerkUserId: string, query: ListAppliedQuery): Promise<ListAppliedResult> {
      return forUser(clerkUserId, (repository, userId) => repository.list(userId, query));
    },

    listIds(clerkUserId: string): Promise<string[]> {
      return forUser(clerkUserId, (repository, userId) => repository.listIds(userId));
    },

    add(clerkUserId: string, opportunityId: string): Promise<void> {
      return forUser(clerkUserId, async (repository, userId) => {
        try {
          await repository.add(userId, opportunityId);
        } catch (error) {
          if (databaseFailure(error).code === FOREIGN_KEY_VIOLATION) throw notFound('Opportunity not found.');
          throw error;
        }
      });
    },

    remove(clerkUserId: string, opportunityId: string): Promise<void> {
      return forUser(clerkUserId, (repository, userId) => repository.remove(userId, opportunityId));
    },

    setStatus(clerkUserId: string, opportunityId: string, status: ApplicationStatus): Promise<void> {
      return forUser(clerkUserId, async (repository, userId) => {
        if (!await repository.setStatus(userId, opportunityId, status)) throw notFound('Application not found.');
      });
    },
  };
}

export type AppliedService = ReturnType<typeof createAppliedService>;
