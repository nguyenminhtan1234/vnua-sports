-- Mở rộng database vnua_sports đã có 4 bảng do Prisma tạo.
-- Chạy nguyên file trong một kết nối riêng, không chạy kèm 01/02 của QLSANBONG.
-- Chỉ thêm cấu trúc. Tiền tính bằng VND, thời điểm datetime2 ghi theo UTC.
SET XACT_ABORT ON;
SET NOCOUNT ON;
IF DB_NAME() <> N'vnua_sports'
    THROW 51000, N'Hãy kết nối vào database vnua_sports.', 1;
IF @@TRANCOUNT <> 0
    THROW 51001, N'Hãy chạy trong một kết nối không có giao dịch đang mở.', 1;

BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @lock_result int;
    EXEC @lock_result = sys.sp_getapplock
        @Resource = N'vnua_sports_03_booking', @LockMode = 'Exclusive',
        @LockOwner = 'Transaction', @LockTimeout = 10000;
    IF @lock_result < 0
        THROW 51002, N'Không lấy được khóa cập nhật cấu trúc.', 1;
    IF OBJECT_ID(N'dbo.users', N'U') IS NULL OR OBJECT_ID(N'dbo.fields', N'U') IS NULL
        OR OBJECT_ID(N'dbo.bookings', N'U') IS NULL OR OBJECT_ID(N'dbo.booking_slots', N'U') IS NULL
        THROW 51003, N'Thiếu bảng gốc của vnua_sports.', 1;

    -- Cho phép BE hiện tại tiếp tục ghi đơn chưa có dữ liệu thanh toán.
    IF COL_LENGTH('dbo.fields','address') IS NULL
        ALTER TABLE dbo.fields ADD address nvarchar(255) NULL;
    IF COL_LENGTH('dbo.bookings','contact_name') IS NULL
        ALTER TABLE dbo.bookings ADD contact_name nvarchar(100) NULL;
    IF COL_LENGTH('dbo.bookings','contact_phone') IS NULL
        ALTER TABLE dbo.bookings ADD contact_phone nvarchar(25) NULL;
    IF COL_LENGTH('dbo.bookings','contact_email') IS NULL
        ALTER TABLE dbo.bookings ADD contact_email nvarchar(255) NULL;
    IF COL_LENGTH('dbo.bookings','original_total') IS NULL
        ALTER TABLE dbo.bookings ADD original_total bigint NULL;
    IF COL_LENGTH('dbo.bookings','deposit') IS NULL
        ALTER TABLE dbo.bookings ADD deposit bigint NULL;
    IF COL_LENGTH('dbo.bookings','total') IS NULL
        ALTER TABLE dbo.bookings ADD total bigint NULL;
    IF COL_LENGTH('dbo.bookings','paid') IS NULL
        ALTER TABLE dbo.bookings ADD paid bigint NULL;
    IF COL_LENGTH('dbo.bookings','checked_in_at') IS NULL
        ALTER TABLE dbo.bookings ADD checked_in_at datetime2(3) NULL;
    IF COL_LENGTH('dbo.bookings','checked_out_at') IS NULL
        ALTER TABLE dbo.bookings ADD checked_out_at datetime2(3) NULL;

    -- Biên dịch sau khi SQL Server đã thêm cột trong cùng giao dịch.
    IF OBJECT_ID('dbo.CK_bookings_original_total', 'C') IS NULL
        EXEC(N'ALTER TABLE dbo.bookings WITH CHECK ADD CONSTRAINT CK_bookings_original_total CHECK (original_total >= 0)');
    IF OBJECT_ID('dbo.CK_bookings_deposit', 'C') IS NULL
        EXEC(N'ALTER TABLE dbo.bookings WITH CHECK ADD CONSTRAINT CK_bookings_deposit CHECK (deposit >= 0)');
    IF OBJECT_ID('dbo.CK_bookings_total', 'C') IS NULL
        EXEC(N'ALTER TABLE dbo.bookings WITH CHECK ADD CONSTRAINT CK_bookings_total CHECK (total >= 0)');
    IF OBJECT_ID('dbo.CK_bookings_paid', 'C') IS NULL
        EXEC(N'ALTER TABLE dbo.bookings WITH CHECK ADD CONSTRAINT CK_bookings_paid CHECK (paid >= 0)');
    IF OBJECT_ID('dbo.CK_bookings_checkout', 'C') IS NULL
        EXEC(N'ALTER TABLE dbo.bookings WITH CHECK ADD CONSTRAINT CK_bookings_checkout
            CHECK (checked_out_at IS NULL OR (checked_in_at IS NOT NULL AND checked_out_at >= checked_in_at))');

    -- 0–2 cho thứ Hai đến thứ Sáu, 3–5 cho cuối tuần.
    -- Mỗi nhóm lần lượt ứng với 06–16h, 16–18h, 18–22h theo giờ Việt Nam.
    IF OBJECT_ID('dbo.field_rates','U') IS NULL
        CREATE TABLE dbo.field_rates (
            field_id int NOT NULL CONSTRAINT FK_field_rates_field REFERENCES dbo.fields(id),
            rate_index tinyint NOT NULL,
            price_per_hour int NOT NULL,
            CONSTRAINT PK_field_rates PRIMARY KEY (field_id,rate_index),
            CONSTRAINT CK_field_rates_index CHECK (rate_index BETWEEN 0 AND 5),
            CONSTRAINT CK_field_rates_price CHECK (price_per_hour BETWEEN 1000 AND 100000000 AND price_per_hour % 1000 = 0)
        );

    IF OBJECT_ID('dbo.services','U') IS NULL
        CREATE TABLE dbo.services (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_services PRIMARY KEY,
            name nvarchar(100) NOT NULL CONSTRAINT UQ_services_name UNIQUE,
            unit_price int NOT NULL CONSTRAINT CK_services_price CHECK (unit_price >= 0),
            is_active bit NOT NULL CONSTRAINT DF_services_active DEFAULT (1)
        );

    -- Mỗi ô dài 30 phút tính từ 06h. Lưu giá tại lúc đặt để giữ lịch sử.
    IF OBJECT_ID('dbo.booking_lines','U') IS NULL
        CREATE TABLE dbo.booking_lines (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_booking_lines PRIMARY KEY,
            booking_id int NOT NULL CONSTRAINT FK_booking_lines_booking REFERENCES dbo.bookings(id),
            start_slot tinyint NOT NULL,
            slot_count tinyint NOT NULL,
            rate_index tinyint NOT NULL,
            unit_price int NOT NULL,
            amount bigint NOT NULL,
            CONSTRAINT UQ_booking_lines_start UNIQUE (booking_id,start_slot),
            CONSTRAINT CK_booking_lines_slots CHECK (start_slot BETWEEN 0 AND 31 AND slot_count >= 1
                AND CONVERT(int,start_slot) + slot_count <= 32),
            CONSTRAINT CK_booking_lines_rate CHECK (rate_index BETWEEN 0 AND 5),
            CONSTRAINT CK_booking_lines_price CHECK (unit_price >= 0 AND amount >= 0)
        );

    IF OBJECT_ID('dbo.booking_extras','U') IS NULL
        CREATE TABLE dbo.booking_extras (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_booking_extras PRIMARY KEY,
            booking_id int NOT NULL CONSTRAINT FK_booking_extras_booking REFERENCES dbo.bookings(id),
            service_id int NOT NULL CONSTRAINT FK_booking_extras_service REFERENCES dbo.services(id),
            name_snapshot nvarchar(100) NOT NULL,
            unit_price int NOT NULL CONSTRAINT CK_booking_extras_price CHECK (unit_price >= 0),
            quantity int NOT NULL CONSTRAINT CK_booking_extras_quantity CHECK (quantity BETWEEN 1 AND 99),
            phase varchar(12) NOT NULL CONSTRAINT CK_booking_extras_phase CHECK (phase IN ('PREORDER','ON_SITE'))
        );

    -- Ứng dụng dùng lại request_id khi gửi lại cùng một yêu cầu.
    IF OBJECT_ID('dbo.payments','U') IS NULL
        CREATE TABLE dbo.payments (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_payments PRIMARY KEY,
            booking_id int NOT NULL CONSTRAINT FK_payments_booking REFERENCES dbo.bookings(id),
            kind varchar(12) NOT NULL CONSTRAINT CK_payments_kind CHECK (kind IN ('DEPOSIT','BALANCE','REFUND')),
            amount bigint NOT NULL CONSTRAINT CK_payments_amount CHECK (amount > 0),
            method varchar(20) NOT NULL CONSTRAINT CK_payments_method CHECK (method IN ('AT_FIELD','QR_TRANSFER')),
            status varchar(12) NOT NULL CONSTRAINT CK_payments_status CHECK (status IN ('PENDING','SUCCESS','FAILED')),
            occurred_at datetime2(3) NOT NULL CONSTRAINT DF_payments_occurred DEFAULT SYSUTCDATETIME(),
            recorded_by int NULL CONSTRAINT FK_payments_user REFERENCES dbo.users(id),
            request_id uniqueidentifier NOT NULL CONSTRAINT UQ_payments_request UNIQUE
        );

    IF OBJECT_ID('dbo.maintenance_windows','U') IS NULL
        CREATE TABLE dbo.maintenance_windows (
            id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_maintenance_windows PRIMARY KEY,
            field_id int NOT NULL CONSTRAINT FK_maintenance_windows_field REFERENCES dbo.fields(id),
            starts_at datetime2(3) NOT NULL,
            ends_at datetime2(3) NULL,
            reason nvarchar(255) NULL,
            created_by int NOT NULL CONSTRAINT FK_maintenance_windows_user REFERENCES dbo.users(id),
            CONSTRAINT CK_maintenance_windows_time CHECK (ends_at IS NULL OR ends_at > starts_at)
        );

    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.payments') AND name = 'IX_payments_status_time')
        CREATE INDEX IX_payments_status_time ON dbo.payments(status,occurred_at);
    IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.maintenance_windows') AND name = 'IX_maintenance_windows_field_start')
        CREATE INDEX IX_maintenance_windows_field_start ON dbo.maintenance_windows(field_id,starts_at);

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
