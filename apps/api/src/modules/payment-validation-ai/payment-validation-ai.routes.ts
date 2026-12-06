import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { and, eq, ne } from 'drizzle-orm';
import { groups, settlements, userPixKeys, users } from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';
import { computeSha256 } from '../storage/local-storage.js';

const AUTO_CONFIRM_THRESHOLD = 0.85;

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function receiverMatches(
  extractedName: string,
  extractedKey: string,
  expectedName: string,
  expectedKey: string,
): boolean {
  const normExtKey = normalizeText(extractedKey).replace(/[\s.-]/g, '');
  const normExpKey = normalizeText(expectedKey).replace(/[\s.-]/g, '');
  if (normExtKey && normExpKey && (normExtKey.includes(normExpKey) || normExpKey.includes(normExtKey))) {
    return true;
  }

  const extTokens = normalizeText(extractedName).split(/\s+/).filter((t) => t.length >= 2);
  const expTokens = normalizeText(expectedName).split(/\s+/).filter((t) => t.length >= 2);
  if (extTokens.length === 0 || expTokens.length === 0) return false;

  const matched = expTokens.filter((t) => extTokens.includes(t));
  return matched.length >= Math.min(2, expTokens.length) || matched[0] === expTokens[0];
}

export async function paymentValidationAiRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/api/settlements/:id/proof',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['PaymentValidationAI'],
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
        throw new AppError(403, 'FORBIDDEN', 'Apenas o devedor pode enviar comprovante para este acerto.');
      }
      if (row.status === 'confirmed') {
        throw new AppError(409, 'ALREADY_CONFIRMED', 'Este pagamento já está confirmado.');
      }

      const file = await request.file();
      if (!file) {
        throw new AppError(400, 'MISSING_FILE', 'Envie a imagem ou PDF do comprovante Pix.');
      }

      const buffer = await file.toBuffer();
      if (buffer.byteLength === 0) {
        throw new AppError(400, 'EMPTY_FILE', 'O arquivo enviado está vazio.');
      }

      // Anti-fraud check #1: SHA-256 file hash reuse
      const fileHash = computeSha256(buffer);
      const duplicateHash = await app.db
        .select({ id: settlements.id })
        .from(settlements)
        .where(and(eq(settlements.proofFileHash, fileHash), ne(settlements.id, id)))
        .limit(1);

      if (duplicateHash.length > 0) {
        throw new AppError(
          409,
          'DUPLICATE_PROOF_FILE',
          'Este arquivo de comprovante já foi utilizado em outro pagamento.',
        );
      }

      const [receiverUser] = await app.db
        .select({ name: users.name })
        .from(users)
        .where(eq(users.id, row.toUserId))
        .limit(1);

      const receiverPix = row.receiverPixKeyId
        ? (
            await app.db
              .select()
              .from(userPixKeys)
              .where(eq(userPixKeys.id, row.receiverPixKeyId))
              .limit(1)
          )[0] ?? null
        : null;

      const expectedName = receiverPix?.holderName ?? receiverUser?.name ?? '';
      const expectedKey = receiverPix?.pixKey ?? '';

      const extracted = await app.aiProvider.validatePixProof(buffer, file.mimetype, {
        amountCents: row.amountCents,
        receiverName: expectedName,
        receiverPixKey: expectedKey,
      });

      // Anti-fraud check #2: Pix E2E ID uniqueness
      const normalizedE2e = extracted.pixE2eId?.trim() || null;
      if (normalizedE2e) {
        const duplicateE2e = await app.db
          .select({ id: settlements.id })
          .from(settlements)
          .where(and(eq(settlements.pixE2eId, normalizedE2e), ne(settlements.id, id)))
          .limit(1);

        if (duplicateE2e.length > 0) {
          throw new AppError(
            409,
            'DUPLICATE_PIX_E2E_ID',
            'O identificador único (E2E ID) deste comprovante Pix já foi utilizado em outro pagamento.',
          );
        }
      }

      const stored = await app.storage.save('proofs', buffer, file.mimetype);

      const amountOk = extracted.amountCents === row.amountCents;
      const statusOk = extracted.paymentStatus === 'completed';
      const receiverOk = receiverMatches(
        extracted.receiverName,
        extracted.receiverPixKey,
        expectedName,
        expectedKey,
      );
      const confidenceOk = extracted.confidenceScore >= AUTO_CONFIRM_THRESHOLD;

      const autoApprove = amountOk && statusOk && receiverOk && confidenceOk;

      const result = await app.db.transaction(async (tx) => {
        const [updated] = await tx
          .update(settlements)
          .set({
            status: autoApprove ? 'confirmed' : 'awaiting_collector_review',
            proofUrl: stored.key,
            proofFileHash: fileHash,
            pixE2eId: normalizedE2e,
            aiConfidenceScore: extracted.confidenceScore.toFixed(2),
            aiExtractedJson: extracted,
            validatedBy: autoApprove ? 'ai' : null,
            rejectionReason: null,
            paidAt: new Date(),
            confirmedAt: autoApprove ? new Date() : null,
          })
          .where(eq(settlements.id, id))
          .returning();

        let groupStatus: 'settling' | 'closed' = 'settling';
        if (autoApprove) {
          const remaining = await tx
            .select({ id: settlements.id })
            .from(settlements)
            .where(and(eq(settlements.groupId, row.groupId), ne(settlements.status, 'confirmed')))
            .limit(1);

          if (remaining.length === 0) {
            await tx.update(groups).set({ status: 'closed' }).where(eq(groups.id, row.groupId));
            groupStatus = 'closed';
          }
        }

        return { settlement: updated, groupStatus };
      });

      const reasons: string[] = [];
      if (!amountOk) reasons.push('Valor divergente do esperado');
      if (!statusOk) reasons.push('Status do comprovante não está concluído');
      if (!receiverOk) reasons.push('Favorecido/chave Pix divergente do cobrador');
      if (!confidenceOk) reasons.push('Baixa legibilidade/confiança na leitura');

      return {
        ...result,
        aiDecision: {
          autoApproved: autoApprove,
          confidenceScore: extracted.confidenceScore,
          reasons,
          extracted,
        },
        aiMode: app.aiProvider.mode,
      };
    },
  );

  // STRICT PRIVACY: only debtor (from_user_id) or collector (to_user_id) can access proof file
  r.get(
    '/api/settlements/:id/proof',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['PaymentValidationAI'],
        params: z.object({ id: z.string().uuid() }),
      },
    },
    async (request, reply) => {
      const { id } = request.params;
      const userId = request.user.id;

      const [row] = await app.db.select().from(settlements).where(eq(settlements.id, id)).limit(1);
      if (!row) {
        throw new AppError(404, 'SETTLEMENT_NOT_FOUND', 'Acerto não encontrado.');
      }
      if (row.fromUserId !== userId && row.toUserId !== userId) {
        throw new AppError(403, 'FORBIDDEN', 'Você não tem permissão para acessar este comprovante.');
      }
      if (!row.proofUrl) {
        throw new AppError(404, 'PROOF_NOT_FOUND', 'Nenhum comprovante anexado a este acerto.');
      }

      const file = await app.storage.read(row.proofUrl);
      return reply.type(file.mimeType).send(file.buffer);
    },
  );
}
