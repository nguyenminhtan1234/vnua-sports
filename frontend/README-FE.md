# VNUA Sports · Frontend

Giao diện sử dụng HTML, CSS và JavaScript thuần. Khi SQL Server đã khởi tạo và backend đã cấu hình, chạy `npm run dev` từ thư mục `backend` rồi mở [trang chủ](http://localhost:3000).

## Cách đọc mã giao diện

Mỗi trang HTML nạp một file JavaScript bằng `type="module"`. Các file khai báo hàm dùng chung bằng `export`, trang cần hàm nào thì `import` hàm đó. Mở trang qua HTTP để trình duyệt nạp được module. FE không có bước cài gói hoặc build riêng.

| File trong `js/` | Trách nhiệm |
|---|---|
| `common.js` | Kết nối API, phiên đăng nhập, đăng ký, phân quyền, thanh điều hướng và các hàm dùng chung |
| `data.js` | `initPage` nạp dữ liệu theo trang. `getSchedule` đọc lịch. `orderApi` xem hoặc cập nhật một đơn. |
| `home.js` | Tìm và lọc sân, chọn thời lượng, đánh dấu yêu thích |
| `schedule.js` | `loadSchedule` làm mới lịch, `selectSlot` chọn giờ liên tục, xem bảng giá |
| `billing.js` | Dịch vụ, báo giá, hóa đơn và lịch sử thanh toán |
| `booking.js` | Chi tiết sân → thông tin liên hệ → `placeOrder` gửi đơn → xem phiếu và mô phỏng QR |
| `orders.js` | Danh sách và chi tiết đơn của hai vai trò, xử lý tại quầy |
| `admin.js` | Quản lý sân, dịch vụ, bảng giá và `showReport` thống kê theo ngày hoặc tháng |

Tên hàm bắt đầu bằng `init` để khởi tạo, `show` để hiển thị và `load` để nạp dữ liệu. Khi cần lần theo một màn hình, xem thẻ `script` của trang rồi đọc phần gọi `initPage` ở cuối tệp tương ứng. Đăng nhập và đăng ký dùng `initAuth` trong `common.js`.

Từ trang chủ, chọn sân sẽ mở lịch. Giờ tìm kiếm chỉ là gợi ý. Chọn tối thiểu hai ô liên tiếp và bấm **Tiếp theo** để đến chi tiết sân. Mỗi lần gửi đơn, giao diện đọc lại lịch rồi để máy chủ quyết định nếu có tranh chấp.

Giá thuê được tính từng 30 phút và gộp các ô liền nhau có cùng giá. Ví dụ, với giá tham khảo ngày thường, từ 17h30 đến 18h30 gồm 125.000đ và 150.000đ. Thêm một chai nước 10.000đ khi đặt sẽ cho tổng 285.000đ, cọc 85.500đ. Thêm dịch vụ sau khi nhận sân chỉ làm thay đổi số tiền còn phải thu.

## Chức năng và nguồn dữ liệu

Các đường dẫn dưới đây dùng chung tiền tố `/api`. Giao diện kiểm tra phiên qua `GET /auth/me` và chỉ chấp nhận CUSTOMER (Khách hàng) hoặc OWNER (Quản lý).

| Chức năng | API và cách hoạt động |
|---|---|
| Sân và giá | `GET /fields`, `PATCH /fields/{id}`, `PATCH /fields/{id}/maintenance`, `PUT /fields/{id}/rates`. Địa chỉ chung do máy chủ trả về, chỉ xem. |
| Lịch | Khách và quản lý cùng dùng `GET /fields/schedule?date=YYYY-MM-DD`. Khi mất kết nối, lịch ngừng cho chọn ô và hiển thị hướng dẫn tải lại. |
| Báo giá và đặt sân | `POST /bookings/quote` và `POST /bookings`. Khi gửi đơn, FE đính kèm `expectedBill` gồm tổng và cọc. Nếu máy chủ báo `PRICE_CHANGED`, FE hiển thị hóa đơn mới và chờ khách xác nhận lại. |
| Phiếu | `GET /bookings/{code}`. Trong thời gian tạm giữ, phiếu tự kiểm tra trạng thái mỗi 10 giây khi tab đang hiển thị. |
| QR | `POST /bookings/{code}/simulate-qr` chỉ mô phỏng. Hình QR minh họa không có thông tin chuyển khoản. Khi môi trường tắt mô phỏng, giao diện hiển thị phản hồi của máy chủ. |
| Tại quầy | Quản lý xác nhận lịch, thu cọc, nhận sân, sửa dịch vụ phát sinh, trả sân và thu phần còn lại bằng các API theo mã đơn. Thao tác hủy dùng `POST /bookings/{code}/cancel`. |
| Dịch vụ | `GET /services` chỉ lấy dịch vụ đang cung cấp. Quản lý dùng thêm `?includeInactive=true`, `POST /services` và `PATCH /services/{id}` để xem, thêm, sửa, tạm ngừng và mở lại. |
| Thống kê | `GET /owner/stats` với `from`, `to` và `fieldId` tùy chọn. Chọn tháng sẽ lấy đủ các ngày trong tháng. Thực thu theo ngày giao dịch (giờ Việt Nam) bằng cọc cộng tiền thu nốt trừ tiền hoàn, gồm QR mô phỏng thành công. Dự kiến theo ngày chơi gồm cả đơn chờ xác nhận và chờ thanh toán, loại đơn tạm giữ, hủy và hết hạn. Còn phải thu tính riêng trên các đơn trong kỳ chơi. |

Lịch dùng giờ Việt Nam. Quản lý chỉ nhận sớm khi toàn bộ khoảng trước giờ thuê còn trống. Khi trả sân sớm, hệ thống nhả các ô nhận sớm nhưng giữ các ô đã thuê đến hết giờ. Tiền sân và công suất tính theo thời lượng đã đặt. Khi khách chưa trả sân sau giờ kết thúc, quản lý thấy cảnh báo quá giờ. Ô hiện tại hiển thị đang sử dụng và việc nhận đơn tiếp theo bị chặn, các ô sau vẫn có thể đặt trước.

Chi tiết đơn hiển thị các giao dịch thành công từ `payments`, gồm thời gian, phương thức và số tiền. Khi quản lý hủy đơn đã cọc, phiếu ghi khoản hoàn âm và lý do hủy. QR chỉ mô phỏng.

Công suất lấy `capacitySlots` của từng sân và `totalCapacitySlots` của cả kỳ. Mỗi ngày có 32 ô từ 06:00 đến 22:00. Mỗi ô bị bảo trì một phần hay toàn bộ được trừ một lần, trừ khi đã có đơn thuê. Bắt đầu tính từ ô trọn vẹn đầu tiên sau khi tạo sân theo giờ Việt Nam. Đơn chờ xác nhận giữ ô và tính vào dự kiến, chưa tính công suất. Đơn chưa xác nhận và chưa cọc tự hết hạn cuối giờ thuê. Đơn tạm giữ QR, hủy, hết hạn không tính. Đợt bảo trì đang mở tính đến hết kỳ, báo cáo tự tính lại khi mở sân. Các đợt cũ chưa ghi vào `maintenance_windows` không thể suy ra.

Mục Lịch đặt của quản lý tải lại khi chuyển vào mục và mỗi 5 giây khi đang xem. Lịch sân và danh sách đơn của khách tự làm mới sau 30 giây. Trang tạm dừng cập nhật khi tab bị ẩn và tránh ghi đè biểu mẫu đang sửa. Máy chủ kiểm tra trùng lịch khi tạo đơn. Nếu API danh sách chưa có, phiếu trong phiên và sổ quầy dự phòng chỉ tồn tại trong tab. Đăng xuất sẽ xóa dữ liệu cục bộ.

## Kiểm tra theo vai trò

1. **Khách hàng** — Tìm sân, chọn giờ qua hai mức giá, thêm dịch vụ và kiểm tra cọc 30%. Thử cọc tại sân, mô phỏng QR và để hết hạn giữ chỗ. Mở lại phiếu bằng mã đơn sau khi đăng nhập. Đơn chưa cọc được tự hủy trước giờ chơi. Đơn đã cọc cần liên hệ quản lý.
2. **Quản lý** — Đối chiếu lịch với khách, kiểm tra hủy và ghi nhận hoàn cọc. Thử nhận sân, thêm dịch vụ, trả sân và thu nốt. Tạm ngừng một dịch vụ rồi kiểm tra danh mục của khách. Lọc thống kê theo sân, khoảng ngày và tháng 2 năm nhuận.
3. **Hai phiên** — Chọn cùng sân và giờ từ hai tài khoản, kiểm tra máy chủ từ chối đơn trùng. Mở phiếu tạm giữ ở hai phiên được phép để kiểm tra đồng bộ khi một bên mô phỏng cọc.

Chỉ sử dụng dữ liệu thử nghiệm. Khi kết nối SQL Server, thao tác tạo đơn, ghi nhận cọc mô phỏng và hủy đơn có thể ghi dữ liệu vào hệ thống.

## Cập nhật danh sách sân

Trang chủ ưu tiên danh mục từ API. Khi mất kết nối, JSON chỉ cung cấp thông tin tham khảo của A1, B1 và C1. Lịch và tạo đơn luôn cần máy chủ. Giá riêng đã lưu được ưu tiên, nếu thiếu bảng giá thì dùng mức mặc định của loại 5, 7 hoặc 11 người.

Để đồng bộ lại bản dự phòng, chạy từ thư mục backend khi API ở cổng 3000 đang hoạt động. Chỉ xuất thông tin công khai và sáu mức giá.

```powershell
@'
import { writeFile } from 'node:fs/promises';
const response = await fetch('http://localhost:3000/api/fields');
const { data } = await response.json();
if (!response.ok || !data?.length) throw new Error('Không đọc được danh mục sân');
const fields = data.map(({ id, name, type, status, rates }) => ({ id, name, type, status, rates }));
await writeFile('../frontend/data/fields.json', JSON.stringify(fields, null, 4) + '\n');
'@ | node --input-type=module
```

Tải lại trang để xem bản xuất mới. Nếu chạy bằng Docker với Nginx, cần cập nhật bản dựng frontend. Không sao chép thông tin kết nối, bảng tài khoản hoặc dữ liệu liên hệ vào thư mục frontend.
