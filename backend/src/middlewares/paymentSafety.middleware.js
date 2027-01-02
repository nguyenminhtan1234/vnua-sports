import { AppError } from '../utils/apiResponse.js';

const SENSITIVE_PAYMENT_KEYS = new Set([
  'cardnumber',
  'pan',
  'cvv',
  'cvc',
  'cvv2',
  'expiry',
  'expiration',
  'expdate',
  'pin',
  'otp',
  'bankpassword',
]);

function normalizeKey(key) {
  return String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// Chỉ kiểm tra tên trường, tránh ghi log hoặc trả lại dữ liệu thẻ và OTP.
export function hasSensitivePaymentField(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') {
    return false;
  }

  if (seen.has(value)) {
    return false;
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      if (hasSensitivePaymentField(item, seen)) {
        return true;
      }
    }
    return false;
  }

  for (const key of Object.keys(value)) {
    if (SENSITIVE_PAYMENT_KEYS.has(normalizeKey(key))) {
      return true;
    }
    if (hasSensitivePaymentField(value[key], seen)) {
      return true;
    }
  }

  return false;
}

export function rejectSensitivePaymentFields(req, _res, next) {
  if (req.body && hasSensitivePaymentField(req.body)) {
    return next(
      new AppError(400, 'Yêu cầu chứa trường dữ liệu thanh toán nhạy cảm không được phép')
    );
  }
  return next();
}
