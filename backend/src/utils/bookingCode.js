/**
 * Sinh mã đặt sân theo chuẩn VNUA-DDMM-XX (VD: VNUA-0712-01).
 * Có thể truyền vào số thứ tự trong ngày từ DB hoặc dùng hậu tố ngẫu nhiên an toàn.
 */
function generateBookingCode(date = new Date(), sequenceNumber = null) {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const suffix =
    sequenceNumber !== null
      ? String(sequenceNumber).padStart(2, '0')
      : String(Math.floor(10 + Math.random() * 90));

  return `VNUA-${day}${month}-${suffix}`;
}

module.exports = { generateBookingCode };
