import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './error-handler.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthUser & { type?: 'access' | 'refresh' };
    user: AuthUser & { type?: 'access' | 'refresh' };
  }
}

declare module 'fastify' {
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

export function registerAuthDecorator(app: FastifyInstance) {
  app.decorate('authenticate', async (request: FastifyRequest, _reply: FastifyReply) => {
    try {
      await request.jwtVerify();
      if (request.user.type && request.user.type !== 'access') {
        throw new AppError(401, 'INVALID_TOKEN', 'Token de acesso inválido.');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(401, 'UNAUTHORIZED', 'Autenticação necessária.');
    }
  });
}
