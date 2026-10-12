import { pgTable, uuid, varchar, text, jsonb, integer, timestamp, index } from "drizzle-orm/pg-core";
import { users } from "../../user/schema/user.schema.js";
import { userProfiles } from "../../user/schema/profile.schema.js";

// Mirrors supabase/migrations/0028_recitation_attempts.sql (hand-written, like 0014 onwards).
export const recitationAttempts = pgTable('recitation_attempts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accountId: varchar('account_id', { length: 15 }).notNull().references(() => userProfiles.accountId, { onDelete: 'restrict' }),

  status: text('status').notNull().default('recording'),
  stanzas: jsonb('stanzas').$type<string[]>().notNull(),
  clips: jsonb('clips').$type<{ stanza: string; key: string }[]>().notNull().default([]),
  results: jsonb('results').$type<unknown[]>().notNull().default([]),

  tries: integer('tries').notNull().default(0),
  claimedAt: timestamp('claimed_at', { withTimezone: true }),
  lastError: text('last_error'),

  reason: text('reason'),
  decidedBy: uuid('decided_by').references(() => users.id),

  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  checkedAt: timestamp('checked_at', { withTimezone: true }),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  statusIdx: index('recitation_attempts_status_idx').on(table.status, table.submittedAt),
  userIdx: index('recitation_attempts_user_idx').on(table.userId, table.createdAt),
}));
