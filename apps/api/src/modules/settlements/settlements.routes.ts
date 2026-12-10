import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, desc, eq, inArray, ne, or } from 'drizzle-orm';
import { generateBrCode, rejectSettlementSchema } from '@descomplica/shared';
import {
  groups,
  groupMembers,
  settlements,
  users,
  userPixKeys,
} from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';

export async function settlementsRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  async function enrichSettlements(rows: Array<typeof settlements.$inferSelect>) {
    if (rows.length === 0) return [];

    const userIds = Array.from(
      new Set(rows.flatMap((s) => [s.fromUserId, s.toUserId])),
    );
    const collectorIds = Array.from(new Set(rows.map((s) => s.toUserId)));
    const pixKeyIds = Array.from(
      new Set(rows.map((s) => s.receiverPixKeyId).filter((id): id is string => Boolean(id))),
    );
    const groupIds = Array.from(new Set(rows.map((s) => s.groupId)));

    const [userRows, pixRows, collectorPixRows, groupRows] = await Promise.all([
      app.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, userIds)),
      pixKeyIds.length > 0
        ? app.db.select().from(userPixKeys).where(inArray(userPixKeys.id, pixKeyIds))
        : Promise.resolve([]),
      collectorIds.length > 0
        ? app.db
            .select()
            .from(userPixKeys)
            .where(inArray(userPixKeys.userId, collectorIds))
            .orderBy(desc(userPixKeys.isPrimary), desc(userPixKeys.createdAt))
        : Promise.resolve([]),
      app.db
        .select({ id: groups.id, name: groups.name, status: groups.status })
        .from(groups)
        .where(inArray(groups.id, groupIds)),
    ]);

    const userMap = new Map(userRows.map((u) => [u.id, u.name]));
    const pixMap = new Map(pixRows.map((p) => [p.id, p]));
    const fallbackPixByUser = new Map<string, typeof userPixKeys.$inferSelect>();
    for (const p of collectorPixRows) {
      if (!fallbackPixByUser.has(p.userId)) {
        fallbackPixByUser.set(p.userId, p);
      }
    }
    const groupMap = new Map(groupRows.map((g) => [g.id, g]));

    return rows.map((s) => {
      const pix =
        (s.receiverPixKeyId ? pixMap.get(s.receiverPixKeyId) : null) ??
        fallbackPixByUser.get(s.toUserId) ??
        null;
      const group = groupMap.get(s.groupId);
      const brCode = pix
        ? generateBrCode({
            pixKey: pix.pixKey,
            holderName: pix.holderName,
            amountCents: s.amountCents,
            txId: s.id.replace(/-/g, '').slice(0, 20),
          })
        : null;

      return {
        id: s.id,
        groupId: s.groupId,
        groupName: group?.name ?? '',
        groupStatus: group?.status ?? 'settling',
        fromUserId: s.fromUserId,
        fromUserName: userMap.get(s.fromUserId) ?? 'Participante',
        toUserId: s.toUserId,
        toUserName: userMap.get(s.toUserId) ?? 'Cobrador',
        amountCents: s.amountCents,
        status: s.status,
        rejectionReason: s.rejectionReason,
        paidAt: s.paidAt,
        confirmedAt: s.confirmedAt,
        validatedBy: s.validatedBy,
        hasProof: Boolean(s.proofUrl),
        aiConfidenceScore: s.aiConfidenceScore ? Number(s.aiConfidenceScore) : null,
        aiExtractedJson: s.aiExtractedJson ?? null,
        pixKey: pix
          ? {
              id: pix.id,
              keyType: pix.keyType,
              pixKey: pix.pixKey,
              holderName: pix.holderName,
            }
          : null,
        brCode,
      };
    });
  }

  r.get(
    '/api/dashboard',
    {
      onRequest: [app.authenticate],
      schema: { tags: ['Dashboard'] },
    },
    async (request) => {
      const userId = request.user.id;

      // STRICT PRIVACY: only settlements where current user is debtor or collector
      const myRows = await app.db
        .select()
        .from(settlements)
        .where(
          and(
            or(eq(settlements.fromUserId, userId), eq(settlements.toUserId, userId)),
            ne(settlements.status, 'confirmed'),
          ),
        );

      const enriched = await enrichSettlements(myRows);
      const myDebts = enriched.filter((s) => s.fromUserId === userId);
      const myReceivables = enriched.filter((s) => s.toUserId === userId);

      const totalOwedCents = myDebts.reduce((sum, s) => sum + s.amountCents, 0);
      const totalToReceiveCents = myReceivables.reduce((sum, s) => sum + s.amountCents, 0);

      const myGroups = await app.db
        .select({
          group: groups,
          role: groupMembers.role,
          isCollector: groupMembers.isCollector,
        })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .where(eq(groupMembers.userId, userId))
        .orderBy(desc(groups.createdAt));

      return {
        totalOwedCents,
        totalToReceiveCents,
        myDebts,
        myReceivables,
        groups: myGroups.map((g) => ({
          ...g.group,
          myRole: g.role,
          myIsCollector: g.isCollector,
        })),
      };
    },
  );

  r.get(
    '/api/groups/:id/settlements',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Settlements'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id: groupId } = request.params;
      const userId = request.user.id;

      const [membership] = await app.db
        .select()
        .from(groupMembers)
        .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)))
        .limit(1);

      if (!membership) {
        throw new AppError(403, 'NOT_A_MEMBER', 'Você não faz parte deste rolê.');
      }

      const [group] = await app.db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
      if (!group) {
        throw new AppError(404, 'GROUP_NOT_FOUND', 'Rolê não encontrado.');
      }

      // STRICT PRIVACY INVARIANT (RF18 / RNF04)
      const rows = await app.db
        .select()
        .from(settlements)
        .where(
          and(
            eq(settlements.groupId, groupId),
            or(eq(settlements.fromUserId, userId), eq(settlements.toUserId, userId)),
          ),
        );

      const enriched = await enrichSettlements(rows);

      return {
        groupStatus: group.status,
        myDebts: enriched.filter((s) => s.fromUserId === userId),
        myReceivables: enriched.filter((s) => s.toUserId === userId),
        closedSummary:
          group.status === 'closed'
            ? { message: 'Todos os pagamentos deste rolê foram confirmados e o rolê foi encerrado.' }
            : null,
      };
    },
  );

  r.post(
    '/api/settlements/:id/mark-paid',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Settlements'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id } = request.params;
      const userId = request.user.id;

      const [row] = await app.db.select().from(settlements).where(eq(settlements.id, id)).limit(1);
      if (!row) {
        throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Acerto não encontrado.');
      }
      if (row.fromUserId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Apenas o devedor pode informar este pagamento.');
      }
      if (row.status !== 'pending' && row.status !== 'rejected') {
        throw new AppError(409, 'INVALID_STATUS', 'Este pagamento já foi enviado ou confirmado.');
      }

      const [updated] = await app.db
        .update(settlements)
        .set({
          status: 'awaiting_collector_review',
          rejectionReason: null,
          paidAt: new Date(),
        })
        .where(eq(settlements.id, id))
        .returning();

      return { settlement: updated };
    },
  );

  r.delete(
    '/api/settlements/:id/mark-paid',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Settlements'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id } = request.params;
      const userId = request.user.id;

      const [row] = await app.db.select().from(settlements).where(eq(settlements.id, id)).limit(1);
      if (!row) {
        throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Acerto não encontrado.');
      }
      if (row.fromUserId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Apenas o devedor pode cancelar o envio.');
      }
      if (row.status !== 'awaiting_collector_review') {
        throw new AppError(
          409,
          'INVALID_STATUS',
          'Só é possível cancelar enquanto o pagamento aguarda conferência.',
        );
      }

      const [updated] = await app.db
        .update(settlements)
        .set({
          status: 'pending',
          paidAt: null,
        })
        .where(eq(settlements.id, id))
        .returning();

      return { settlement: updated };
    },
  );

  r.post(
    '/api/settlements/:id/confirm',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Settlements'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request) => {
      const { id } = request.params;
      const userId = request.user.id;

      const result = await app.db.transaction(async (tx) => {
        const [row] = await tx.select().from(settlements).where(eq(settlements.id, id)).limit(1);
        if (!row) {
          throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Acerto não encontrado.');
        }
        if (row.toUserId !== userId) {
          throw new AppError(403, 'FORBIDDEN', 'Apenas o cobrador responsável pode confirmar.');
        }
        if (row.status === 'confirmed') {
          throw new AppError(409, 'ALREADY_CONFIRMED', 'Este pagamento já está confirmado.');
        }

        const [updated] = await tx
          .update(settlements)
          .set({
            status: 'confirmed',
            validatedBy: 'collector',
            rejectionReason: null,
            confirmedAt: new Date(),
          })
          .where(eq(settlements.id, id))
          .returning();

        // Check RF19: auto-close group when 100% of settlements are confirmed
        const remaining = await tx
          .select({ id: settlements.id })
          .from(settlements)
          .where(and(eq(settlements.groupId, row.groupId), ne(settlements.status, 'confirmed')))
          .limit(1);

        let groupStatus: 'settling' | 'closed' = 'settling';
        if (remaining.length === 0) {
          await tx
            .update(groups)
            .set({ status: 'closed' })
            .where(eq(groups.id, row.groupId));
          groupStatus = 'closed';
        }

        return { settlement: updated, groupStatus };
      });

      return result;
    },
  );

  r.post(
    '/api/settlements/:id/reject',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Settlements'],
        params: z.object({ id: z.string().uuid() }),
        body: rejectSettlementSchema,
      },
    },
    async (request) => {
      const { id } = request.params;
      const userId = request.user.id;

      const [row] = await app.db.select().from(settlements).where(eq(settlements.id, id)).limit(1);
      if (!row) {
        throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Acerto não encontrado.');
      }
      if (row.toUserId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Apenas o cobrador responsável pode rejeitar.');
      }
      if (row.status === 'confirmed') {
        throw new AppError(409, 'ALREADY_CONFIRMED', 'Não é possível rejeitar um pagamento confirmado.');
      }

      const [updated] = await app.db
        .update(settlements)
        .set({
          status: 'rejected',
          rejectionReason: request.body.reason,
        })
        .where(eq(settlements.id, id))
        .returning();

      return { settlement: updated };
    },
  );
}
