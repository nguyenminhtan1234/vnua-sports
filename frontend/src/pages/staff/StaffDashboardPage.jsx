export default function StaffDashboardPage() {
  return (
    <section className="bg-white rounded-xl p-6 shadow-sm border border-vnua-light">
      <h1 className="text-2xl font-bold mb-2">Quản lý vận hành (Nhân viên)</h1>
      <p className="text-sm text-gray-600">
        TODO (FE): Check-in nhận sân (POST /api/staff/bookings/:id/check-in),
        xác nhận thu tiền mặt (/confirm-cash) và khóa bảo trì sân (/maintenances).
      </p>
    </section>
  );
}
