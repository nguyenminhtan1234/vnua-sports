import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { createAuthService } from '../src/services/auth.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports';
process.env.JWT_EXPIRES_IN = '1h';

function createInMemoryDb(initialUsers = []) {
  const users = [...initialUsers];
  let nextId = users.length + 1;

  return {
    async query(sql, params = []) {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.startsWith('SELECT id FROM users WHERE email = @p1')) {
        const found = users.filter((u) => u.email === params[0]);
        return { rows: found.map((u) => ({ id: u.id })) };
      }

      if (normalized.startsWith('INSERT INTO users')) {
        const [name, email, phone, passwordHash] = params;
        const user = {
          id: nextId++,
          name,
          email,
          phone,
          password_hash: passwordHash,
          role: 'CUSTOMER',
        };
        users.push(user);
        return { rows: [user] };
      }

      if (normalized.startsWith('SELECT id, name, email, phone, password_hash, role FROM users WHERE email = @p1')) {
        const found = users.filter((u) => u.email === params[0]);
        return { rows: found };
      }

      if (normalized.startsWith('SELECT id, name, email, phone, role FROM users WHERE id = @p1')) {
        const found = users.filter((u) => u.id === params[0]);
        return { rows: found };
      }

      throw new Error(`Unsupported SQL in mock DB: ${normalized}`);
    },
  };
}

describe('Auth & RBAC API', () => {
  let server;
  let baseUrl;

  before(async () => {
    const staffHash = await bcrypt.hash('Staff@123', 10);
    const ownerHash = await bcrypt.hash('Admin@123', 10);

    const db = createInMemoryDb([
      {
        id: 1,
        name: 'Chủ sân VNUA',
        email: 'owner@vnuasports.vn',
        phone: '0901000001',
        password_hash: ownerHash,
        role: 'OWNER',
      },
      {
        id: 2,
        name: 'Nhân viên Quầy',
        email: 'staff@vnuasports.vn',
        phone: '0901000002',
        password_hash: staffHash,
        role: 'STAFF',
      },
    ]);

    const authService = createAuthService(db);
    const app = createApp({ authService });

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

  it('registers a new customer and ignores client-supplied role', async () => {
    const res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Sinh Viên Test',
        email: 'svtest@vnua.edu.vn',
        password: 'User@123',
        phone: '0912345678',
        role: 'OWNER',
      }),
    });

    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.data.user.role, 'CUSTOMER');
    assert.ok(body.data.accessToken);
  });

  it('returns 409 when registering duplicate email', async () => {
    const res = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Trùng Email',
        email: 'svtest@vnua.edu.vn',
        password: 'User@123',
      }),
    });

    assert.equal(res.status, 409);
  });

  it('returns 401 on wrong password and 200 on valid login', async () => {
    const badRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'svtest@vnua.edu.vn',
        password: 'WrongPassword',
      }),
    });
    assert.equal(badRes.status, 401);

    const okRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'svtest@vnua.edu.vn',
        password: 'User@123',
      }),
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.ok(okBody.data.accessToken);
  });

  it('enforces RBAC: CUSTOMER cannot access staff or owner routes', async () => {
    const loginCustomer = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'svtest@vnua.edu.vn', password: 'User@123' }),
    });
    const { data: customerData } = await loginCustomer.json();

    const staffRes = await fetch(`${baseUrl}/staff/access-check`, {
      headers: { Authorization: `Bearer ${customerData.accessToken}` },
    });
    assert.equal(staffRes.status, 403);

    const ownerRes = await fetch(`${baseUrl}/owner/access-check`, {
      headers: { Authorization: `Bearer ${customerData.accessToken}` },
    });
    assert.equal(ownerRes.status, 403);
  });

  it('enforces RBAC: STAFF can access staff route but not owner route; OWNER can access both', async () => {
    const loginStaff = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'staff@vnuasports.vn', password: 'Staff@123' }),
    });
    const { data: staffData } = await loginStaff.json();

    const staffOk = await fetch(`${baseUrl}/staff/access-check`, {
      headers: { Authorization: `Bearer ${staffData.accessToken}` },
    });
    assert.equal(staffOk.status, 200);

    const staffForbidden = await fetch(`${baseUrl}/owner/access-check`, {
      headers: { Authorization: `Bearer ${staffData.accessToken}` },
    });
    assert.equal(staffForbidden.status, 403);

    const loginOwner = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'owner@vnuasports.vn', password: 'Admin@123' }),
    });
    const { data: ownerData } = await loginOwner.json();

    const ownerStaffOk = await fetch(`${baseUrl}/staff/access-check`, {
      headers: { Authorization: `Bearer ${ownerData.accessToken}` },
    });
    assert.equal(ownerStaffOk.status, 200);

    const ownerOk = await fetch(`${baseUrl}/owner/access-check`, {
      headers: { Authorization: `Bearer ${ownerData.accessToken}` },
    });
    assert.equal(ownerOk.status, 200);
  });
});
