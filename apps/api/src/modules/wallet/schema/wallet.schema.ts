import { pgTable, uuid, varchar, timestamp, index, integer, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "../../user/schema/user.schema.js";

export const wallets = pgTable('wallets', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id').references(() => users.id, { onDelete: "cascade" }).notNull().unique(),
  address: varchar('address', { length: 42 }).notNull().unique(), // e.g., 0x...
  privyUserId: varchar('privy_user_id', { length: 255 }).notNull(), // e.g., did:privy:...
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow()
}, (table) => ({
  userIdx: index('wallet_user_idx').on(table.userId),
  addressIdx: index('wallet_address_idx').on(table.address),
}));

export const transactions = pgTable('transactions', {
  id: uuid('id').primaryKey().defaultRandom(),
  
  accountId: varchar('account_id', { length: 50 }).notNull(), // Privy ID of user
  userId: uuid('user_id').notNull().references(() => users.id),
  createdByAdminId: uuid('created_by_admin_id').references(() => users.id), // The admin who approved it
  
  amount: integer('amount').notNull(), // Amount of Eco-coins
  type: varchar('type', { length: 20 }).notNull(), // 'CREDIT' or 'DEBIT'
  status: varchar('status', { length: 20 }).notNull().default('PENDING'), // 'PENDING', 'COMPLETED', 'FAILED'
  
  // Idempotency & Tracing
  referenceId: uuid('reference_id').notNull(), // e.g., submission round ID
  referenceType: varchar('reference_type', { length: 50 }).notNull(), // e.g., 'ACTIVITY_REWARD'
  
  // Blockchain Reference
  privyTxHash: varchar('privy_tx_hash', { length: 255 }), // The on-chain transaction hash from Privy
  
  metadata: jsonb('metadata').default({}), // Storing what trees were planted, event info, etc.
  
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull()
}, (table) => ({
  // CRITICAL: This guarantees Idempotency at the DB layer!
  idempotencyIdx: uniqueIndex('transactions_idempotency_idx').on(table.referenceId, table.referenceType),
  accountIdx: index('transactions_account_idx').on(table.accountId),
  dateIdx: index('transactions_date_idx').on(table.createdAt)
}));
