import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { ApplicationStatus } from '@radar/contracts';
import { appliedOpportunities, db, users } from '@radar/database';
import { WITH_RELATIONS } from '../opportunities/opportunities.repository';
import { toView } from '../opportunities/opportunities.view';
import type { AppliedRepository } from './applied.types';

export const appliedRepository: AppliedRepository = {
  async findUserId(clerkUserId) {
    const rows = await db.select({ id: users.id }).from(users).where(eq(users.clerkUserId, clerkUserId)).limit(1);
    return rows[0]?.id ?? null;
  },

  async list(userId, { limit, offset }) {
    const where = eq(appliedOpportunities.userId, userId);
    const [rows, totals] = await Promise.all([
      db.query.appliedOpportunities.findMany({
        where,
        with: { opportunity: { with: WITH_RELATIONS } },
        orderBy: [desc(appliedOpportunities.appliedAt), desc(appliedOpportunities.opportunityId)],
        limit,
        offset,
      }),
      db.select({ value: count() }).from(appliedOpportunities).where(where),
    ]);
    return {
      items: rows.map(row => ({
        opportunity: toView(row.opportunity),
        appliedAt: row.appliedAt.toISOString(),
        status: row.status as ApplicationStatus,
        statusChangedAt: row.statusChangedAt.toISOString(),
      })),
      total: Number(totals[0]?.value ?? 0),
    };
  },

  async listIds(userId) {
    const rows = await db.select({ id: appliedOpportunities.opportunityId }).from(appliedOpportunities)
      .where(eq(appliedOpportunities.userId, userId));
    return rows.map(row => row.id);
  },

  async add(userId, opportunityId) {
    await db.insert(appliedOpportunities).values({ userId, opportunityId }).onConflictDoNothing();
  },

  async remove(userId, opportunityId) {
    await db.delete(appliedOpportunities)
      .where(and(eq(appliedOpportunities.userId, userId), eq(appliedOpportunities.opportunityId, opportunityId)));
  },

  async setStatus(userId, opportunityId, status) {
    const rows = await db.update(appliedOpportunities).set({ status, statusChangedAt: sql`now()` })
      .where(and(eq(appliedOpportunities.userId, userId), eq(appliedOpportunities.opportunityId, opportunityId)))
      .returning({ id: appliedOpportunities.opportunityId });
    return rows.length > 0;
  },
};
