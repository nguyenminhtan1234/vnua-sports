import { Link, Outlet } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';

export default function MainLayout() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-vnua-bg text-vnua-dark">
      <header className="bg-vnua-dark text-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 h-16 flex items-center justify-between">
          <Link to="/" className="font-bold text-lg tracking-wide text-white">
            VNUA SPORTS
          </Link>

          <nav className="flex items-center gap-5 text-sm">
            <Link to="/" className="hover:text-vnua-light">Trang chủ</Link>
            <Link to="/schedule" className="hover:text-vnua-light">Lịch sân</Link>
            <Link to="/rules" className="hover:text-vnua-light">Quy định</Link>
            <Link to="/support" className="hover:text-vnua-light">Hỗ trợ</Link>
            {user?.role === 'STAFF' || user?.role === 'OWNER' ? (
              <Link to="/staff" className="hover:text-vnua-light">Nhân viên</Link>
            ) : null}
            {user?.role === 'OWNER' ? (
              <Link to="/owner" className="hover:text-vnua-light">Chủ sân</Link>
            ) : null}
          </nav>

          <div className="flex items-center gap-3 text-sm">
            {user ? (
              <>
                <span className="text-vnua-light">{user.fullName}</span>
                <button
                  type="button"
                  onClick={logout}
                  className="px-3 py-1.5 rounded bg-vnua-primary hover:opacity-90 cursor-pointer"
                >
                  Đăng xuất
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="hover:text-vnua-light">Đăng nhập</Link>
                <Link
                  to="/register"
                  className="px-3 py-1.5 rounded bg-vnua-primary hover:opacity-90"
                >
                  Đăng ký
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-6">
        <Outlet />
      </main>

      <footer className="bg-vnua-dark text-vnua-light text-center text-xs py-4">
        © {new Date().getFullYear()} VNUA SPORTS — Hệ thống quản lý &amp; đặt lịch thuê sân bóng đá
      </footer>
    </div>
  );
}
