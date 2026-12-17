# VNUA Sports – Giao diện quản lý và đặt sân bóng

Dự án gồm 10 tệp HTML, dùng CSS và JavaScript thuần. Mở `index.html` bằng Live Server hoặc máy chủ web tĩnh. Không cần cài thư viện cho website.

## Chạy thử

1. Mở **Lịch sân**, chọn ngày và bấm **Xem sân & bảng giá**. Mỗi ô là 30 phút. Chọn ô đầu và ô cuối trên cùng một sân để đặt liên tục từ 60 phút. Bấm lại ô đã chọn để rút ngắn hoặc **Chọn lại** để xóa.
2. Để thử trùng lịch, bấm ô **Đã đặt** hoặc chọn hai ô trống có một ô bận ở giữa. Giao diện báo lỗi bằng `alert`. Bảo trì ngăn đặt mới, các đơn đã có vẫn được giữ.
3. Bấm **Tiếp theo**, kiểm tra giá, bấm **Đặt khung giờ này** và nhập họ tên, số điện thoại mẫu. Email không bắt buộc. Nhập số lượng nước uống, áo tập và bóng nếu cần.
4. Chọn **Đặt cọc tại sân** để tạo đơn chờ xác nhận. Với **Đặt cọc qua QR**, bấm **Mô phỏng đặt cọc thành công** để tạo đơn đã cọc. Mã QR chỉ dùng minh họa.
5. Mở **Lịch đặt của tôi**, lọc đơn, xem chi tiết và thử hủy trước giờ chơi. Quay lại lịch để kiểm tra khung giờ được mở lại.
6. Mở **Đăng nhập** hoặc **Đổi vai trò**, bấm một trong ba nút **Xem thử theo vai trò**. Không cần nhập mật khẩu. Đổi vai trò trong cùng tab để xem các thay đổi vừa thực hiện.

| Vai trò mẫu |
| Khách hàng | Đặt sân, xem chi tiết, lịch sử, trạng thái cọc và thanh toán, hủy trước giờ chơi. |
| Nhân viên | Đặt tại quầy, xem mọi đơn, xác nhận lịch, nhận cọc, thu đủ tiền, nhận và trả sân, hủy lịch, bật hoặc tắt bảo trì, thêm dịch vụ và sửa giá dịch vụ. |
| Chủ sân | Các thao tác của nhân viên, thêm và sửa sân 5, 7 hoặc 11 người, cập nhật giá thuê sân, xem thống kê theo ngày hoặc tháng. |

Phần **Tình trạng sân hôm nay** của chủ sân tóm tắt sân còn trống, đã đặt, đang sử dụng và bảo trì. Để xem giờ cụ thể còn trống, mở **Lịch sân**. Các đơn tạo thêm khi thử vẫn xuất hiện trong danh sách.

Để thử nhận sân, chọn một đơn trong ngày còn thời gian chơi, xác nhận lịch, sau đó bấm **Nhận sân**. Khi sân đang dùng, bấm **Trả sân** để hoàn thành đơn. Trạng thái sử dụng và số tiền đã thu được ghi nhận riêng.

## Cách tính trong bản demo

- Giá thuê sân từ 1.000đ đến 100.000.000đ mỗi giờ, theo bước 1.000đ. Quy định này chỉ áp dụng cho giá thuê sân. Trình duyệt kiểm tra khi bấm **Lưu bảng giá**.
- Mỗi sân có 6 đơn giá theo giờ. Ba giá đầu dùng từ thứ Hai đến thứ Sáu, ba giá sau dùng thứ Bảy và Chủ nhật. Các khung lần lượt là 06:00–16:00, 16:00–18:00 và 18:00–22:00. Chủ sân có thể sửa đơn giá trong **Giá & dịch vụ**. Đơn đã tạo giữ nguyên giá cũ.
- Tiền cọc bằng 30% tổng tiền thuê và dịch vụ, làm tròn đến đồng. Ví dụ, sân VNUA 1 ngày thường từ 17:30 đến 19:00 có tiền sân 125.000đ + 300.000đ. Thêm 2 chai nước và 1 bóng, tổng là 465.000đ, cọc 139.500đ, còn 325.500đ.
- Thống kê hiển thị số lượt đặt theo ngày hoặc tháng, danh sách đơn gần nhất trong kỳ và số sân đang dùng hiện tại. Đơn hủy không được tính.
- Khách có thể hủy đơn chưa nhận trước giờ chơi. Bản demo không tự hoàn tiền cọc. Quy định hủy và hoàn tiền thực tế do nhóm thống nhất.

## Bàn giao mã nguồn

| Tệp | Nội dung |
| --- | --- |
| `index.html`, `js/home.js` | Tìm ngày, giờ, thời lượng và lọc loại sân. |
| `css/common.css`, `js/common.js` | Bố cục, menu, vai trò mẫu và chuyển bước. |
| `pages/auth.html`, `js/auth.js` | Biểu mẫu tài khoản và chọn vai trò xem thử. Không lưu mật khẩu. |
| `js/data.js` | Sân và dịch vụ mẫu, `getState`, `canBook`, `rateIndex`, `makeBill` và `sampleBookings`. |
| `pages/schedule.html`, `js/schedule.js` | Lịch theo ngày, chọn ô, cảnh báo trùng giờ và xem giá. |
| `pages/field-detail.html`, `pages/booking.html`, `pages/payment.html`, `js/booking.js` | Tính tiền, chọn dịch vụ, liên hệ, đặt cọc, tạo và xem phiếu mẫu. |
| `pages/my-bookings.html`, `js/orders.js` | Danh sách và chi tiết đơn dùng chung với quản lý. |
| `pages/admin.html`, `js/admin.js`, `css/admin.css` | Lịch đặt, sân bóng, bảng giá, dịch vụ, báo cáo và giao diện danh sách. |
| `pages/rules.html`, `pages/support.html` | Quy định và hỗ trợ. |

Ảnh sân chung đặt ở biến `--field-image` trong `css/common.css`. Banner trang lịch và quản lý dùng `assets/Container.png`.

## Giới hạn của phần FE

- Dùng thông tin giả khi chạy thử. `sessionStorage` giữ vai trò, bản nháp, sân, dịch vụ và đơn mẫu trong tab. Đóng tab sẽ kết thúc phiên demo. Không có tài khoản, đặt sân hay thanh toán thật.
- URL dùng `field`, `date`, `hour` và `duration`. Ví dụ `hour=18.5&duration=90` là 18:30–20:00. Khi xem phiếu, URL chỉ cần mã `code` của đơn mẫu.
