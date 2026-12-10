import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import bcrypt from 'bcryptjs';
import { eq, isNull, and, or, gt } from 'drizzle-orm';
import {
  registerSchema,
  loginSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateProfileSchema,
  type AccessibilityPrefs,
} from '@descomplica/shared';
import {
  users,
  groupMembers,
  expensePayers,
  settlements,
  passwordResetTokens,
} from '../../db/schema.js';
import { AppError } from '../../plugins/error-handler.js';

const DEFAULT_A11Y: AccessibilityPrefs = {
  theme: 'system',
  highContrast: false,
  fontSize: 'normal',
};

function sanitizeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    accessibilityPrefs: u.accessibilityPrefs ?? DEFAULT_A11Y,
    createdAt: u.createdAt,
  };
}

export async function authRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  const issueTokens = (user: { id: string; email: string; name: string }) => {
    const accessToken = app.jwt.sign(
      { id: user.id, email: user.email, name: user.name, type: 'access' },
      { expiresIn: '15m' },
    );
    const refreshToken = app.jwt.sign(
      { id: user.id, email: user.email, name: user.name, type: 'refresh' },
      { expiresIn: '7d' },
    );
    return { accessToken, refreshToken };
  };

  const setRefreshCookie = (reply: any, refreshToken: string) => {
    const isProd = app.env.NODE_ENV === 'production';
    reply.setCookie('refreshToken', refreshToken, {
      httpOnly: true,
      sameSite: isProd ? 'none' : 'lax',
      secure: isProd,
      path: '/api/auth',
      maxAge: 60 * 60 * 24 * 7,
    });
  };

  r.post(
    '/api/auth/register',
    {
      schema: {
        tags: ['Auth'],
        body: registerSchema,
      },
    },
    async (request, reply) => {
      const email = request.body.email.toLowerCase();
      const existing = await app.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existing.length > 0) {
        throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'Este e-mail já está cadastrado.');
      }

      const passwordHash = await bcrypt.hash(request.body.password, 10);
      const [created] = await app.db
        .insert(users)
        .values({
          name: request.body.name,
          email,
          passwordHash,
          accessibilityPrefs: DEFAULT_A11Y,
        })
        .returning();

      const { accessToken, refreshToken } = issueTokens(created);
      setRefreshCookie(reply, refreshToken);

      return reply.status(201).send({
        user: sanitizeUser(created),
        accessToken,
      });
    },
  );

  r.post(
    '/api/auth/login',
    {
      schema: {
        tags: ['Auth'],
        body: loginSchema,
      },
    },
    async (request, reply) => {
      const email = request.body.email.toLowerCase();
      const [user] = await app.db
        .select()
        .from(users)
        .where(and(eq(users.email, email), isNull(users.deletedAt)))
        .limit(1);

      if (!user) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
      }

      const valid = await bcrypt.compare(request.body.password, user.passwordHash);
      if (!valid) {
        throw new AppError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
      }

      const { accessToken, refreshToken } = issueTokens(user);
      setRefreshCookie(reply, refreshToken);

      return reply.status(200).send({
        user: sanitizeUser(user),
        accessToken,
      });
    },
  );

  r.post(
    '/api/auth/refresh',
    {
      schema: {
        tags: ['Auth'],
      },
    },
    async (request, reply) => {
      const token = request.cookies.refreshToken;
      if (!token) {
        throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Sessão expirada. Faça login novamente.');
      }

      let decoded: { id: string; email: string; name: string; type?: string };
      try {
        decoded = app.jwt.verify(token);
      } catch {
        throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Sessão expirada. Faça login novamente.');
      }

      if (decoded.type !== 'refresh') {
        throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Token de atualização inválido.');
      }

      const [user] = await app.db
        .select()
        .from(users)
        .where(and(eq(users.id, decoded.id), isNull(users.deletedAt)))
        .limit(1);

      if (!user) {
        throw new AppError(401, 'USER_NOT_FOUND', 'Usuário não encontrado.');
      }

      const { accessToken, refreshToken } = issueTokens(user);
      setRefreshCookie(reply, refreshToken);

      return reply.status(200).send({
        user: sanitizeUser(user),
        accessToken,
      });
    },
  );

  r.post(
    '/api/auth/logout',
    {
      schema: {
        tags: ['Auth'],
      },
    },
    async (_request, reply) => {
      reply.clearCookie('refreshToken', { path: '/api/auth' });
      return reply.status(204).send();
    },
  );

  r.post(
    '/api/auth/forgot-password',
    {
      schema: {
        tags: ['Auth'],
        body: forgotPasswordSchema,
      },
    },
    async (request) => {
      const email = request.body.email.toLowerCase();
      const [user] = await app.db
        .select({ id: users.id, name: users.name, email: users.email })
        .from(users)
        .where(and(eq(users.email, email), isNull(users.deletedAt)))
        .limit(1);

      if (user) {
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        const expiresAt = new Date(Date.now() + 30 * 60 * 1000); // 30 minutes

        await app.db.insert(passwordResetTokens).values({
          userId: user.id,
          tokenHash,
          expiresAt,
        });

        const baseUrl =
          app.env.APP_URL?.trim().replace(/\/+$/, '') ||
          app.env.CORS_ORIGIN.split(',')[0].trim().replace(/\/+$/, '');
        const resetUrl = `${baseUrl}/redefinir-senha?token=${rawToken}`;

        await app.emailProvider.sendPasswordReset({
          to: user.email,
          userName: user.name,
          resetUrl,
        });
      }

      // Always return generic response to prevent email enumeration
      return {
        message: 'Se este e-mail estiver cadastrado, enviaremos um link para redefinir sua senha.',
      };
    },
  );

  r.post(
    '/api/auth/reset-password',
    {
      schema: {
        tags: ['Auth'],
        body: resetPasswordSchema,
      },
    },
    async (request) => {
      const tokenHash = crypto.createHash('sha256').update(request.body.token).digest('hex');
      const now = new Date();

      await app.db.transaction(async (tx) => {
        const [record] = await tx
          .select()
          .from(passwordResetTokens)
          .where(
            and(
              eq(passwordResetTokens.tokenHash, tokenHash),
              isNull(passwordResetTokens.usedAt),
              gt(passwordResetTokens.expiresAt, now),
            ),
          )
          .limit(1);

        if (!record) {
          throw new AppError(
            400,
            'INVALID_OR_EXPIRED_TOKEN',
            'Link de redefinição inválido ou expirado. Solicite um novo link.',
          );
        }

        const newHash = await bcrypt.hash(request.body.password, 10);
        await tx
          .update(users)
          .set({ passwordHash: newHash })
          .where(eq(users.id, record.userId));

        await tx
          .update(passwordResetTokens)
          .set({ usedAt: now })
          .where(eq(passwordResetTokens.id, record.id));
      });

      return { message: 'Senha redefinida com sucesso! Agora você já pode entrar.' };
    },
  );

  r.get(
    '/api/users/me',
    {
      onRequest: [app.authenticate],
      schema: { tags: ['Users'] },
    },
    async (request) => {
      const [user] = await app.db
        .select()
        .from(users)
        .where(and(eq(users.id, request.user.id), isNull(users.deletedAt)))
        .limit(1);

      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Usuário não encontrado.');
      }

      return { user: sanitizeUser(user) };
    },
  );

  r.patch(
    '/api/users/me',
    {
      onRequest: [app.authenticate],
      schema: {
        tags: ['Users'],
        body: updateProfileSchema,
      },
    },
    async (request) => {
      const [current] = await app.db
        .select()
        .from(users)
        .where(and(eq(users.id, request.user.id), isNull(users.deletedAt)))
        .limit(1);

      if (!current) {
        throw new AppError(404, 'USER_NOT_FOUND', 'Usuário não encontrado.');
      }

      const updates: Partial<typeof users.$inferInsert> = {};
      if (request.body.name) updates.name = request.body.name;
      if (request.body.password) {
        if (!request.body.currentPassword) {
          throw new AppError(
            400,
            'CURRENT_PASSWORD_REQUIRED',
            'Informe sua senha atual para definir uma nova senha.',
          );
        }
        const validCurrent = await bcrypt.compare(
          request.body.currentPassword,
          current.passwordHash,
        );
        if (!validCurrent) {
          throw new AppError(401, 'INVALID_CURRENT_PASSWORD', 'A senha atual informada está incorreta.');
        }
        updates.passwordHash = await bcrypt.hash(request.body.password, 10);
      }
      if (request.body.accessibilityPrefs) {
        updates.accessibilityPrefs = {
          ...(current.accessibilityPrefs ?? DEFAULT_A11Y),
          ...request.body.accessibilityPrefs,
        };
      }

      const [updated] = await app.db
        .update(users)
        .set(updates)
        .where(eq(users.id, current.id))
        .returning();

      return { user: sanitizeUser(updated) };
    },
  );

  r.delete(
    '/api/users/me',
    {
      onRequest: [app.authenticate],
      schema: { tags: ['Users'] },
    },
    async (request, reply) => {
      const userId = request.user.id;
      const [hasMembers, hasPayers, hasSettlements] = await Promise.all([
        app.db.select({ id: groupMembers.id }).from(groupMembers).where(eq(groupMembers.userId, userId)).limit(1),
        app.db.select({ id: expensePayers.id }).from(expensePayers).where(eq(expensePayers.userId, userId)).limit(1),
        app.db
          .select({ id: settlements.id })
          .from(settlements)
          .where(or(eq(settlements.fromUserId, userId), eq(settlements.toUserId, userId)))
          .limit(1),
      ]);

      if (hasMembers.length > 0 || hasPayers.length > 0 || hasSettlements.length > 0) {
        await app.db
          .update(users)
          .set({
            name: 'Usuário removido',
            email: `deleted-${userId}@anon.invalid`,
            deletedAt: new Date(),
          })
          .where(eq(users.id, userId));
      } else {
        await app.db.delete(users).where(eq(users.id, userId));
      }

      reply.clearCookie('refreshToken', { path: '/api/auth' });
      return reply.status(204).send();
    },
  );
}
