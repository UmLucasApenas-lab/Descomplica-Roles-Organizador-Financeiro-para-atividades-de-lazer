import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import multipart from '@fastify/multipart';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import {
  serializerCompiler,
  validatorCompiler,
  jsonSchemaTransform,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { loadEnv, type Env } from './config/env.js';
import type { DbClient } from './db/index.js';
import { errorHandler } from './plugins/error-handler.js';
import { registerAuthDecorator } from './plugins/auth.js';
import { LocalDiskStorage, type StorageProvider } from './modules/storage/local-storage.js';
import { SupabaseStorage } from './modules/storage/supabase-storage.js';
import { createAiProvider, type AiProvider } from './modules/ai/gemini-client.js';
import { createEmailProvider, type EmailProvider } from './modules/mail/mail.service.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { pixRoutes } from './modules/pix/pix.routes.js';
import { groupsRoutes } from './modules/groups/groups.routes.js';
import { expensesRoutes } from './modules/expenses/expenses.routes.js';
import { settlementsRoutes } from './modules/settlements/settlements.routes.js';
import { receiptAiRoutes } from './modules/receipt-ai/receipt-ai.routes.js';
import { paymentValidationAiRoutes } from './modules/payment-validation-ai/payment-validation-ai.routes.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DbClient;
    env: Env;
    storage: StorageProvider;
    aiProvider: AiProvider;
    emailProvider: EmailProvider;
  }
}

export interface BuildAppOptions {
  db: DbClient;
  env?: Partial<Env>;
  logger?: boolean;
  storage?: StorageProvider;
  aiProvider?: AiProvider;
  emailProvider?: EmailProvider;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const env = loadEnv(options.env);
  const app = Fastify({
    logger: options.logger ?? false,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler);

  app.decorate('db', options.db);
  app.decorate('env', env);

  const defaultStorage: StorageProvider =
    env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY
      ? new SupabaseStorage({
          supabaseUrl: env.SUPABASE_URL,
          serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
          bucket: env.SUPABASE_STORAGE_BUCKET,
        })
      : new LocalDiskStorage(env.UPLOAD_DIR);

  app.decorate('storage', options.storage ?? defaultStorage);
  app.decorate(
    'aiProvider',
    options.aiProvider ??
      createAiProvider({
        groqApiKey: env.GROQ_API_KEY,
        groqModel: env.GROQ_MODEL,
        geminiApiKey: env.GEMINI_API_KEY,
        geminiModel: env.GEMINI_MODEL,
      }),
  );
  app.decorate(
    'emailProvider',
    options.emailProvider ??
      createEmailProvider({
        brevoApiKey: env.BREVO_API_KEY,
        resendApiKey: env.RESEND_API_KEY,
        from: env.EMAIL_FROM,
      }),
  );

  await app.register(cors, {
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
    credentials: true,
  });

  await app.register(cookie);

  await app.register(multipart, {
    limits: {
      fileSize: 10 * 1024 * 1024, // 10 MB
      files: 1,
    },
  });

  await app.register(jwt, {
    secret: env.JWT_SECRET,
  });

  registerAuthDecorator(app);

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Descomplica Rolês API',
        description: 'API REST para organização financeira de atividades de lazer em grupo.',
        version: '2.0.0',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  await app.register(swaggerUi, {
    routePrefix: '/docs',
  });

  app.get('/api/health', async () => ({ status: 'ok' }));

  await app.register(authRoutes);
  await app.register(pixRoutes);
  await app.register(groupsRoutes);
  await app.register(expensesRoutes);
  await app.register(settlementsRoutes);
  await app.register(receiptAiRoutes);
  await app.register(paymentValidationAiRoutes);

  return app;
}
