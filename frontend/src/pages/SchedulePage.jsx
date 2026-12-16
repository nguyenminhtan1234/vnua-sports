export default function SchedulePage() {
  return (
    <section className="bg-white rounded-xl p-6 shadow-sm border border-vnua-light">
      <h1 className="text-2xl font-bold mb-2">Lịch sân (Ma trận Sân x Khung giờ)</h1>
      <p className="text-sm text-gray-600">
        TODO (FE): Gọi GET /api/fields/schedule?date=...&amp;session=MORNING|AFTERNOON|EVENING
        và hiển thị 5 trạng thái: Còn trống, Tạm khóa, Đã đặt, Đang sử dụng, Bảo trì.
      </p>
    </section>
  );
}
