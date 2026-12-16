import http from 'k6/http';
import { check } from 'k6';

/**
 * k6 Load/Concurrency Test: Kiểm thử chống trùng lịch (Booking Conflict)
 * Chạy: k6 run -e TOKEN=<jwt_token> tests/concurrency-k6/booking-conflict.js
 */
export const options = {
  scenarios: {
    concurrent_booking_same_slot: {
      executor: 'per-vu-iterations',
      vus: 10,
      iterations: 1,
    },
  },
};

const BASE_URL = __ENV.API_URL || 'http://localhost:5000/api';
const TOKEN = __ENV.TOKEN || '';

export default function () {
  const payload = JSON.stringify({
    fieldId: 1,
    bookingDate: __ENV.BOOKING_DATE || '2026-12-20',
    timeSlotIds: [1],
    paymentMethod: 'QR_TRANSFER',
  });

  const res = http.post(`${BASE_URL}/bookings`, payload, {
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${TOKEN}`,
    },
  });

  check(res, {
    'Chỉ trả về 201 (thành công) hoặc 409 (trùng lịch)': (r) => r.status === 201 || r.status === 409,
  });
}
