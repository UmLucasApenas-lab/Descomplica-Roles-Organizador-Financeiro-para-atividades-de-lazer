import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  integer,
  boolean,
  numeric,
  date,
  timestamp,
  jsonb,
  unique,
} from 'drizzle-orm/pg-core';
import type { AccessibilityPrefs } from '@descomplica/shared';

export const pixKeyTypeEnum = pgEnum('pix_key_type', [
  'cpf',
  'cnpj',
  'email',
  'phone',
  'random',
]);

export const groupStatusEnum = pgEnum('group_status', ['open', 'settling', 'closed']);

export const groupMemberRoleEnum = pgEnum('group_member_role', ['admin', 'member']);

export const splitTypeEnum = pgEnum('split_type', ['equal', 'custom_fixed', 'by_item']);

export const settlementStatusEnum = pgEnum('settlement_status', [
  'pending',
  'ai_validating',
  'awaiting_collector_review',
  'confirmed',
  'rejected',
]);

export const settlementValidatorEnum = pgEnum('settlement_validator', ['ai', 'collector']);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 120 }).notNull(),
  email: varchar('email', { length: 180 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  accessibilityPrefs: jsonb('accessibility_prefs')
    .$type<AccessibilityPrefs>()
    .notNull()
    .default({ theme: 'system', highContrast: false, fontSize: 'normal' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
});

export const userPixKeys = pgTable('user_pix_keys', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  keyType: pixKeyTypeEnum('key_type').notNull(),
  pixKey: varchar('pix_key', { length: 140 }).notNull(),
  holderName: varchar('holder_name', { length: 120 }).notNull(),
  isPrimary: boolean('is_primary').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const groups = pgTable('groups', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  description: text('description').notNull().default(''),
  inviteCode: varchar('invite_code', { length: 12 }).notNull().unique(),
  status: groupStatusEnum('status').notNull().default('open'),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  eventDate: date('event_date'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const groupMembers = pgTable(
  'group_members',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: groupMemberRoleEnum('role').notNull().default('member'),
    isCollector: boolean('is_collector').notNull().default(false),
    joinedAt: timestamp('joined_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique('group_members_group_user_unique').on(t.groupId, t.userId)],
);

export const expenses = pgTable('expenses', {
  id: uuid('id').defaultRandom().primaryKey(),
  groupId: uuid('group_id')
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  title: varchar('title', { length: 120 }).notNull(),
  establishment: varchar('establishment', { length: 120 }).notNull().default(''),
  splitType: splitTypeEnum('split_type').notNull(),
  subtotalCents: integer('subtotal_cents').notNull(),
  serviceFeeCents: integer('service_fee_cents').notNull().default(0),
  discountCents: integer('discount_cents').notNull().default(0),
  totalCents: integer('total_cents').notNull(),
  receiptImageUrl: text('receipt_image_url'),
  aiRawJson: jsonb('ai_raw_json'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const expensePayers = pgTable('expense_payers', {
  id: uuid('id').defaultRandom().primaryKey(),
  expenseId: uuid('expense_id')
    .notNull()
    .references(() => expenses.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  pixKeyId: uuid('pix_key_id').references(() => userPixKeys.id, { onDelete: 'set null' }),
  amountPaidCents: integer('amount_paid_cents').notNull(),
});

export const expenseItems = pgTable('expense_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  expenseId: uuid('expense_id')
    .notNull()
    .references(() => expenses.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 120 }).notNull(),
  quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull().default('1.000'),
  unitPriceCents: integer('unit_price_cents').notNull(),
  totalCents: integer('total_cents').notNull(),
});

export const itemConsumers = pgTable('item_consumers', {
  id: uuid('id').defaultRandom().primaryKey(),
  itemId: uuid('item_id')
    .notNull()
    .references(() => expenseItems.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  shareWeight: numeric('share_weight', { precision: 5, scale: 2 }).notNull().default('1.00'),
});

export const expenseSplits = pgTable('expense_splits', {
  id: uuid('id').defaultRandom().primaryKey(),
  expenseId: uuid('expense_id')
    .notNull()
    .references(() => expenses.id, { onDelete: 'cascade' }),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  amountOwedCents: integer('amount_owed_cents').notNull(),
  isCustomFixed: boolean('is_custom_fixed').notNull().default(false),
});

export const settlements = pgTable('settlements', {
  id: uuid('id').defaultRandom().primaryKey(),
  groupId: uuid('group_id')
    .notNull()
    .references(() => groups.id, { onDelete: 'cascade' }),
  fromUserId: uuid('from_user_id')
    .notNull()
    .references(() => users.id),
  toUserId: uuid('to_user_id')
    .notNull()
    .references(() => users.id),
  receiverPixKeyId: uuid('receiver_pix_key_id').references(() => userPixKeys.id, {
    onDelete: 'set null',
  }),
  amountCents: integer('amount_cents').notNull(),
  status: settlementStatusEnum('status').notNull().default('pending'),
  proofUrl: text('proof_url'),
  proofFileHash: varchar('proof_file_hash', { length: 128 }),
  pixE2eId: varchar('pix_e2e_id', { length: 128 }).unique(),
  aiConfidenceScore: numeric('ai_confidence_score', { precision: 3, scale: 2 }),
  aiExtractedJson: jsonb('ai_extracted_json'),
  validatedBy: settlementValidatorEnum('validated_by'),
  rejectionReason: text('rejection_reason'),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
});

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
