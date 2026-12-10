import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import {
  createGroupSchema,
  joinGroupSchema,
  updateGroupSchema,
  updateGroupMemberSchema,
} from '@descomplica/shared';
import {
  groups,
  groupMembers,
  users,
  expenses,
  expensePayers,
  expenseSplits,
  settlements,
  userPixKeys,
} from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';
import { generateInviteCode } from './invite-code.js';
import { calculateSettlements } from '../settlement-engine/settlement-engine.js';

export async function groupsRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  async function requireMembership(groupId: string, userId: string) {
    const [member] = await app.db
      .select()
      .from(groupMembers)
      .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
      .limit(1);

    if (!member) {
      throw new AppError(403, 'NOT_A_MEMBER', 'Você não faz parte deste rolê.');
    }
    return member;
  }

  r.get(
    '/api/groups',
    {
      onRequest: [app.authenticate],
      schema: { tags: ['Groups'] },
    },
    async (request) => {
      const rows = await app.db
        .select({
          group: groups,
          role: groupMembers.role,
          isCollector: groupMembers.isCollector,
        })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .where(eq(groupMembers.userId, request.user.id))
        .orderBy(desc(groups.createdAt));

      return {
        groups: rows.map((row) => ({
          ...row.group,
          myRole: row.role,
          myIsCollector: row.isCollector,
        })),
      };
    },
  );

  r.post(
    '/api/groups',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        body: createGroupSchema,
      },
    },
    async (request, reply) => {
      const userId = request.user.id;
      let inviteCode = generateInviteCode(request.body.name);

      for (let attempt = 0; attempt < 5; attempt++) {
        const collision = await app.db
          .select({ id: groups.id })
          .from(groups)
          .where(eq(groups.inviteCode, inviteCode))
          .limit(1);
        if (collision.length === 0) break;
        inviteCode = generateInviteCode(request.body.name);
      }

      const created = await app.db.transaction(async (tx) => {
        const [group] = await tx
          .insert(groups)
          .values({
            name: request.body.name,
            description: request.body.description ?? '',
            eventDate: request.body.eventDate ?? null,
            inviteCode,
            status: 'open',
            createdBy: userId,
          })
          .returning();

        await tx.insert(groupMembers).values({
          groupId: group.id,
          userId,
          role: 'admin',
          isCollector: true,
        });

        return group;
      });

      return reply.status(201).send({ group: created });
    },
  );

  r.post(
    '/api/groups/join',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        body: joinGroupSchema,
      },
    },
    async (request) => {
      const code = request.body.inviteCode.trim().toUpperCase();
      const [group] = await app.db
        .select()
        .from(groups)
        .where(eq(groups.inviteCode, code))
        .limit(1);

      if (!group) {
        throw new AppError(404, 'INVITE_CODE_NOT_FOUND', 'Código de convite não encontrado.');
      }

      if (group.status === 'closed') {
        throw new AppError(409, 'GROUP_CLOSED', 'Este rolê já foi encerrado.');
      }

      const existing = await app.db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, group.id), eq(groupMembers.userId, request.user.id)))
        .limit(1);

      if (existing.length === 0) {
        await app.db.insert(groupMembers).values({
          groupId: group.id,
          userId: request.user.id,
          role: 'member',
          isCollector: false,
        });
      }

      return { group };
    },
  );

  r.get(
    '/api/groups/:id',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id } = request.params;
      const membership = await requireMembership(id, request.user.id);

      const [group] = await app.db.select().from(groups).where(eq(groups.id, id)).limit(1);
      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
      }

      const memberRows = await app.db
        .select({
          id: groupMembers.id,
          userId: groupMembers.userId,
          role: groupMembers.role,
          isCollector: groupMembers.isCollector,
          joinedAt: groupMembers.joinedAt,
          name: users.name,
          email: users.email,
        })
        .from(groupMembers)
        .innerJoin(users, eq(users.id, groupMembers.userId))
        .where(eq(groupMembers.groupId, id));

      const groupExpenses = await app.db
        .select({ totalCents: expenses.totalCents })
        .from(expenses)
        .where(eq(expenses.groupId, id));

      const totalSpentCents = groupExpenses.reduce((sum, e) => sum + e.totalCents, 0);

      return {
        group,
        myMembership: membership,
        members: memberRows,
        totalSpentCents,
        expensesCount: groupExpenses.length,
      };
    },
  );

  r.patch(
    '/api/groups/:id',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid() }),
        body: updateGroupSchema,
      },
    },
    async (request) => {
      const { id } = request.params;
      const membership = await requireMembership(id, request.user.id);
      if (membership.role !== 'admin') {
        throw new AppError(403, 'ADMIN_REQUIRED', 'Apenas administradores podem alterar este rolê.');
      }

      const updatedGroup = await app.db.transaction(async (tx) => {
        const [group] = await tx.select().from(groups).where(eq(groups.id, id)).limit(1);
        if (!group) {
          throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
        }

        let targetStatus = request.body.status ?? group.status;

        if (request.body.status && request.body.status !== group.status) {
          if (request.body.status === 'closed') {
            const pending = await tx
              .select({ id: settlements.id })
              .from(settlements)
              .where(and(eq(settlements.groupId, id), ne(settlements.status, 'confirmed')))
              .limit(1);

            if (pending.length > 0 || group.status === 'open') {
              throw new AppError(
                409,
                'GROUP_HAS_PENDING_SETTLEMENTS',
                'Não é possível encerrar o rolê enquanto houver pagamentos pendentes.',
              );
            }
          }

          if (group.status === 'open' && request.body.status === 'settling') {
            const groupExpenses = await tx
              .select({ id: expenses.id })
              .from(expenses)
              .where(eq(expenses.groupId, id));

            const expenseIds = groupExpenses.map((e) => e.id);
            const payers =
              expenseIds.length > 0
                ? await tx
                    .select()
                    .from(expensePayers)
                    .where(inArray(expensePayers.expenseId, expenseIds))
                : [];
            const splits =
              expenseIds.length > 0
                ? await tx
                    .select()
                    .from(expenseSplits)
                    .where(inArray(expenseSplits.expenseId, expenseIds))
                : [];

            const members = await tx
              .select({ userId: groupMembers.userId })
              .from(groupMembers)
              .where(eq(groupMembers.groupId, id));

            const memberIds = members.map((m) => m.userId);
            const primaryKeys =
              memberIds.length > 0
                ? await tx
                    .select()
                    .from(userPixKeys)
                    .where(and(inArray(userPixKeys.userId, memberIds), eq(userPixKeys.isPrimary, true)))
                : [];

            const primaryPixKeyByUser: Record<string, string> = {};
            for (const pk of primaryKeys) {
              primaryPixKeyByUser[pk.userId] = pk.id;
            }

            const planned = calculateSettlements({
              payers: payers.map((p) => ({
                userId: p.userId,
                amountPaidCents: p.amountPaidCents,
                pixKeyId: p.pixKeyId,
              })),
              splits: splits.map((s) => ({
                userId: s.userId,
                amountOwedCents: s.amountOwedCents,
              })),
              primaryPixKeyByUser,
            });

            await tx.delete(settlements).where(eq(settlements.groupId, id));

            if (planned.length === 0) {
              targetStatus = 'closed';
            } else {
              await tx.insert(settlements).values(
                planned.map((t) => ({
                  groupId: id,
                  fromUserId: t.fromUserId,
                  toUserId: t.toUserId,
                  receiverPixKeyId: t.receiverPixKeyId,
                  amountCents: t.amountCents,
                  status: 'pending' as const,
                })),
              );
              targetStatus = 'settling';
            }
          }

          if (group.status === 'settling' && request.body.status === 'open') {
            const confirmed = await tx
              .select({ id: settlements.id })
              .from(settlements)
              .where(and(eq(settlements.groupId, id), eq(settlements.status, 'confirmed')))
              .limit(1);

            if (confirmed.length > 0) {
              throw new AppError(
                409,
                'GROUP_HAS_CONFIRMED_SETTLEMENTS',
                'Não é possível reabrir um rolê que já possui pagamentos confirmados.',
              );
            }

            await tx.delete(settlements).where(eq(settlements.groupId, id));
            targetStatus = 'open';
          }
        }

        const [row] = await tx
          .update(groups)
          .set({
            ...(request.body.name !== undefined ? { name: request.body.name } : {}),
            ...(request.body.description !== undefined ? { description: request.body.description } : {}),
            ...(request.body.eventDate !== undefined ? { eventDate: request.body.eventDate } : {}),
            status: targetStatus,
          })
          .where(eq(groups.id, id))
          .returning();

        return row;
      });

      return { group: updatedGroup };
    },
  );

  r.post(
    '/api/groups/:id/invite-code/regenerate',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id } = request.params;
      const membership = await requireMembership(id, request.user.id);
      if (membership.role !== 'admin') {
        throw new AppError(403, 'ADMIN_REQUIRED', 'Apenas administradores podem regenerar o código.');
      }

      const [group] = await app.db.select().from(groups).where(eq(groups.id, id)).limit(1);
      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
      }

      const newCode = generateInviteCode(group.name);
      const [updated] = await app.db
        .update(groups)
        .set({ inviteCode: newCode })
        .where(eq(groups.id, id))
        .returning();

      return { group: updated };
    },
  );

  r.patch(
    '/api/groups/:id/members/:memberId',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid(), memberId: z.string().uuid() }),
        body: updateGroupMemberSchema,
      },
    },
    async (request) => {
      const { id, memberId } = request.params;
      const membership = await requireMembership(id, request.user.id);
      if (membership.role !== 'admin') {
        throw new AppError(403, 'ADMIN_REQUIRED', 'Apenas administradores podem alterar permissões.');
      }

      if (request.body.role === 'member') {
        const [target] = await app.db
          .select()
          .from(groupMembers)
          .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, id)))
          .limit(1);

        if (target?.role === 'admin') {
          const admins = await app.db
            .select({ id: groupMembers.id })
            .from(groupMembers)
            .where(and(eq(groupMembers.groupId, id), eq(groupMembers.role, 'admin')));

          if (admins.length <= 1) {
            throw new AppError(
              409,
              'LAST_ADMIN_CANNOT_DEMOTE',
              'O rolê precisa ter pelo menos um administrador ativo.',
            );
          }
        }
      }

      const [updated] = await app.db
        .update(groupMembers)
        .set({
          ...(request.body.role !== undefined ? { role: request.body.role } : {}),
          ...(request.body.isCollector !== undefined ? { isCollector: request.body.isCollector } : {}),
        })
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, id)))
        .returning();

      if (!updated) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'Participante não encontrado neste rolê.');
      }

      return { member: updated };
    },
  );

  r.delete(
    '/api/groups/:id/members/:memberId',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid(), memberId: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const { id, memberId } = request.params;
      const membership = await requireMembership(id, request.user.id);
      if (membership.role !== 'admin') {
        throw new AppError(403, 'ADMIN_REQUIRED', 'Apenas administradores podem remover participantes.');
      }

      const [target] = await app.db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, id)))
        .limit(1);

      if (!target) {
        throw new AppError(404, 'MEMBER_NOT_FOUND', 'Participante não encontrado neste rolê.');
      }

      if (target.userId === request.user.id) {
        throw new AppError(
          400,
          'CANNOT_REMOVE_SELF',
          'Use a opção "Sair do rolê" para remover a si mesmo.',
        );
      }

      // Check unsettled settlements for target
      const pendingSettlements = await app.db
        .select({ id: settlements.id })
        .from(settlements)
        .where(
          and(
            eq(settlements.groupId, id),
            ne(settlements.status, 'confirmed'),
            or(eq(settlements.fromUserId, target.userId), eq(settlements.toUserId, target.userId)),
          ),
        )
        .limit(1);

      if (pendingSettlements.length > 0) {
        throw new AppError(
          409,
          'MEMBER_HAS_PENDING_SETTLEMENTS',
          'Não é possível remover um integrante que possui acertos pendentes.',
        );
      }

      // Check net balance in expenses for target
      const groupExpenses = await app.db
        .select({ id: expenses.id })
        .from(expenses)
        .where(eq(expenses.groupId, id));

      if (groupExpenses.length > 0) {
        const expIds = groupExpenses.map((e) => e.id);
        const [paidRows, owedRows] = await Promise.all([
          app.db
            .select({ amount: expensePayers.amountPaidCents })
            .from(expensePayers)
            .where(and(inArray(expensePayers.expenseId, expIds), eq(expensePayers.userId, target.userId))),
          app.db
            .select({ amount: expenseSplits.amountOwedCents })
            .from(expenseSplits)
            .where(and(inArray(expenseSplits.expenseId, expIds), eq(expenseSplits.userId, target.userId))),
        ]);
        const paid = paidRows.reduce((s, r) => s + r.amount, 0);
        const owed = owedRows.reduce((s, r) => s + r.amount, 0);
        if (paid - owed !== 0) {
          throw new AppError(
            409,
            'MEMBER_HAS_PENDING_BALANCE',
            'Este integrante possui saldo financeiro pendente neste rolê. Ajuste as despesas antes de removê-lo.',
          );
        }
      }

      await app.db
        .delete(groupMembers)
        .where(and(eq(groupMembers.id, memberId), eq(groupMembers.groupId, id)));

      return reply.status(204).send();
    },
  );

  r.delete(
    '/api/groups/:id/members/me',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const userId = request.user.id;
      const myMember = await requireMembership(id, userId);

      // Guardrail: cannot leave as sole admin while other members remain
      if (myMember.role === 'admin') {
        const allMembers = await app.db
          .select({ id: groupMembers.id, role: groupMembers.role })
          .from(groupMembers)
          .where(eq(groupMembers.groupId, id));

        const otherAdmins = allMembers.filter((m) => m.id !== myMember.id && m.role === 'admin');
        if (allMembers.length > 1 && otherAdmins.length === 0) {
          throw new AppError(
            409,
            'PROMOTE_ANOTHER_ADMIN_FIRST',
            'Promova outro integrante a administrador antes de sair deste rolê (ou exclua o rolê).',
          );
        }
      }

      // Check unsettled settlements
      const pendingSettlements = await app.db
        .select({ id: settlements.id })
        .from(settlements)
        .where(
          and(
            eq(settlements.groupId, id),
            ne(settlements.status, 'confirmed'),
            or(eq(settlements.fromUserId, userId), eq(settlements.toUserId, userId)),
          ),
        )
        .limit(1);

      if (pendingSettlements.length > 0) {
        throw new AppError(
          409,
          'PENDING_BALANCE',
          'Você não pode sair do rolê enquanto houver acertos pendentes.',
        );
      }

      // Check net balance in expenses
      const groupExpenses = await app.db
        .select({ id: expenses.id })
        .from(expenses)
        .where(eq(expenses.groupId, id));

      if (groupExpenses.length > 0) {
        const expIds = groupExpenses.map((e) => e.id);
        const [myPaid, myOwed] = await Promise.all([
          app.db
            .select({ amount: expensePayers.amountPaidCents })
            .from(expensePayers)
            .where(and(inArray(expensePayers.expenseId, expIds), eq(expensePayers.userId, userId))),
          app.db
            .select({ amount: expenseSplits.amountOwedCents })
            .from(expenseSplits)
            .where(and(inArray(expenseSplits.expenseId, expIds), eq(expenseSplits.userId, userId))),
        ]);

        const paid = myPaid.reduce((s, r) => s + r.amount, 0);
        const owed = myOwed.reduce((s, r) => s + r.amount, 0);
        if (paid - owed !== 0) {
          throw new AppError(
            409,
            'PENDING_BALANCE',
            'Você possui saldo financeiro diferente de zero neste rolê.',
          );
        }
      }

      await app.db
        .delete(groupMembers)
        .where(and(eq(groupMembers.groupId, id), eq(groupMembers.userId, userId)));

      return reply.status(204).send();
    },
  );

  r.delete(
    '/api/groups/:id',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Groups'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const membership = await requireMembership(id, request.user.id);
      if (membership.role !== 'admin') {
        throw new AppError(403, 'ADMIN_REQUIRED', 'Apenas administradores podem excluir o rolê.');
      }

      await app.db.delete(groups).where(eq(groups.id, id));
      return reply.status(204).send();
    },
  );
}
