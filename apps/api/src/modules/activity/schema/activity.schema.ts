import { pgTable, uuid, varchar, text, timestamp, boolean, jsonb, integer, pgEnum, index, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "../../user/schema/user.schema.js";
import { userProfiles } from "../../user/schema/profile.schema.js";
//-------------------------------------------------------------
// 1. activity_types (The Base Identifier)
// -------------------------------------------------------------
export const activityTypes = pgTable('activity_types', {
  id: uuid('id').primaryKey().defaultRandom(),
  typeIdentifier: varchar('type_identifier', { length: 50 }).notNull().unique(), // e.g., 'TREE_PLANTATION'
  
  name: varchar('name', { length: 255 }).notNull(),
  description: text('description'),
  
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// -------------------------------------------------------------
// 2. activity_versions (The Schema Documents for an Activity Type)
// -------------------------------------------------------------
export const activityVersions = pgTable('activity_versions', {
  id: uuid('id').primaryKey().defaultRandom(),
  activityTypeId: uuid('activity_type_id').notNull().references(() => activityTypes.id, { onDelete: 'cascade' }),
  
  version: varchar('version', { length: 10 }).notNull().default('0.1'),
  
  // Stored as JSONB but derived from `packages/shared` codebase
  creationSchema: jsonb('creation_schema').notNull().default({}),
  participationSchema: jsonb('participation_schema').notNull().default({}),
  
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  typeVersionIdx: uniqueIndex('activity_versions_type_version_idx').on(table.activityTypeId, table.version)
}));

// -------------------------------------------------------------
// 3. events (The Admin Configured Instance of an Activity Version)
// -------------------------------------------------------------
export const events = pgTable('events', {
  id: uuid('id').primaryKey().defaultRandom(),
  
  activityVersionId: uuid('activity_version_id').notNull().references(() => activityVersions.id, { onDelete: 'restrict' }),
  
  // Display Information
  title: varchar('title', { length: 255 }).notNull(),
  description: text('description').notNull(),
  
  // Admin's configuration (The actual values filled out matching the creationSchema)
  creationData: jsonb('creation_data').notNull().default({}),
  
  // Admin's constraints (The valid values/rules the user must meet for the verificationSchema)
  eligibilityRules: jsonb('eligibility_rules').notNull().default({}),
  
  // State
  isActive: boolean('is_active').notNull().default(true), // Soft delete
  
  // Timeline
  startDate: timestamp('start_date', { withTimezone: true }).defaultNow().notNull(),
  endDate: timestamp('end_date', { withTimezone: true }), // Nullable for ongoing events
  
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  versionIdx: index('events_version_idx').on(table.activityVersionId),
  activeIdx: index('events_active_idx').on(table.isActive)
}));

// -------------------------------------------------------------
// 3. event_participations (User Participation)
// -------------------------------------------------------------
export const eventParticipations = pgTable('event_participations', {
  id: uuid('id').primaryKey().defaultRandom(),
  
  eventId: uuid('event_id').notNull().references(() => events.id, { onDelete: 'restrict' }),
  accountId: varchar('account_id', { length: 15 }).notNull().references(() => userProfiles.accountId, { onDelete: 'restrict' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  
  // User's submitted data (The actual values matching the participationSchema)
  participationData: jsonb('participation_data').notNull().default({}),
  
  joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  eventAccountIdx: index('event_participations_event_account_idx').on(table.eventId, table.accountId),
  eventUserIdx: index('event_participations_event_user_idx').on(table.eventId, table.userId)
}));

// -------------------------------------------------------------
// 4. event_submissions (Activity Threads / Submissions)
// -------------------------------------------------------------
export const eventSubmissions = pgTable('event_submissions', {
  id: uuid('id').primaryKey().defaultRandom(),
  
  participationId: uuid('participation_id').notNull().references(() => eventParticipations.id, { onDelete: 'cascade' }),
  
  name: varchar('name', { length: 255 }).notNull(),

  status: varchar('status', { length: 50 }).notNull().default('PENDING'),
  
  // History chain of submissions for this specific thread. Array of objects.
  history: jsonb('history').notNull().default([]),
  
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  participationIdx: index('event_submissions_participation_idx').on(table.participationId),
  uniqueNamePerParticipation: uniqueIndex('event_submissions_unique_name_idx').on(table.participationId, table.name)
}));
