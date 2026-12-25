// Dùng chung khi cấp token, xác thực token và đọc thông tin tài khoản.
export function isSupportedRole(role) {
  return role === 'CUSTOMER' || role === 'OWNER';
}
