import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { expenses, groupMembers, groups } from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';

export async function receiptAiRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/api/groups/:id/receipts/upload',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['ReceiptAI'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id: groupId } = request.params;
      const [member] = await app.db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, request.user.id)))
        .limit(1);

      if (!member) {
        throw new AppError(403, 'NOT_A_MEMBER', 'Você não faz parte deste rolê.');
      }

      const [group] = await app.db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
      }
      if (group.status !== 'open') {
        throw new AppError(409, 'GROUP_NOT_OPEN', 'O rolê não está aberto para novas despesas.');
      }

      const file = await request.file();
      if (!file) {
        throw new AppError(400, 'MISSING_FILE', 'Anexe a imagem ou PDF do comprovante da despesa.');
      }

      const buffer = await file.toBuffer();
      if (buffer.byteLength === 0) {
        throw new AppError(400, 'EMPTY_FILE', 'O arquivo enviado está vazio.');
      }

      const stored = await app.storage.save('receipts', buffer, file.mimetype);
      return { receiptImageUrl: stored.key };
    },
  );

  r.post(
    '/api/groups/:id/receipts/scan',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['ReceiptAI'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id: groupId } = request.params;
      const [member] = await app.db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, request.user.id)))
        .limit(1);

      if (!member) {
        throw new AppError(403, 'NOT_A_MEMBER', 'Você não faz parte deste rolê.');
      }

      const [group] = await app.db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
      }
      if (group.status !== 'open') {
        throw new AppError(409, 'GROUP_NOT_OPEN', 'O rolê não está aberto para novas notas.');
      }

      const file = await request.file();
      if (!file) {
        throw new AppError(400, 'MISSING_FILE', 'Envie a foto ou PDF da nota fiscal.');
      }

      const buffer = await file.toBuffer();
      if (buffer.byteLength === 0) {
        throw new AppError(400, 'EMPTY_FILE', 'O arquivo enviado está vazio.');
      }

      const stored = await app.storage.save('receipts', buffer, file.mimetype);
      const extracted = await app.aiProvider.extractReceipt(buffer, file.mimetype);

      // Mathematical validation (items sum vs subtotal / total)
      const warnings: string[] = [];
      const itemsSum = extracted.items.reduce((sum, item) => sum + item.totalCents, 0);
      if (itemsSum !== extracted.subtotalCents) {
        warnings.push(
          `A soma dos itens (${itemsSum}¢) difere do subtotal extraído (${extracted.subtotalCents}¢). Revise os valores antes de salvar.`,
        );
      }
      const computedTotal = extracted.subtotalCents + extracted.serviceFeeCents - extracted.discountCents;
      if (computedTotal !== extracted.totalCents) {
        warnings.push(
          'O total da nota difere de subtotal + taxas - descontos. Ajuste na tela de revisão.',
        );
      }
      if (extracted.items.some((i) => i.lowConfidence)) {
        warnings.push('Alguns itens foram lidos com baixa confiança e estão destacados para revisão.');
      }

      return {
        receiptImageUrl: stored.key,
        extracted,
        warnings,
        aiMode: app.aiProvider.mode,
      };
    },
  );

  r.get(
    '/api/groups/:id/expenses/:expenseId/receipt',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['ReceiptAI'],
        params: z.object({ id: z.string().uuid(), expenseId: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const { id: groupId, expenseId } = request.params;
      const [member] = await app.db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, request.user.id)))
        .limit(1);

      if (!member) {
        throw new AppError(403, 'NOT_A_MEMBER', 'Você não tem permissão para visualizar esta nota.');
      }

      const [expense] = await app.db
        .select({ receiptImageUrl: expenses.receiptImageUrl })
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.groupId, groupId)))
        .limit(1);

      if (!expense || !expense.receiptImageUrl) {
        throw new AppError(404, 'RECEIPT_NOT_FOUND', 'Imagem da nota fiscal não encontrada.');
      }

      const file = await app.storage.read(expense.receiptImageUrl);
      return reply.type(file.mimeType).send(file.buffer);
    },
  );
}
