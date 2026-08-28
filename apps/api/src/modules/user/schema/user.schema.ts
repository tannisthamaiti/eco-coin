import { pgTable, uuid, text, pgEnum, timestamp, index, uniqueIndex, varchar } from "drizzle-orm/pg-core";

export const UserStatusEnum = pgEnum('user_status', ['ACTIVE', 'CLOSED', 'BANNED']);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  phone: text('phone').notNull().unique(),
  email: text('email'),
  password: text('password').notNull(),
  status: UserStatusEnum('status').default('ACTIVE').notNull(),

  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
}, (table) => ({
  phoneIdx: index('user_phone_idx').on(table.phone),
  emailIdx: uniqueIndex('user_email_idx').on(table.email)
}))