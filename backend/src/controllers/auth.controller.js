import { authService as defaultAuthService } from '../services/auth.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createAuthController(authService = defaultAuthService) {
  async function register(req, res, next) {
    try {
      const result = await authService.register(req.body || {});
      return sendSuccess(res, 201, 'Đăng ký thành công', result);
    } catch (err) {
      return next(err);
    }
  }

  async function login(req, res, next) {
    try {
      const result = await authService.login(req.body || {});
      return sendSuccess(res, 200, 'Đăng nhập thành công', result);
    } catch (err) {
      return next(err);
    }
  }

  async function getCurrentUser(req, res, next) {
    try {
      const user = await authService.getCurrentUser(req.user.id);
      return sendSuccess(res, 200, 'Lấy thông tin tài khoản thành công', user);
    } catch (err) {
      return next(err);
    }
  }

  return {
    register,
    login,
    getCurrentUser,
  };
}

export const authController = createAuthController();
