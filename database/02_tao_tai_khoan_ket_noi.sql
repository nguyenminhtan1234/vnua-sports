/* =====================================================================
   TUỲ CHỌN - Tạo tài khoản SQL Server riêng cho backend (khuyên dùng
   thay vì dùng 'sa'). Chạy SAU khi đã chạy 01_QLSANBONG.sql.

   !!! ĐỔI MẬT KHẨU bên dưới trước khi chạy, rồi ghi cùng mật khẩu đó
       vào DB_USER / DB_PASSWORD trong backend/.env
   ===================================================================== */
USE master;
GO
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'vnua_app')
    CREATE LOGIN vnua_app WITH PASSWORD = N'Doi_Mat_Khau_Cua_Ban_1!', CHECK_POLICY = OFF;
GO

USE QLSANBONG;
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'vnua_app')
    CREATE USER vnua_app FOR LOGIN vnua_app;
GO

-- Đọc/ghi dữ liệu trong các bảng
ALTER ROLE db_datareader ADD MEMBER vnua_app;
ALTER ROLE db_datawriter ADD MEMBER vnua_app;
GO

-- Cho phép sinh mã đơn VNUA-1001, VNUA-1002... (NEXT VALUE FOR cần quyền UPDATE trên sequence)
GRANT UPDATE ON OBJECT::dbo.BookingCodeSeq TO vnua_app;
GO
