import { pgTable, uuid, varchar, timestamp, uniqueIndex, text, jsonb, pgEnum } from "drizzle-orm/pg-core";
import { users } from "../../user/schema/user.schema.js";

export const pollStatusEnum = pgEnum('poll_status', ['DRAFT', 'ACTIVE', 'COUNTING', 'COMPLETED']);

export const polls = pgTable('polls', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description'),
  adminId: uuid('admin_id').notNull().references(() => users.id),
  
  // Available types: 'LINEAR', 'WEIGHTED'
  calculationType: varchar('calculation_type', { length: 50 }).notNull(), 
  
  status: pollStatusEnum('status').notNull().default('DRAFT'), 
  
  endTime: timestamp('end_time', { withTimezone: true }),
  
  // Caching the final results after the COUNTING phase is finished
  results: jsonb('results'), 
  
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
});

export const pollChoices = pgTable('poll_choices', {
  id: uuid('id').primaryKey().defaultRandom(),
  pollId: uuid('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  text: varchar('text', { length: 255 }).notNull(),
});

export const pollVotes = pgTable('poll_votes', {
  id: uuid('id').primaryKey().defaultRandom(),
  pollId: uuid('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  choiceId: uuid('choice_id').notNull().references(() => pollChoices.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id),
  createdAt: timestamp('created_at').defaultNow()
}, (table) => ({
  uniqueVoteIdx: uniqueIndex('unique_vote_idx').on(table.pollId, table.userId)
}));
