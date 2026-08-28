import { pgTable, pgEnum,uuid, boolean, text, timestamp, index, uniqueIndex, varchar, jsonb } from "drizzle-orm/pg-core";
import { users } from "./user.schema.js";

export const UserProfileRolesEnum = pgEnum('user_roles',[
  'USER',
  'ADMIN',
])

export const ProfileStatusEnum = pgEnum('profile_status', [
  'PENDING',
  'APPROVED',
  'REJECTED'
])

export const userProfiles = pgTable('user_profiles', {
  accountId: varchar("account_id",{length: 15}).primaryKey().notNull(),
  userId: uuid('user_id').references(() => users.id, { onDelete: "cascade" }).notNull(),
  role: UserProfileRolesEnum('role').default('USER').notNull(),
  status: ProfileStatusEnum('status').default('PENDING').notNull(),

  verifiedBy: varchar('verified_by', { length: 255 }),
  verifiedAt: timestamp('verified_at'),

  address: jsonb("address").notNull(),

  submittedAt: timestamp('submitted_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
}, (table) => ({
  userIdx: index('profile_user_idx').on(table.userId),
}))

export const ServiceTypeEnum = pgEnum('service_types', [
  'ELECTRICITY_METER',
])

export const services = pgTable('services', {
  id: uuid('id').primaryKey().defaultRandom(),
  profileAccountId: varchar('profile_account_id', { length: 15 }).references(() => userProfiles.accountId, { onDelete: "cascade" }).notNull(),
  serviceType: ServiceTypeEnum('service_type').notNull(),
  identifier: varchar('identifier', { length: 255 }).notNull(),
  
  createdAt: timestamp('created_at').defaultNow(),
  createdBy: varchar('created_by', { length: 255 }).notNull(),
}, (table) => ({
  profileIdx: index('service_profile_idx').on(table.profileAccountId),
  identifierUniqueIdx: uniqueIndex('service_identifier_unique_idx').on(table.serviceType, table.identifier),
}))

