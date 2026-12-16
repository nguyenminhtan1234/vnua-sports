import { useParams } from 'react-router-dom';

export default function CashPendingPage() {
  const { bookingCode } = useParams();

  return (
    <section className="max-w-lg mx-auto bg-white rounded-xl p-6 shadow-sm border border-vnua-light">
      <h1 className="text-2xl font-bold mb-2">Chờ thanh toán tiền mặt</h1>
      <p className="text-sm text-gray-600">
        Mã đặt sân của bạn: <strong className="text-vnua-primary">{bookingCode || 'VNUA-0712-01'}</strong>.
        Vui lòng đến quầy nhân viên trước giờ đá 15 phút để hoàn tất thanh toán và nhận sân.
      </p>
    </section>
  );
}
