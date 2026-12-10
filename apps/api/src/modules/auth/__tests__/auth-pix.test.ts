import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../app.js';
import { createTestDb } from '../../../db/test-db.js';

describe('Auth, Profile & Pix Keys API', () => {
  let app: FastifyInstance;
  let closeDb: () => Promise<void>;
  let sentResetUrls: Array<{ to: string; resetUrl: string }> = [];

  beforeAll(async () => {
    const testDb = await createTestDb();
    closeDb = testDb.close;
    app = await buildApp({
      db: testDb.db,
      env: { NODE_ENV: 'test' },
      emailProvider: {
        async sendPasswordReset(payload) {
          sentResetUrls.push({ to: payload.to, resetUrl: payload.resetUrl });
        },
      },
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  it('registers, prevents duplicate email, logs in, refreshes token and updates profile', async () => {
    const reg = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Ana Silva', email: 'ana@teste.com', password: 'password123' },
    });
    expect(reg.statusCode).toBe(201);
    const regBody = reg.json();
    expect(regBody.user.email).toBe('ana@teste.com');
    expect(regBody.accessToken).toBeTruthy();
    expect(reg.cookies.some((c) => c.name === 'refreshToken')).toBe(true);

    const dup = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Ana 2', email: 'ana@teste.com', password: 'password123' },
    });
    expect(dup.statusCode).toBe(409);

    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'ana@teste.com', password: 'wrong' },
    });
    expect(badLogin.statusCode).toBe(401);

    const login = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'ana@teste.com', password: 'password123' },
    });
    expect(login.statusCode).toBe(200);
    const refreshCookie = login.cookies.find((c) => c.name === 'refreshToken');
    expect(refreshCookie?.value).toBeTruthy();

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: { refreshToken: refreshCookie!.value },
    });
    expect(refreshed.statusCode).toBe(200);
    const token = refreshed.json().accessToken as string;

    const patch = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: 'Ana Carolina',
        accessibilityPrefs: { theme: 'dark', highContrast: true, fontSize: 'large' },
      },
    });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().user.name).toBe('Ana Carolina');
    expect(patch.json().user.accessibilityPrefs).toEqual({
      theme: 'dark',
      highContrast: true,
      fontSize: 'large',
    });

    // Password change requires valid currentPassword
    const badPwdChange = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: 'wrong-password', password: 'newpassword456' },
    });
    expect(badPwdChange.statusCode).toBe(401);

    const goodPwdChange = await app.inject({
      method: 'PATCH',
      url: '/api/users/me',
      headers: { authorization: `Bearer ${token}` },
      payload: { currentPassword: 'password123', password: 'newpassword456' },
    });
    expect(goodPwdChange.statusCode).toBe(200);

    const loginNewPwd = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'ana@teste.com', password: 'newpassword456' },
    });
    expect(loginNewPwd.statusCode).toBe(200);
  });

  it('manages Pix keys with atomic primary toggle and ownership isolation', async () => {
    const regA = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Bruno', email: 'bruno@teste.com', password: 'password123' },
    });
    const tokenA = regA.json().accessToken as string;

    const regB = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name: 'Carla', email: 'carla@teste.com', password: 'password123' },
    });
    const tokenB = regB.json().accessToken as string;

    // Invalid Pix format
    const invalid = await app.inject({
      method: 'POST',
      url: '/api/pix-keys',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { keyType: 'cpf', pixKey: '123', holderName: 'Bruno' },
    });
    expect(invalid.statusCode).toBe(400);

    // First key automatically becomes primary
    const k1 = await app.inject({
      method: 'POST',
      url: '/api/pix-keys',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { keyType: 'email', pixKey: 'bruno@pix.com', holderName: 'Bruno Souza', isPrimary: false },
    });
    expect(k1.statusCode).toBe(201);
    expect(k1.json().pixKey.isPrimary).toBe(true);

    // Second key marked primary atomically unsets first
    const k2 = await app.inject({
      method: 'POST',
      url: '/api/pix-keys',
      headers: { authorization: `Bearer ${tokenA}` },
      payload: { keyType: 'phone', pixKey: '+5511988887777', holderName: 'Bruno Souza', isPrimary: true },
    });
    expect(k2.statusCode).toBe(201);
    expect(k2.json().pixKey.isPrimary).toBe(true);

    const list = await app.inject({
      method: 'GET',
      url: '/api/pix-keys',
      headers: { authorization: `Bearer ${tokenA}` },
    });
    const keys = list.json().pixKeys as Array<{ id: string; isPrimary: boolean }>;
    expect(keys).toHaveLength(2);
    expect(keys.filter((k) => k.isPrimary)).toHaveLength(1);

    // User B cannot delete User A's key
    const delOther = await app.inject({
      method: 'DELETE',
      url: `/api/pix-keys/${k1.json().pixKey.id}`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(delOther.statusCode).toBe(404);

    // User A can delete their secondary key
    const delOwn = await app.inject({
      method: 'DELETE',
      url: `/api/pix-keys/${k1.json().pixKey.id}`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(delOwn.statusCode).toBe(204);
  });

  it('handles secure forgot-password and single-use reset-password flow', async () => {
    sentResetUrls = [];

    // Unknown email still returns 200 without sending email (anti-enumeration)
    const unknownRes = await app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'naoexiste@teste.com' },
    });
    expect(unknownRes.statusCode).toBe(200);
    expect(sentResetUrls).toHaveLength(0);

    // Known email sends reset link
    const knownRes = await app.inject({
      method: 'POST',
      url: '/api/auth/forgot-password',
      payload: { email: 'bruno@teste.com' },
    });
    expect(knownRes.statusCode).toBe(200);
    expect(sentResetUrls).toHaveLength(1);

    const token = new URL(sentResetUrls[0].resetUrl).searchParams.get('token');
    expect(token).toBeTruthy();

    // Invalid token -> 400
    const badReset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token: 'invalid-token-1234567890', password: 'resetPassword99' },
    });
    expect(badReset.statusCode).toBe(400);

    // Valid token -> 200 and allows login with new password
    const okReset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, password: 'resetPassword99' },
    });
    expect(okReset.statusCode).toBe(200);

    const loginReset = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { email: 'bruno@teste.com', password: 'resetPassword99' },
    });
    expect(loginReset.statusCode).toBe(200);

    // Reusing the same token -> 400 (single-use)
    const reuseReset = await app.inject({
      method: 'POST',
      url: '/api/auth/reset-password',
      payload: { token, password: 'anotherPassword99' },
    });
    expect(reuseReset.statusCode).toBe(400);
  });
});
