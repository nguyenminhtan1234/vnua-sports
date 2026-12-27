import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

// Chỉ chạy trên môi trường test với một khung 60 phút còn trống.
// Một đơn QR tạm giữ sẽ được tạo và tự hết hạn sau 10 phút.
const created = new Counter('created');
const conflicts = new Counter('conflicts');
const base = __ENV.API_URL || 'http://localhost:3000/api';
const tokens = (__ENV.TOKENS || __ENV.TOKEN || '').split(',');

export const options = {
  scenarios: { same_slot: { executor: 'per-vu-iterations', vus: 10, iterations: 1 } },
  thresholds: { created: ['count==1'], conflicts: ['count==9'], checks: ['rate==1'] },
};

export function setup() {
  if (!tokens[0] || !__ENV.BOOKING_DATE) throw new Error('Cần TOKEN hoặc TOKENS và BOOKING_DATE (YYYY-MM-DD)');
}

export default function () {
  const payload = JSON.stringify({
    fieldId: 1, date: __ENV.BOOKING_DATE, hour: Number(__ENV.HOUR || 18), minutes: 60,
    contactName: 'Test ' + __VU, contactPhone: '0900000000', paymentMethod: 'QR_TRANSFER',
  });
  const res = http.post(base + '/bookings', payload, {
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tokens[(__VU - 1) % tokens.length] },
    responseCallback: http.expectedStatuses(201, 409),
  });
  created.add(res.status === 201 ? 1 : 0);
  conflicts.add(res.status === 409 ? 1 : 0);
  check(res, { 'Tạo đơn hoặc trùng khung giờ': r => r.status === 201 || r.status === 409 });
}
