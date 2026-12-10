import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../app.js';
import { createTestDb } from '../../../db/test-db.js';

describe('Groups (Rolês) & Members API', () => {
  let app: FastifyInstance;
  let closeDb: () => Promise<void>;

  beforeAll(async () => {
    const testDb = await createTestDb();
    closeDb = testDb.close;
    app = await buildApp({ db: testDb.db, env: { NODE_ENV: 'test' } });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  async function registerUser(name: string, email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name, email, password: 'password123' },
    });
    return res.json() as { user: { id: string; name: string }; accessToken: string };
  }

  it('creates group with invite code, joins by code, promotes multiple collectors and closes zero-balance group directly', async () => {
    const ana = await registerUser('Ana', 'ana-g@teste.com');
    const bruno = await registerUser('Bruno', 'bruno-g@teste.com');

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { name: 'Churrasco da Galera', description: 'Sábado', eventDate: '2026-12-20' },
    });
    expect(createRes.statusCode).toBe(201);
    const group = createRes.json().group;
    expect(group.inviteCode.length).toBeLessThanOrEqual(12);
    expect(group.status).toBe('open');

    // Join case-insensitively
    const joinRes = await app.inject({
      method: 'POST',
      url: '/api/groups/join',
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: { inviteCode: group.inviteCode.toLowerCase() },
    });
    expect(joinRes.statusCode).toBe(200);

    // Invalid invite code -> 404
    const badJoin = await app.inject({
      method: 'POST',
      url: '/api/groups/join',
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: { inviteCode: 'NOPE-9999' },
    });
    expect(badJoin.statusCode).toBe(404);

    // Fetch group details & members
    const details = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(details.statusCode).toBe(200);
    const brunoMember = details.json().members.find((m: any) => m.userId === bruno.user.id);
    expect(brunoMember.isCollector).toBe(false);

    // Non-admin cannot promote collector
    const forbidden = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}/members/${brunoMember.id}`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: { isCollector: true },
    });
    expect(forbidden.statusCode).toBe(403);

    // Admin promotes Bruno as second collector
    const promote = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}/members/${brunoMember.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { isCollector: true },
    });
    expect(promote.statusCode).toBe(200);
    expect(promote.json().member.isCollector).toBe(true);

    // Voluntary leave with zero balance succeeds
    const leave = await app.inject({
      method: 'DELETE',
      url: `/api/groups/${group.id}/members/me`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
    });
    expect(leave.statusCode).toBe(204);

    // Transition open -> settling with zero balances closes directly (Review Focus #3)
    const settleZero = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { status: 'settling' },
    });
    expect(settleZero.statusCode).toBe(200);
    expect(settleZero.json().group.status).toBe('closed');

    // Admin can reopen a closed group back to open
    const reopen = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { status: 'open' },
    });
    expect(reopen.statusCode).toBe(200);
    expect(reopen.json().group.status).toBe('open');
  });

  it('supports multiple admins, blocks leaving as last admin, and allows any admin to edit or delete a group', async () => {
    const ana = await registerUser('Ana Multi', 'ana-m@teste.com');
    const bruno = await registerUser('Bruno Multi', 'bruno-m@teste.com');

    // Ana creates two groups
    const g1 = (
      await app.inject({
        method: 'POST',
        url: '/api/groups',
        headers: { authorization: `Bearer ${ana.accessToken}` },
        payload: { name: 'Rolê 1' },
      })
    ).json().group;

    await app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { name: 'Rolê 2' },
    });

    const listRes = await app.inject({
      method: 'GET',
      url: '/api/groups',
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(listRes.json().groups).toHaveLength(2);

    // Bruno joins Rolê 1
    await app.inject({
      method: 'POST',
      url: '/api/groups/join',
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: { inviteCode: g1.inviteCode },
    });

    // Ana cannot leave while being the sole admin with other members present -> 409
    const blockedLeave = await app.inject({
      method: 'DELETE',
      url: `/api/groups/${g1.id}/members/me`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(blockedLeave.statusCode).toBe(409);

    // Promote Bruno to second admin
    const details = await app.inject({
      method: 'GET',
      url: `/api/groups/${g1.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    const brunoMember = details.json().members.find((m: any) => m.userId === bruno.user.id);

    const promoteAdmin = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${g1.id}/members/${brunoMember.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { role: 'admin' },
    });
    expect(promoteAdmin.statusCode).toBe(200);
    expect(promoteAdmin.json().member.role).toBe('admin');

    // Bruno (as second admin) can edit and delete Rolê 1
    const editByBruno = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${g1.id}`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: { name: 'Rolê 1 Editado', description: 'Novo local' },
    });
    expect(editByBruno.statusCode).toBe(200);
    expect(editByBruno.json().group.name).toBe('Rolê 1 Editado');

    const delByBruno = await app.inject({
      method: 'DELETE',
      url: `/api/groups/${g1.id}`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
    });
    expect(delByBruno.statusCode).toBe(204);
  });

  it('allows admin to remove an unwanted member from the group', async () => {
    const ana = await registerUser('Ana Kick', 'ana-k@teste.com');
    const intruso = await registerUser('Intruso', 'intruso-k@teste.com');

    const group = (
      await app.inject({
        method: 'POST',
        url: '/api/groups',
        headers: { authorization: `Bearer ${ana.accessToken}` },
        payload: { name: 'Festa Fechada' },
      })
    ).json().group;

    await app.inject({
      method: 'POST',
      url: '/api/groups/join',
      headers: { authorization: `Bearer ${intruso.accessToken}` },
      payload: { inviteCode: group.inviteCode },
    });

    const details = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    const intrusoMember = details.json().members.find((m: any) => m.userId === intruso.user.id);
    const anaMember = details.json().members.find((m: any) => m.userId === ana.user.id);

    // Non-admin cannot remove members
    const forbidden = await app.inject({
      method: 'DELETE',
      url: `/api/groups/${group.id}/members/${anaMember.id}`,
      headers: { authorization: `Bearer ${intruso.accessToken}` },
    });
    expect(forbidden.statusCode).toBe(403);

    // Admin removes unwanted member
    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/groups/${group.id}/members/${intrusoMember.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(removed.statusCode).toBe(204);

    // Removed user can no longer access group
    const afterRemove = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${intruso.accessToken}` },
    });
    expect(afterRemove.statusCode).toBe(403);
  });
});
