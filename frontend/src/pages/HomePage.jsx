import { Link } from 'react-router-dom';

export default function HomePage() {
  return (
    <section className="space-y-6">
      <div className="rounded-xl bg-vnua-dark text-white p-8">
        <h1 className="text-3xl font-bold mb-2">VNUA SPORTS — Đặt lịch sân bóng đá nhanh chóng</h1>
        <p className="text-vnua-light mb-6">
          Xem ma trận lịch trống theo thời gian thực, chọn dịch vụ phụ và thanh toán QR hoặc tại sân.
        </p>
        <Link
          to="/schedule"
          className="inline-block px-5 py-2.5 rounded-lg bg-vnua-primary text-white font-medium hover:opacity-90"
        >
          Xem lịch sân ngay
        </Link>
      </div>
    </section>
  );
}
