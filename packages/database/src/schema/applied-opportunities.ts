import { pgTable, primaryKey, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';
import { opportunities } from './opportunities';
import { users } from './users';

export const appliedOpportunities = pgTable('applied_opportunities', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  opportunityId: uuid('opportunity_id').notNull()
    .references(() => opportunities.id, { onDelete: 'cascade' }),
  appliedAt: timestamp('applied_at', { withTimezone: true }).defaultNow().notNull(),
  status: varchar('status', { length: 20 }).default('applied').notNull(),
  statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.opportunityId] })]);
