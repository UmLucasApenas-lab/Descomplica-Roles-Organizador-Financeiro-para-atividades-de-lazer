import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { createExpenseSchema } from '@descomplica/shared';
import {
  groups,
  groupMembers,
  expenses,
  expensePayers,
  expenseItems,
  itemConsumers,
  expenseSplits,
  users,
} from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';
import { calculateSplits } from '../split-engine/split-engine.js';

export async function expensesRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  async function requireMemberAndGroup(groupId: string, userId: string) {
    const [member] = await app.db
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
      .limit(1);

    if (!member) {
      throw new AppError(403, 'NOT_A_MEMBER', 'Você não faz parte deste rolê.');
    }

    const [group] = await app.db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
    if (!group) {
      throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
    }

    return { member, group };
  }

  async function hydrateExpense(expenseId: string) {
    const [exp] = await app.db.select().from(expenses).where(eq(expenses.id, expenseId)).limit(1);
    if (!exp) return null;

    const [payers, splits, items] = await Promise.all([
      app.db
        .select({
          id: expensePayers.id,
          userId: expensePayers.userId,
          pixKeyId: expensePayers.pixKeyId,
          amountPaidCents: expensePayers.amountPaidCents,
          userName: users.name,
        })
        .from(expensePayers)
        .innerJoin(users, eq(users.id, expensePayers.userId))
        .where(eq(expensePayers.expenseId, expenseId)),
      app.db
        .select({
          id: expenseSplits.id,
          userId: expenseSplits.userId,
          amountOwedCents: expenseSplits.amountOwedCents,
          isCustomFixed: expenseSplits.isCustomFixed,
          userName: users.name,
        })
        .from(expenseSplits)
        .innerJoin(users, eq(users.id, expenseSplits.userId))
        .where(eq(expenseSplits.expenseId, expenseId)),
      app.db.select().from(expenseItems).where(eq(expenseItems.expenseId, expenseId)),
    ]);

    const itemIds = items.map((i) => i.id);
    const consumers =
      itemIds.length > 0
        ? await app.db
            .select()
            .from(itemConsumers)
            .where(inArray(itemConsumers.itemId, itemIds))
        : [];

    const consumersByItem = new Map<string, Array<{ userId: string; shareWeight: number }>>();
    for (const c of consumers) {
      const list = consumersByItem.get(c.itemId) ?? [];
      list.push({ userId: c.userId, shareWeight: Number(c.shareWeight) });
      consumersByItem.set(c.itemId, list);
    }

    return {
      ...exp,
      payers,
      splits,
      items: items.map((item) => ({
        ...item,
        quantity: Number(item.quantity),
        consumers: consumersByItem.get(item.id) ?? [],
      })),
    };
  }

  r.get(
    '/api/groups/:id/expenses',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Expenses'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id: groupId } = request.params;
      await requireMemberAndGroup(groupId, request.user.id);

      const list = await app.db
        .select()
        .from(expenses)
        .where(eq(expenses.groupId, groupId))
        .orderBy(desc(expenses.createdAt));

      const hydrated = await Promise.all(list.map((e) => hydrateExpense(e.id)));
      return { expenses: hydrated.filter(Boolean) };
    },
  );

  r.get(
    '/api/groups/:id/expenses/:expenseId',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Expenses'],
        params: z.object({ id: z.string().uuid(), expenseId: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id: groupId, expenseId } = request.params;
      await requireMemberAndGroup(groupId, request.user.id);

      const hydrated = await hydrateExpense(expenseId);
      if (!hydrated || hydrated.groupId !== groupId) {
        throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Despesa não encontrada.');
      }
      return { expense: hydrated };
    },
  );

  r.post(
    '/api/groups/:id/expenses',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Expenses'],
        params: z.object({ id: z.string().uuid() }),
        body: createExpenseSchema,
      },
    },
    async (request, reply) => {
      const { id: groupId } = request.params;
      const { group } = await requireMemberAndGroup(groupId, request.user.id);

      if (group.status !== 'open') {
        throw new AppError(
          409,
          'GROUP_NOT_OPEN',
          'Só é possível adicionar despesas enquanto o rolê estiver aberto.',
        );
      }

      const body = request.body;
      const payersTotal = body.payers.reduce((sum, p) => sum + p.amountPaidCents, 0);
      if (payersTotal !== body.totalCents) {
        throw new AppError(
          422,
          'PAYERS_TOTAL_MISMATCH',
          'A soma dos valores pagos pelos pagadores deve ser exatamente igual ao total da despesa.',
        );
      }

      const splits = calculateSplits({
        splitType: body.splitType,
        subtotalCents: body.subtotalCents,
        serviceFeeCents: body.serviceFeeCents,
        discountCents: body.discountCents,
        totalCents: body.totalCents,
        participantIds: body.participantIds,
        customFixedSplits: body.customFixedSplits,
        items: body.items?.map((i) => ({
          totalCents: i.totalCents,
          consumers: i.consumers,
        })),
      });

      const createdId = await app.db.transaction(async (tx) => {
        const [exp] = await tx
          .insert(expenses)
          .values({
            groupId,
            createdBy: request.user.id,
            title: body.title,
            establishment: body.establishment ?? '',
            splitType: body.splitType,
            subtotalCents: body.subtotalCents,
            serviceFeeCents: body.serviceFeeCents,
            discountCents: body.discountCents,
            totalCents: body.totalCents,
            receiptImageUrl: body.receiptImageUrl ?? null,
            aiRawJson: body.aiRawJson ?? null,
          })
          .returning({ id: expenses.id });

        await tx.insert(expensePayers).values(
          body.payers.map((p) => ({
            expenseId: exp.id,
            userId: p.userId,
            pixKeyId: p.pixKeyId ?? null,
            amountPaidCents: p.amountPaidCents,
          })),
        );

        await tx.insert(expenseSplits).values(
          splits.map((s) => ({
            expenseId: exp.id,
            userId: s.userId,
            amountOwedCents: s.amountOwedCents,
            isCustomFixed: s.isCustomFixed,
          })),
        );

        if (body.items && body.items.length > 0) {
          for (const item of body.items) {
            const [insertedItem] = await tx
              .insert(expenseItems)
              .values({
                expenseId: exp.id,
                name: item.name,
                quantity: item.quantity.toFixed(3),
                unitPriceCents: item.unitPriceCents,
                totalCents: item.totalCents,
              })
              .returning({ id: expenseItems.id });

            await tx.insert(itemConsumers).values(
              item.consumers.map((c) => ({
                itemId: insertedItem.id,
                userId: c.userId,
                shareWeight: c.shareWeight.toFixed(2),
              })),
            );
          }
        }

        return exp.id;
      });

      const hydrated = await hydrateExpense(createdId);
      return reply.status(201).send({ expense: hydrated });
    },
  );

  r.patch(
    '/api/groups/:id/expenses/:expenseId',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Expenses'],
        params: z.object({ id: z.string().uuid(), expenseId: z.string().uuid() }),
        body: createExpenseSchema,
      },
    },
    async (request) => {
      const { id: groupId, expenseId } = request.params;
      const { member, group } = await requireMemberAndGroup(groupId, request.user.id);

      if (group.status !== 'open') {
        throw new AppError(
          409,
          'GROUP_NOT_OPEN',
          'Só é possível editar despesas enquanto o rolê estiver aberto.',
        );
      }

      const [existing] = await app.db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.groupId, groupId)))
        .limit(1);

      if (!existing) {
        throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Despesa não encontrada.');
      }

      if (existing.createdBy !== request.user.id && member.role !== 'admin') {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Apenas quem lançou a despesa ou um administrador pode editá-la.',
        );
      }

      const body = request.body;
      const payersTotal = body.payers.reduce((sum, p) => sum + p.amountPaidCents, 0);
      if (payersTotal !== body.totalCents) {
        throw new AppError(
          422,
          'PAYERS_TOTAL_MISMATCH',
          'A soma dos valores pagos pelos pagadores deve ser exatamente igual ao total da despesa.',
        );
      }

      const splits = calculateSplits({
        splitType: body.splitType,
        subtotalCents: body.subtotalCents,
        serviceFeeCents: body.serviceFeeCents,
        discountCents: body.discountCents,
        totalCents: body.totalCents,
        participantIds: body.participantIds,
        customFixedSplits: body.customFixedSplits,
        items: body.items?.map((i) => ({
          totalCents: i.totalCents,
          consumers: i.consumers,
        })),
      });

      await app.db.transaction(async (tx) => {
        await tx
          .update(expenses)
          .set({
            title: body.title,
            establishment: body.establishment ?? '',
            splitType: body.splitType,
            subtotalCents: body.subtotalCents,
            serviceFeeCents: body.serviceFeeCents,
            discountCents: body.discountCents,
            totalCents: body.totalCents,
            receiptImageUrl: body.receiptImageUrl ?? null,
            aiRawJson: body.aiRawJson ?? null,
          })
          .where(eq(expenses.id, expenseId));

        await tx.delete(expensePayers).where(eq(expensePayers.expenseId, expenseId));
        await tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, expenseId));
        await tx.delete(expenseItems).where(eq(expenseItems.expenseId, expenseId));

        await tx.insert(expensePayers).values(
          body.payers.map((p) => ({
            expenseId,
            userId: p.userId,
            pixKeyId: p.pixKeyId ?? null,
            amountPaidCents: p.amountPaidCents,
          })),
        );

        await tx.insert(expenseSplits).values(
          splits.map((s) => ({
            expenseId,
            userId: s.userId,
            amountOwedCents: s.amountOwedCents,
            isCustomFixed: s.isCustomFixed,
          })),
        );

        if (body.items && body.items.length > 0) {
          for (const item of body.items) {
            const [insertedItem] = await tx
              .insert(expenseItems)
              .values({
                expenseId,
                name: item.name,
                quantity: item.quantity.toFixed(3),
                unitPriceCents: item.unitPriceCents,
                totalCents: item.totalCents,
              })
              .returning({ id: expenseItems.id });

            await tx.insert(itemConsumers).values(
              item.consumers.map((c) => ({
                itemId: insertedItem.id,
                userId: c.userId,
                shareWeight: c.shareWeight.toFixed(2),
              })),
            );
          }
        }
      });

      const hydrated = await hydrateExpense(expenseId);
      return { expense: hydrated };
    },
  );

  r.delete(
    '/api/groups/:id/expenses/:expenseId',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Expenses'],
        params: z.object({ id: z.string().uuid(), expenseId: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const { id: groupId, expenseId } = request.params;
      const { member, group } = await requireMemberAndGroup(groupId, request.user.id);

      if (group.status !== 'open') {
        throw new AppError(
          409,
          'GROUP_NOT_OPEN',
          'Só é possível remover despesas enquanto o rolê estiver aberto.',
        );
      }

      const [existing] = await app.db
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, expenseId), eq(expenses.groupId, groupId)))
        .limit(1);

      if (!existing) {
        throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Despesa não encontrada.');
      }

      if (existing.createdBy !== request.user.id && member.role !== 'admin') {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Apenas quem lançou a despesa ou um administrador pode removê-la.',
        );
      }

      await app.db.delete(expenses).where(eq(expenses.id, expenseId));
      return reply.status(204).send();
    },
  );
}
