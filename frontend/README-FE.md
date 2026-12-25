# VNUA Sports · Frontend

Giao diện sử dụng HTML, CSS và JavaScript thuần. Khi SQL Server đã khởi tạo và backend đã cấu hình, chạy `npm run dev` từ thư mục `backend` rồi mở [trang chủ](http://localhost:3000).

## Cách đọc mã giao diện

Mỗi trang HTML nạp một file JavaScript bằng `type="module"`. Các file khai báo hàm dùng chung bằng `export`, trang cần hàm nào thì `import` hàm đó. Mở trang qua HTTP để trình duyệt nạp được module. FE không có bước cài gói hoặc build riêng.

| File trong `js/` | Trách nhiệm |
|---|---|
| `common.js` | Kết nối API, phiên đăng nhập, kiểm tra quyền vào trang, đầu trang và chân trang |
| `data.js` | Tải sân, dịch vụ, lịch và đơn. Kiểm tra khung giờ và định dạng ngày giờ |
| `billing.js` | Chọn dịch vụ, chia thời gian theo mức giá, tính tiền và hiển thị hóa đơn |
| `home.js`, `schedule.js` | Tìm sân, chọn các ô giờ liên tục, cập nhật lịch |
| `booking.js` | Chi tiết sân, liên hệ, gửi yêu cầu và nhận phiếu |
| `auth.js` | Đăng ký, đăng nhập và trở lại bước đang đặt |
| `orders.js` | Lọc đơn, xem phiếu và xử lý các bước tại quầy |
| `admin.js`, `reports.js` | Quản lý sân, dịch vụ, bảng giá và báo cáo theo ngày hoặc tháng |

Từ trang chủ, chọn sân sẽ mở lịch. Giờ tìm kiếm chỉ là gợi ý. Chọn tối thiểu hai ô liên tiếp và bấm **Tiếp theo** để đến chi tiết sân. Mỗi lần gửi đơn, giao diện đọc lại lịch rồi để máy chủ quyết định nếu có tranh chấp.

Giá thuê được tính từng 30 phút và gộp các ô liền nhau có cùng giá. Ví dụ, với giá tham khảo ngày thường, từ 17h30 đến 18h30 gồm 125.000đ và 150.000đ. Thêm một chai nước 10.000đ khi đặt sẽ cho tổng 285.000đ, cọc 85.500đ. Thêm dịch vụ sau khi nhận sân chỉ làm thay đổi số tiền còn phải thu.

## Chức năng và nguồn dữ liệu

Giao diện dùng đường dẫn trong `docs/openapi.yaml` và xác thực bằng `/api/auth/me`. Chỉ khi API đọc trả 404 mới dùng nguồn dữ liệu giới hạn tương ứng. Các lỗi máy chủ hoặc lỗi quyền không được xem là lưu thành công.

| Chức năng | Khi có API | Với backend ở commit 1bc3d3b |
|---|---|---|
| Sân | GET /fields, POST /fields, PATCH /fields/{id} | Đọc data/fields.json. Chưa thêm, sửa sân lên máy chủ |
| Lịch | GET /fields/schedule?date=YYYY-MM-DD, làm mới sau 30 giây | Hiển thị các phiếu trong phiên. Không dùng /schedule vì có sân và bước giờ khác |
| Báo giá | POST /bookings/quote | Lịch, chi tiết, liên hệ và xác nhận dùng `data.bill`. Giá tạm tính hiển thị trước khi nhận phản hồi hoặc khi API không khả dụng. |
| Đặt sân | POST /bookings gửi thông tin liên hệ, sân, giờ, phút, dịch vụ có mã và phương thức | Đơn và ô giờ lưu trong SQL Server. Máy chủ tính lại giá và lưu bản chụp hóa đơn trong bộ nhớ của tiến trình. |
| Bảng giá | PUT /fields/{id}/rates | Giá trong tab chỉ để tham khảo. Máy chủ dùng bảng giá cấu hình sẵn, chưa đọc field_rates. |
| Dịch vụ | GET, POST /services và PATCH /services/{id} | Mặc định có nước uống, áo tập và thuê bóng. Dịch vụ mới chỉ có trong tab, chưa gửi được nếu thiếu mã. |
| Bảo trì | PATCH /fields/{id}/maintenance | Chỉ đánh dấu trong tab. Không mở sân đã bảo trì trong bản xuất |
| Đơn | Khách dùng GET /bookings/my, quản lý dùng GET /bookings | Chỉ thấy các phiếu nhận từ server trong phiên. Hủy đơn chỉ mở khi có API danh sách và cần máy chủ xác nhận |
| Sổ quầy | Các API xác nhận, cọc, nhận sân, dịch vụ, trả sân, thu tiền theo mã đơn | Ghi nhận trên phiếu trong tab quản lý. Không có thu tiền trực tuyến hoặc cập nhật trạng thái trong SQL Server |
| Thống kê | GET /reports/overview?period=day hoặc month và date | Chủ sân xem thống kê phiếu trong tab. Không phải báo cáo toàn bộ hệ thống |

Đăng xuất hoặc đóng tab sẽ mất phần cục bộ, kể cả ghi nhận tại quầy. Đơn đã gửi thành công tới backend vẫn nằm trong database. Lưu mã đơn trước khi đăng xuất. Giá và tiền đặt cọc cuối cùng cần được xác nhận với quầy khi API chưa trả hóa đơn.

## Kiểm tra theo vai trò

1. **Khách hàng** — Chọn sân, ngày, khung giờ liên tục từ 60 phút. So sánh chi phí ngày thường và cuối tuần, chọn dịch vụ, kiểm tra cọc 30%. Khi đặt trùng, server trả 409 và giao diện quay về lịch. Việc gửi đơn thành công tạo dữ liệu thật.
2. **Nhân viên** — Mở Quản lý sân → Đặt tại quầy, chọn một lịch còn thời gian chơi trong ngày. Với đơn cọc tại sân, mở chi tiết, xác nhận lịch và ghi nhận cọc. Nhận sân, bổ sung dịch vụ, trả sân rồi thu phần còn lại. Kiểm tra cọc gốc giữ nguyên. Nhân viên không có tab thống kê và không sửa được bảng giá.
3. **Chủ sân** — Thực hiện luồng tại quầy bằng tài khoản chủ sân. Trong cùng tab, mở Thống kê và đổi ngày, tháng, chỉ số so sánh từng sân. Không có phiếu thì biểu đồ sẽ trống, không tạo số liệu mẫu.

Số lượt và giá trị đơn dựa vào ngày chơi, loại đơn hủy, giữ tạm và hết hạn. Sổ quầy ghi tiền theo ngày thu. Khi chỉ có API danh sách mà thiếu báo cáo, FE tổng hợp paid theo ngày chơi và ghi rõ giới hạn này. Công suất đếm mỗi ô 30 phút đúng một lần. Khi thiếu lịch bảo trì theo thời gian, giao diện ước tính theo trạng thái sân hiện tại. Để có số liệu chính thức, báo cáo cần trả bookedMinutes và availableMinutes. Thống kê bằng giờ địa phương, dùng múi giờ Việt Nam trên máy vận hành.

## Cập nhật danh sách sân

Sau khi thay đổi sân trong SQL Server, chạy đoạn PowerShell sau **từ thư mục backend** trên máy đã cấu hình `.env`. Lệnh chỉ đọc bốn cột công khai, ghi đè tệp JSON bên FE và không thay đổi SQL Server.

```powershell
@'
import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import { getPool } from './src/config/db.js';
const pool = await getPool();
try {
    const { recordset } = await pool.request().query('SELECT id, name, type, status FROM fields ORDER BY id');
    await writeFile('../frontend/data/fields.json', JSON.stringify(recordset, null, 4) + '\n');
} finally {
    await pool.close();
}
'@ | node --input-type=module
```

Tải lại trang để xem bản xuất mới. Nếu chạy bằng Docker với Nginx, cần cập nhật bản dựng frontend. Không sao chép thông tin kết nối, bảng tài khoản hoặc dữ liệu liên hệ vào thư mục frontend.
