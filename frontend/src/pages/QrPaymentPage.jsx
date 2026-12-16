import { useParams } from 'react-router-dom';

export default function QrPaymentPage() {
  const { bookingId } = useParams();

  return (
    <section className="max-w-lg mx-auto bg-white rounded-xl p-6 shadow-sm border border-vnua-light">
      <h1 className="text-2xl font-bold mb-2">Thanh toán qua mã QR — Đơn #{bookingId}</h1>
      <p className="text-sm text-gray-600">
        TODO (FE): Hiển thị mã QR, đồng hồ đếm ngược 10 phút giữ chỗ và nút &quot;Mô phỏng thanh toán thành công&quot;
        gọi POST /api/bookings/{bookingId}/simulate-qr.
      </p>
    </section>
  );
}
