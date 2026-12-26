import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { hasSensitivePaymentField } from '../src/middlewares/paymentSafety.middleware.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports_safety';

describe('Payment Safety Middleware (No Sensitive Card Data)', () => {
  let server;
  let baseUrl;
  let customerToken;

  before(async () => {
    const app = createApp();
    customerToken = jwt.sign(
      { sub: 10, email: 'sv@vnua.edu.vn', role: 'CUSTOMER' },
      process.env.JWT_SECRET
    );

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

  it('detects sensitive card/auth fields recursively regardless of casing or separators', () => {
    assert.equal(hasSensitivePaymentField({ cardNumber: '4111' }), true);
    assert.equal(hasSensitivePaymentField({ nested: { card_number: '4111' } }), true);
    assert.equal(hasSensitivePaymentField({ items: [{ CVV2: '123' }] }), true);
    assert.equal(hasSensitivePaymentField({ meta: { exp_date: '12/28' } }), true);
    assert.equal(hasSensitivePaymentField({ auth: { bank_password: 'secret' } }), true);
    assert.equal(hasSensitivePaymentField({ otp: '999999' }), true);
    assert.equal(hasSensitivePaymentField({ pin: '1234' }), true);
    assert.equal(hasSensitivePaymentField({ pan: '4111111111111111' }), true);
    assert.equal(hasSensitivePaymentField({ paymentMethod: 'QR_TRANSFER', amount: 100000 }), false);
  });

  it('rejects POST /bookings and POST /bookings/quote with 400 when sensitive fields are sent', async () => {
    const res1 = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 10,
        minutes: 60,
        cardNumber: '4111111111111111',
      }),
    });
    assert.equal(res1.status, 400);
    const body1 = await res1.json();
    assert.equal(body1.success, false);

    const res2 = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 10,
        minutes: 60,
        contactName: 'Test',
        contactPhone: '0900000000',
        paymentMethod: 'QR_TRANSFER',
        paymentDetails: { cvv: '123', expiry: '12/28' },
      }),
    });
    assert.equal(res2.status, 400);
    const body2 = await res2.json();
    assert.equal(body2.success, false);
    assert.equal(JSON.stringify(body2).includes('123'), false);
  });
});
