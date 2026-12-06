import path from 'node:path';
import dotenv from 'dotenv';
import { loadEnv } from './config/env.js';
import { createDb } from './db/index.js';
import { buildApp } from './app.js';

// Load root .env when running via npm workspace
dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config();

async function start() {
  const env = loadEnv();
  const { db, close } = await createDb(env.DATABASE_URL);
  const app = await buildApp({ db, env, logger: true });

  const shutdown = async () => {
    await app.close();
    await close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: env.PORT, host: env.HOST });
}

start().catch((err) => {
  console.error(err);
  process.exit(1);
});
