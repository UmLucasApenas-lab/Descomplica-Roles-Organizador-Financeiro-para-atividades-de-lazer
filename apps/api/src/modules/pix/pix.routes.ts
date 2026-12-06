import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import {
  createPixKeySchema,
  updatePixKeySchema,
  normalizePixKey,
} from '@descomplica/shared';
import { userPixKeys } from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';

export async function pixRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/api/pix-keys',
    {
      onRequest: [app.authenticate],
      schema: { tags: ['Pix'] },
    },
    async (request) => {
      const keys = await app.db
        .select()
        .from(userPixKeys)
        .where(eq(userPixKeys.userId, request.user.id))
        .orderBy(desc(userPixKeys.isPrimary), desc(userPixKeys.createdAt));

      return { pixKeys: keys };
    },
  );

  r.post(
    '/api/pix-keys',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Pix'],
        body: createPixKeySchema,
      },
    },
    async (request, reply) => {
      const userId = request.user.id;
      const normalizedKey = normalizePixKey(request.body.keyType, request.body.pixKey);

      const created = await app.db.transaction(async (tx) => {
        const existing = await tx
          .select({ id: userPixKeys.id })
          .from(userPixKeys)
          .where(eq(userPixKeys.userId, userId));

        const shouldBePrimary = existing.length === 0 ? true : Boolean(request.body.isPrimary);

        if (shouldBePrimary && existing.length > 0) {
          await tx
            .update(userPixKeys)
            .set({ isPrimary: false })
            .where(eq(userPixKeys.userId, userId));
        }

        const [row] = await tx
          .insert(userPixKeys)
          .values({
            userId,
            keyType: request.body.keyType,
            pixKey: normalizedKey,
            holderName: request.body.holderName,
            isPrimary: shouldBePrimary,
          })
          .returning();

        return row;
      });

      return reply.status(201).send({ pixKey: created });
    },
  );

  r.patch(
    '/api/pix-keys/:id',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Pix'],
        params: z.object({ id: z.string().uuid() }),
        body: updatePixKeySchema,
      },
    },
    async (request) => {
      const userId = request.user.id;
      const { id } = request.params;

      const updated = await app.db.transaction(async (tx) => {
        const [existing] = await tx
          .select()
          .from(userPixKeys)
          .where(and(eq(userPixKeys.id, id), eq(userPixKeys.userId, userId)))
          .limit(1);

        if (!existing) {
          throw new AppError(404, 'PIX_KEY_NOT_FOUND', 'Chave Pix não encontrada.');
        }

        if (request.body.isPrimary === true) {
          await tx
            .update(userPixKeys)
            .set({ isPrimary: false })
            .where(eq(userPixKeys.userId, userId));
        }

        const [row] = await tx
          .update(userPixKeys)
          .set({
            ...(request.body.holderName ? { holderName: request.body.holderName } : {}),
            ...(request.body.isPrimary !== undefined ? { isPrimary: request.body.isPrimary } : {}),
          })
          .where(and(eq(userPixKeys.id, id), eq(userPixKeys.userId, userId)))
          .returning();

        return row;
      });

      return { pixKey: updated };
    },
  );

  r.delete(
    '/api/pix-keys/:id',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Pix'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const userId = request.user.id;
      const { id } = request.params;

      await app.db.transaction(async (tx) => {
        const [deleted] = await tx
          .delete(userPixKeys)
          .where(and(eq(userPixKeys.id, id), eq(userPixKeys.userId, userId)))
          .returning();

        if (!deleted) {
          throw new AppError(404, 'PIX_KEY_NOT_FOUND', 'Chave Pix não encontrada.');
        }

        if (deleted.isPrimary) {
          const [nextKey] = await tx
            .select()
            .from(userPixKeys)
            .where(eq(userPixKeys.userId, userId))
            .orderBy(desc(userPixKeys.createdAt))
            .limit(1);

          if (nextKey) {
            await tx
              .update(userPixKeys)
              .set({ isPrimary: true })
              .where(eq(userPixKeys.id, nextKey.id));
          }
        }
      });

      return reply.status(204).send();
    },
  );
}
