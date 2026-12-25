import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createFieldService } from '../src/services/field.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports';

function createFieldsMockDb() {
  const fields = [
    {
      id: 1,
      name: 'Sân 7 người - A1',
      type: '7v7',
      status: 'AVAILABLE',
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];
  let nextId = 2;

  return {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields ORDER BY id ASC')) {
        return { rows: [...fields] };
      }

      if (norm.startsWith('SELECT id FROM fields WHERE name = @p1 AND id <> @p2')) {
        return { rows: fields.filter((f) => f.name === params[0] && f.id !== params[1]).map((f) => ({ id: f.id })) };
      }

      if (norm.startsWith('SELECT id FROM fields WHERE name = @p1')) {
        return { rows: fields.filter((f) => f.name === params[0]).map((f) => ({ id: f.id })) };
      }

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields WHERE id = @p1')) {
        return { rows: fields.filter((f) => f.id === params[0]) };
      }

      if (norm.startsWith('INSERT INTO fields')) {
        const [name, type, status] = params;
        const created = {
          id: nextId++,
          name,
          type,
          status,
          created_at: new Date(),
          updated_at: new Date(),
        };
        fields.push(created);
        return { rows: [created] };
      }

      if (norm.startsWith('UPDATE fields SET name = @p2')) {
        const [id, name, type, status] = params;
        const item = fields.find((f) => f.id === id);
        if (!item) return { rows: [] };
        item.name = name;
        item.type = type;
        item.status = status;
        item.updated_at = new Date();
        return { rows: [item] };
      }

      throw new Error(`Unsupported SQL in fields mock: ${norm}`);
    },
  };
}

describe('Fields CRUD API & RBAC', () => {
  let server;
  let baseUrl;
  let ownerToken;
  let staffToken;
  let customerToken;

  before(async () => {
    const fieldService = createFieldService(createFieldsMockDb());
    const app = createApp({ fieldService });

    ownerToken = jwt.sign({ sub: 1, email: 'owner@vnuasports.vn', role: 'OWNER' }, process.env.JWT_SECRET);
    staffToken = jwt.sign({ sub: 2, email: 'staff@vnuasports.vn', role: 'STAFF' }, process.env.JWT_SECRET);
    customerToken = jwt.sign({ sub: 3, email: 'sv@vnua.edu.vn', role: 'CUSTOMER' }, process.env.JWT_SECRET);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('lists fields (200)', async () => {
    const res = await fetch(`${baseUrl}/fields`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.length, 1);
    assert.equal(body.data[0].name, 'Sân 7 người - A1');
  });

  it('blocks unauthenticated (401), CUSTOMER (403), STAFF (403) on POST/PATCH', async () => {
    const noAuth = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Sân mới', players: 5 }),
    });
    assert.equal(noAuth.status, 401);

    const cust = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ name: 'Sân mới', players: 5 }),
    });
    assert.equal(cust.status, 403);

    const staff = await fetch(`${baseUrl}/fields/1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staffToken}` },
      body: JSON.stringify({ name: 'Sân sửa' }),
    });
    assert.equal(staff.status, 403);
  });

  it('allows OWNER to create (201), reject duplicate (409), reject invalid (400), update (200), and return 404 for missing ID', async () => {
    const badCreate = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: '', players: 9 }),
    });
    assert.equal(badCreate.status, 400);

    const created = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Sân 5 người - Test', players: 5 }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.data.type, '5v5');
    const newId = createdBody.data.id;

    const dup = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Sân 5 người - Test', players: 5 }),
    });
    assert.equal(dup.status, 409);

    const updated = await fetch(`${baseUrl}/fields/${newId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Sân 11 người - Test', players: 11 }),
    });
    assert.equal(updated.status, 200);
    const updatedBody = await updated.json();
    assert.equal(updatedBody.data.type, '11v11');

    const missing = await fetch(`${baseUrl}/fields/9999`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Không tồn tại' }),
    });
    assert.equal(missing.status, 404);
  });
});
