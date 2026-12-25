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
    {
      id: 2,
      name: 'Sân 5 người - Test',
      type: '5v5',
      status: 'AVAILABLE',
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];

  return {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields ORDER BY id ASC')) {
        return { rows: [...fields] };
      }

      if (norm.startsWith('SELECT id FROM fields WHERE name = @p1 AND id <> @p2')) {
        return { rows: fields.filter((f) => f.name === params[0] && f.id !== params[1]).map((f) => ({ id: f.id })) };
      }

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields WHERE id = @p1')) {
        return { rows: fields.filter((f) => f.id === params[0]) };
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

describe('Field listing, updates and access control', () => {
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
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].name, 'Sân 7 người - A1');
  });

  it('does not expose POST /fields, even to OWNER', async () => {
    const res = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Sân mới', players: 5 }),
    });
    assert.equal(res.status, 404);
  });

  function patchField(id, payload, token = ownerToken) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${baseUrl}/fields/${id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
  }

  it('blocks unauthenticated users, CUSTOMER and STAFF from updating fields', async () => {
    const payload = { name: 'Sân sửa' };
    assert.equal((await patchField(2, payload, null)).status, 401);
    assert.equal((await patchField(2, payload, customerToken)).status, 403);
    assert.equal((await patchField(2, payload, staffToken)).status, 403);
  });

  it('validates changes and lets OWNER update an existing field', async () => {
    const invalid = await patchField(2, { players: 9 });
    assert.equal(invalid.status, 400);

    const duplicate = await patchField(2, { name: 'Sân 7 người - A1' });
    assert.equal(duplicate.status, 409);

    const updated = await patchField(2, { name: 'Sân 11 người - Test', players: 11 });
    assert.equal(updated.status, 200);
    const updatedBody = await updated.json();
    assert.equal(updatedBody.data.type, '11v11');

    const missing = await patchField(9999, { name: 'Không tồn tại' });
    assert.equal(missing.status, 404);
  });

  it('keeps the maintenance endpoint for existing fields', async () => {
    const res = await patchField('2/maintenance', { maintenance: true });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.maintenance, true);
  });
});
