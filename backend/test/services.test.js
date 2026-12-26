import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createServiceService } from '../src/services/service.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports_services';

function createServicesMockDb() {
  const services = [
    { id: 1, name: 'Nước uống', unit_price: 10000, is_active: true },
    { id: 2, name: 'Áo tập', unit_price: 5000, is_active: true },
    { id: 3, name: 'Thuê bóng', unit_price: 20000, is_active: false },
  ];
  let nextId = 4;

  return {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm === 'SELECT id, name, unit_price, is_active FROM dbo.services ORDER BY id ASC') {
        return { rows: [...services] };
      }
      if (norm === 'SELECT id, name, unit_price, is_active FROM dbo.services WHERE is_active = 1 ORDER BY id ASC') {
        return { rows: services.filter((s) => Boolean(s.is_active)) };
      }
      if (norm.startsWith('SELECT id FROM dbo.services WHERE name = @p1 AND id <> @p2')) {
        return {
          rows: services
            .filter((s) => s.name === params[0] && s.id !== params[1])
            .map((s) => ({ id: s.id })),
        };
      }
      if (norm.startsWith('SELECT id FROM dbo.services WHERE name = @p1')) {
        return {
          rows: services.filter((s) => s.name === params[0]).map((s) => ({ id: s.id })),
        };
      }
      if (norm.startsWith('INSERT INTO dbo.services')) {
        const [name, unitPrice] = params;
        const created = { id: nextId++, name, unit_price: unitPrice, is_active: true };
        services.push(created);
        return { rows: [created] };
      }
      if (norm.startsWith('SELECT id, name, unit_price, is_active FROM dbo.services WHERE id = @p1')) {
        return { rows: services.filter((s) => s.id === params[0]) };
      }
      if (norm.startsWith('UPDATE dbo.services')) {
        const [id, name, unitPrice, isActiveBit] = params;
        const found = services.find((s) => s.id === id);
        if (!found) return { rows: [] };
        found.name = name;
        found.unit_price = unitPrice;
        found.is_active = Boolean(isActiveBit);
        return { rows: [found] };
      }

      throw new Error(`Unsupported SQL in services mock: ${norm}`);
    },
  };
}

describe('Services CRUD & RBAC (/api/services)', () => {
  let server;
  let baseUrl;
  let ownerToken;
  let customerToken;

  before(async () => {
    const serviceService = createServiceService(createServicesMockDb());
    const app = createApp({ serviceService });

    ownerToken = jwt.sign({ sub: 1, email: 'owner@vnuasports.vn', role: 'OWNER' }, process.env.JWT_SECRET);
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

  it('lists active services publicly and restricts includeInactive=true to OWNER', async () => {
    const pubRes = await fetch(`${baseUrl}/services`);
    assert.equal(pubRes.status, 200);
    const pubBody = await pubRes.json();
    assert.equal(pubBody.data.length, 2);

    const anonInactive = await fetch(`${baseUrl}/services?includeInactive=true`);
    assert.equal(anonInactive.status, 401);

    const custInactive = await fetch(`${baseUrl}/services?includeInactive=true`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(custInactive.status, 403);

    const ownerInactive = await fetch(`${baseUrl}/services?includeInactive=true`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(ownerInactive.status, 200);
    const ownerBody = await ownerInactive.json();
    assert.equal(ownerBody.data.length, 3);
  });

  it('blocks non-OWNER from creating/updating services (401/403)', async () => {
    const unauth = await fetch(`${baseUrl}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Trà đá', price: 5000 }),
    });
    assert.equal(unauth.status, 401);

    const custCreate = await fetch(`${baseUrl}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ name: 'Trà đá', price: 5000 }),
    });
    assert.equal(custCreate.status, 403);

    const custPatch = await fetch(`${baseUrl}/services/1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
      body: JSON.stringify({ price: 12000 }),
    });
    assert.equal(custPatch.status, 403);
  });

  it('allows OWNER to create, validate, reject duplicates (409), and update services', async () => {
    const bad = await fetch(`${baseUrl}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: '', price: -100 }),
    });
    assert.equal(bad.status, 400);

    const dup = await fetch(`${baseUrl}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Nước uống', price: 10000 }),
    });
    assert.equal(dup.status, 409);

    const created = await fetch(`${baseUrl}/services`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Găng tay thủ môn', price: 30000 }),
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.equal(createdBody.data.name, 'Găng tay thủ môn');
    assert.equal(createdBody.data.price, 30000);

    const updated = await fetch(`${baseUrl}/services/${createdBody.data.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ price: 35000, isActive: false }),
    });
    assert.equal(updated.status, 200);
    const updatedBody = await updated.json();
    assert.equal(updatedBody.data.price, 35000);
    assert.equal(updatedBody.data.isActive, false);

    const missing = await fetch(`${baseUrl}/services/9999`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ price: 15000 }),
    });
    assert.equal(missing.status, 404);
  });
});
