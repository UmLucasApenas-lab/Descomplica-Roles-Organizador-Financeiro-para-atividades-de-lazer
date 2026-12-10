import { z } from 'zod';
import { validatePixKey } from './pix.js';

export const pixKeyTypeSchema = z.enum(['cpf', 'cnpj', 'email', 'phone', 'random']);
export const groupStatusSchema = z.enum(['open', 'settling', 'closed']);
export const groupMemberRoleSchema = z.enum(['admin', 'member']);
export const splitTypeSchema = z.enum(['equal', 'custom_fixed', 'by_item']);
export const settlementStatusSchema = z.enum([
  'pending',
  'ai_validating',
  'awaiting_collector_review',
  'confirmed',
  'rejected',
]);

export type GroupStatus = z.infer<typeof groupStatusSchema>;
export type GroupMemberRole = z.infer<typeof groupMemberRoleSchema>;
export type SplitType = z.infer<typeof splitTypeSchema>;
export type SettlementStatus = z.infer<typeof settlementStatusSchema>;

export const accessibilityPrefsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).default('system'),
  highContrast: z.boolean().default(false),
  fontSize: z.enum(['normal', 'large']).default('normal'),
});

export type AccessibilityPrefs = z.infer<typeof accessibilityPrefsSchema>;

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome completo').max(120),
  email: z.string().trim().email('E-mail inválido').max(180),
  password: z.string().min(6, 'A senha deve ter pelo menos 6 caracteres').max(100),
});

export const loginSchema = z.object({
  email: z.string().trim().email('E-mail inválido'),
  password: z.string().min(1, 'Informe a senha'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('E-mail inválido'),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16, 'Token de redefinição inválido'),
  password: z.string().min(6, 'A nova senha deve ter pelo menos 6 caracteres').max(100),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  currentPassword: z.string().min(1).max(100).optional(),
  password: z.string().min(6, 'A nova senha deve ter pelo menos 6 caracteres').max(100).optional(),
  accessibilityPrefs: accessibilityPrefsSchema.partial().optional(),
});

export const createPixKeySchema = z
  .object({
    keyType: pixKeyTypeSchema,
    pixKey: z.string().trim().min(3).max(140),
    holderName: z.string().trim().min(2, 'Informe o nome do titular').max(120),
    isPrimary: z.boolean().optional().default(false),
  })
  .refine((data) => validatePixKey(data.keyType, data.pixKey), {
    message: 'Formato de chave Pix inválido para o tipo selecionado',
    path: ['pixKey'],
  });

export const updatePixKeySchema = z.object({
  holderName: z.string().trim().min(2).max(120).optional(),
  isPrimary: z.boolean().optional(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do rolê').max(100),
  description: z.string().trim().max(500).optional().default(''),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD')
    .optional(),
});

export const joinGroupSchema = z.object({
  inviteCode: z.string().trim().min(4).max(12),
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  eventDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  status: groupStatusSchema.optional(),
});

export const updateGroupMemberSchema = z.object({
  role: groupMemberRoleSchema.optional(),
  isCollector: z.boolean().optional(),
});

export const expensePayerInputSchema = z.object({
  userId: z.string().uuid(),
  pixKeyId: z.string().uuid().nullable().optional(),
  amountPaidCents: z.number().int().positive(),
});

export const expenseItemInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantity: z.number().positive().default(1),
  unitPriceCents: z.number().int().nonnegative(),
  totalCents: z.number().int().positive(),
  consumers: z
    .array(
      z.object({
        userId: z.string().uuid(),
        shareWeight: z.number().positive().default(1),
      }),
    )
    .min(1, 'Cada item precisa de pelo menos um consumidor'),
});

export const createExpenseSchema = z.object({
  title: z.string().trim().min(2, 'Informe um título para a despesa').max(120),
  establishment: z.string().trim().max(120).optional().default(''),
  splitType: splitTypeSchema,
  subtotalCents: z.number().int().positive(),
  serviceFeeCents: z.number().int().nonnegative().default(0),
  discountCents: z.number().int().nonnegative().default(0),
  totalCents: z.number().int().positive(),
  payers: z.array(expensePayerInputSchema).min(1, 'Informe pelo menos um pagador'),
  participantIds: z.array(z.string().uuid()).optional(),
  customFixedSplits: z
    .array(
      z.object({
        userId: z.string().uuid(),
        amountOwedCents: z.number().int().nonnegative(),
      }),
    )
    .optional(),
  items: z.array(expenseItemInputSchema).optional(),
  receiptImageUrl: z.string().max(500).nullable().optional(),
  aiRawJson: z.unknown().optional(),
});

export const rejectSettlementSchema = z.object({
  reason: z.string().trim().min(3, 'Informe o motivo da rejeição').max(300),
});
