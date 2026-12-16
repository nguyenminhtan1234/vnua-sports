import { useParams } from 'react-router-dom';

export default function FieldDetailPage() {
  const { id } = useParams();

  return (
    <section className="bg-white rounded-xl p-6 shadow-sm border border-vnua-light">
      <h1 className="text-2xl font-bold mb-2">Chi tiết sân #{id}</h1>
      <p className="text-sm text-gray-600">
        TODO (FE): Hiển thị thông tin sân, khung giờ, chọn dịch vụ phụ (nước uống, áo tập, thuê bóng)
        và hiển thị tiền đặt cọc trước khi chuyển sang thanh toán.
      </p>
    </section>
  );
}
