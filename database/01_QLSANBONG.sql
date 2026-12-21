/* =====================================================================
   VNUA SPORTS - CƠ SỞ DỮ LIỆU QLSANBONG (SQL Server 2016 trở lên)
   ---------------------------------------------------------------------
   Cách chạy: mở file này trong SSMS -> bấm Execute (F5).
   - Script chạy lại nhiều lần vẫn an toàn (chỉ tạo cái nào chưa có).
   - Nếu database QLSANBONG đã tồn tại (đang trống) thì dùng luôn.
   ---------------------------------------------------------------------
   Quy ước thời gian:
   - PlayDate     : ngày chơi (kiểu DATE, giờ Việt Nam)
   - StartMinute  : giờ bắt đầu tính bằng PHÚT từ 00:00  (17:30 -> 1050)
   - Mỗi đơn chiếm các ô 30 phút trong bảng BookingSlots.
     Khoá chính (FieldId, PlayDate, StartMinute) chính là "chốt chặn"
     chống trùng lịch ở mức CSDL: hai người đặt cùng ô -> người sau lỗi.
   - CreatedAt/UpdatedAt/HoldExpiresAt lưu giờ UTC (SYSUTCDATETIME()).
   ===================================================================== */

USE master;
GO
IF DB_ID(N'QLSANBONG') IS NULL
    CREATE DATABASE QLSANBONG;
GO
USE QLSANBONG;
GO

/* ---------------------------------------------------------------------
   1. Users - tài khoản (CUSTOMER / STAFF / OWNER)
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.Users', N'U') IS NULL
CREATE TABLE dbo.Users (
    Id           INT IDENTITY(1,1) NOT NULL,
    Name         NVARCHAR(100) NOT NULL,
    Email        NVARCHAR(255) NOT NULL,
    Phone        NVARCHAR(20)  NULL,
    PasswordHash NVARCHAR(100) NOT NULL,
    Role         VARCHAR(10)   NOT NULL CONSTRAINT DF_Users_Role      DEFAULT 'CUSTOMER',
    CreatedAt    DATETIME2(3)  NOT NULL CONSTRAINT DF_Users_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt    DATETIME2(3)  NOT NULL CONSTRAINT DF_Users_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Users       PRIMARY KEY (Id),
    CONSTRAINT UQ_Users_Email UNIQUE (Email),
    CONSTRAINT CK_Users_Role  CHECK (Role IN ('CUSTOMER', 'STAFF', 'OWNER'))
);
GO

/* ---------------------------------------------------------------------
   2. Fields - sân bóng (5, 7 hoặc 11 người)
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.Fields', N'U') IS NULL
CREATE TABLE dbo.Fields (
    Id          INT IDENTITY(1,1) NOT NULL,
    Name        NVARCHAR(150) COLLATE Vietnamese_CI_AS NOT NULL,
    Players     TINYINT       NOT NULL,
    Address     NVARCHAR(255) NOT NULL,
    Distance    INT           NOT NULL CONSTRAINT DF_Fields_Distance    DEFAULT 0,
    Rating      DECIMAL(2,1)  NOT NULL CONSTRAINT DF_Fields_Rating      DEFAULT 0,
    Reviews     INT           NOT NULL CONSTRAINT DF_Fields_Reviews     DEFAULT 0,
    Maintenance BIT           NOT NULL CONSTRAINT DF_Fields_Maintenance DEFAULT 0,
    CreatedAt   DATETIME2(3)  NOT NULL CONSTRAINT DF_Fields_CreatedAt   DEFAULT SYSUTCDATETIME(),
    UpdatedAt   DATETIME2(3)  NOT NULL CONSTRAINT DF_Fields_UpdatedAt   DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Fields          PRIMARY KEY (Id),
    CONSTRAINT UQ_Fields_Name     UNIQUE (Name),
    CONSTRAINT CK_Fields_Players  CHECK (Players IN (5, 7, 11)),
    CONSTRAINT CK_Fields_Distance CHECK (Distance >= 0)
);
GO

/* ---------------------------------------------------------------------
   3. FieldRates - 6 đơn giá/giờ của mỗi sân
      RateIndex 0..2 = Thứ 2-6 : 06-16h | 16-18h | 18-22h
      RateIndex 3..5 = Thứ 7-CN: 06-16h | 16-18h | 18-22h
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.FieldRates', N'U') IS NULL
CREATE TABLE dbo.FieldRates (
    FieldId   INT     NOT NULL,
    RateIndex TINYINT NOT NULL,
    Price     INT     NOT NULL,
    CONSTRAINT PK_FieldRates        PRIMARY KEY (FieldId, RateIndex),
    CONSTRAINT FK_FieldRates_Fields FOREIGN KEY (FieldId) REFERENCES dbo.Fields (Id) ON DELETE CASCADE,
    CONSTRAINT CK_FieldRates_Index  CHECK (RateIndex BETWEEN 0 AND 5),
    CONSTRAINT CK_FieldRates_Price  CHECK (Price BETWEEN 1000 AND 100000000 AND Price % 1000 = 0)
);
GO

/* ---------------------------------------------------------------------
   4. Services - dịch vụ đi kèm (nước uống, áo tập, thuê bóng...)
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.Services', N'U') IS NULL
CREATE TABLE dbo.Services (
    Id    INT IDENTITY(1,1) NOT NULL,
    Name  NVARCHAR(100) COLLATE Vietnamese_CI_AS NOT NULL,
    Price INT NOT NULL,
    CONSTRAINT PK_Services       PRIMARY KEY (Id),
    CONSTRAINT UQ_Services_Name  UNIQUE (Name),
    CONSTRAINT CK_Services_Price CHECK (Price BETWEEN 0 AND 100000000)
);
GO

/* ---------------------------------------------------------------------
   5. Bookings - đơn đặt sân
      Status: TEMP_LOCKED, PENDING_CONFIRMATION, CONFIRMED, IN_USE,
              PENDING_PAYMENT, COMPLETED, CANCELLED, EXPIRED
      Total/Deposit là "ảnh chụp" tại thời điểm đặt: sau này chủ sân
      đổi bảng giá thì đơn cũ vẫn giữ nguyên số tiền.
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.BookingCodeSeq', N'SO') IS NULL
    CREATE SEQUENCE dbo.BookingCodeSeq AS INT START WITH 1001 INCREMENT BY 1;
GO

IF OBJECT_ID(N'dbo.Bookings', N'U') IS NULL
CREATE TABLE dbo.Bookings (
    Id            INT IDENTITY(1,1) NOT NULL,
    Code          VARCHAR(20)   NOT NULL,
    UserId        INT           NOT NULL,
    FieldId       INT           NOT NULL,
    PlayDate      DATE          NOT NULL,
    StartMinute   SMALLINT      NOT NULL,
    DurationMin   SMALLINT      NOT NULL,
    ContactName   NVARCHAR(100) NOT NULL,
    ContactPhone  NVARCHAR(20)  NOT NULL,
    ContactEmail  NVARCHAR(255) NULL,
    PaymentMethod VARCHAR(12)   NOT NULL,
    Status        VARCHAR(20)   NOT NULL,
    Paid          INT           NOT NULL CONSTRAINT DF_Bookings_Paid      DEFAULT 0,
    Deposit       INT           NOT NULL,
    Total         INT           NOT NULL,
    HoldExpiresAt DATETIME2(3)  NULL,
    CancelReason  NVARCHAR(255) NULL,
    CreatedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_Bookings_CreatedAt DEFAULT SYSUTCDATETIME(),
    UpdatedAt     DATETIME2(3)  NOT NULL CONSTRAINT DF_Bookings_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_Bookings        PRIMARY KEY (Id),
    CONSTRAINT UQ_Bookings_Code   UNIQUE (Code),
    CONSTRAINT FK_Bookings_Users  FOREIGN KEY (UserId)  REFERENCES dbo.Users  (Id),
    CONSTRAINT FK_Bookings_Fields FOREIGN KEY (FieldId) REFERENCES dbo.Fields (Id),
    CONSTRAINT CK_Bookings_Time   CHECK (StartMinute BETWEEN 360 AND 1290 AND StartMinute % 30 = 0
                                         AND DurationMin >= 60 AND DurationMin % 30 = 0
                                         AND StartMinute + DurationMin <= 1320),
    CONSTRAINT CK_Bookings_Method CHECK (PaymentMethod IN ('AT_FIELD', 'QR_TRANSFER')),
    CONSTRAINT CK_Bookings_Status CHECK (Status IN ('TEMP_LOCKED', 'PENDING_CONFIRMATION', 'CONFIRMED',
                                         'IN_USE', 'PENDING_PAYMENT', 'COMPLETED', 'CANCELLED', 'EXPIRED')),
    CONSTRAINT CK_Bookings_Money  CHECK (Paid >= 0 AND Deposit >= 0 AND Total >= 0)
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Bookings_User' AND object_id = OBJECT_ID(N'dbo.Bookings'))
    CREATE INDEX IX_Bookings_User ON dbo.Bookings (UserId, PlayDate);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Bookings_Date' AND object_id = OBJECT_ID(N'dbo.Bookings'))
    CREATE INDEX IX_Bookings_Date ON dbo.Bookings (PlayDate, FieldId);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Bookings_Hold' AND object_id = OBJECT_ID(N'dbo.Bookings'))
    CREATE INDEX IX_Bookings_Hold ON dbo.Bookings (Status, HoldExpiresAt);
GO

/* ---------------------------------------------------------------------
   6. BookingLines - các dòng tiền đặt trước (tiền sân + dịch vụ đặt trước)
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.BookingLines', N'U') IS NULL
CREATE TABLE dbo.BookingLines (
    Id        INT IDENTITY(1,1) NOT NULL,
    BookingId INT           NOT NULL,
    SortOrder SMALLINT      NOT NULL,
    Label     NVARCHAR(150) NOT NULL,
    Cost      INT           NOT NULL,
    CONSTRAINT PK_BookingLines          PRIMARY KEY (Id),
    CONSTRAINT FK_BookingLines_Bookings FOREIGN KEY (BookingId) REFERENCES dbo.Bookings (Id) ON DELETE CASCADE,
    CONSTRAINT CK_BookingLines_Cost     CHECK (Cost >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_BookingLines_Booking' AND object_id = OBJECT_ID(N'dbo.BookingLines'))
    CREATE INDEX IX_BookingLines_Booking ON dbo.BookingLines (BookingId);
GO

/* ---------------------------------------------------------------------
   7. BookingExtras - dịch vụ phát sinh khi đang chơi (nhân viên thêm)
      Lưu cả tên và đơn giá tại thời điểm thêm.
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.BookingExtras', N'U') IS NULL
CREATE TABLE dbo.BookingExtras (
    BookingId INT           NOT NULL,
    ServiceId INT           NOT NULL,
    Name      NVARCHAR(100) NOT NULL,
    Price     INT           NOT NULL,
    Quantity  SMALLINT      NOT NULL,
    CONSTRAINT PK_BookingExtras          PRIMARY KEY (BookingId, ServiceId),
    CONSTRAINT FK_BookingExtras_Bookings FOREIGN KEY (BookingId) REFERENCES dbo.Bookings (Id) ON DELETE CASCADE,
    CONSTRAINT FK_BookingExtras_Services FOREIGN KEY (ServiceId) REFERENCES dbo.Services (Id),
    CONSTRAINT CK_BookingExtras_Qty      CHECK (Quantity BETWEEN 1 AND 99)
);
GO

/* ---------------------------------------------------------------------
   8. BookingSlots - các ô 30 phút đang bị giữ chỗ (CHỐNG TRÙNG LỊCH)
      Đơn bị huỷ / hết hạn giữ chỗ -> backend xoá các dòng của đơn đó.
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.BookingSlots', N'U') IS NULL
CREATE TABLE dbo.BookingSlots (
    FieldId     INT      NOT NULL,
    PlayDate    DATE     NOT NULL,
    StartMinute SMALLINT NOT NULL,
    BookingId   INT      NOT NULL,
    CONSTRAINT PK_BookingSlots          PRIMARY KEY (FieldId, PlayDate, StartMinute),
    CONSTRAINT FK_BookingSlots_Fields   FOREIGN KEY (FieldId)   REFERENCES dbo.Fields   (Id),
    CONSTRAINT FK_BookingSlots_Bookings FOREIGN KEY (BookingId) REFERENCES dbo.Bookings (Id) ON DELETE CASCADE
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_BookingSlots_Booking' AND object_id = OBJECT_ID(N'dbo.BookingSlots'))
    CREATE INDEX IX_BookingSlots_Booking ON dbo.BookingSlots (BookingId);
GO

/* =====================================================================
   DỮ LIỆU MẪU (khớp với frontend/js/data.js)
   Mật khẩu: owner = Admin@123 | staff = Staff@123 | khách = User@123
   (đã băm bcrypt, không lưu mật khẩu thô trong CSDL)
   ===================================================================== */
INSERT INTO dbo.Users (Name, Email, Phone, PasswordHash, Role)
SELECT v.Name, v.Email, v.Phone, v.PasswordHash, v.Role
FROM (VALUES
    (N'Chủ sân VNUA',    N'owner@vnuasports.vn',    N'0901000001', N'$2a$10$R1Q6wmHTxdw9riCIxqcKnuUIkMqMxwIrFcDe1qGf9/lDzjARuzWHm', 'OWNER'),
    (N'Nhân viên Quầy',  N'staff@vnuasports.vn',    N'0901000002', N'$2a$10$Iu52aysgaFeg/9t.3kcRnenmCfduU30enYPeIkVRp1Lq8UbXQOtJm', 'STAFF'),
    (N'Nguyễn Minh Anh', N'sinhvien1@vnua.edu.vn',  N'0900000000', N'$2a$10$a0kUbxMRXBrvVyOYPx64TuTp2MG8Mh7Pf8uLSkEbLkQJ8xZCQlJlW', 'CUSTOMER')
) AS v (Name, Email, Phone, PasswordHash, Role)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Users u WHERE u.Email = v.Email);
GO

INSERT INTO dbo.Fields (Name, Players, Address, Distance, Rating, Reviews, Maintenance)
SELECT v.Name, v.Players, v.Address, v.Distance, v.Rating, v.Reviews, v.Maintenance
FROM (VALUES
    (N'Sân cỏ nhân tạo VNUA 1', 7,  N'Khu liên hợp thể thao VNUA',  200, 4.9, 128, 0),
    (N'Sân cỏ nhân tạo VNUA 2', 5,  N'Gần khu ký túc xá sinh viên', 350, 4.8,  96, 0),
    (N'Sân bóng trung tâm VNUA', 7, N'Trâu Quỳ, Gia Lâm, Hà Nội',   500, 4.9, 214, 0),
    (N'Sân vận động VNUA',      11, N'Khu liên hợp thể thao VNUA',  600, 4.8,  82, 1)
) AS v (Name, Players, Address, Distance, Rating, Reviews, Maintenance)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Fields f WHERE f.Name = v.Name);
GO

INSERT INTO dbo.FieldRates (FieldId, RateIndex, Price)
SELECT f.Id, p.RateIndex, p.Price
FROM (VALUES
    (N'Sân cỏ nhân tạo VNUA 1', 200000, 250000, 300000, 250000, 300000, 400000),
    (N'Sân cỏ nhân tạo VNUA 2', 150000, 180000, 220000, 180000, 220000, 260000),
    (N'Sân bóng trung tâm VNUA', 220000, 280000, 350000, 270000, 330000, 420000),
    (N'Sân vận động VNUA',      350000, 400000, 500000, 400000, 500000, 600000)
) AS v (Name, R0, R1, R2, R3, R4, R5)
JOIN dbo.Fields f ON f.Name = v.Name
CROSS APPLY (VALUES (0, v.R0), (1, v.R1), (2, v.R2), (3, v.R3), (4, v.R4), (5, v.R5)) AS p (RateIndex, Price)
WHERE NOT EXISTS (SELECT 1 FROM dbo.FieldRates x WHERE x.FieldId = f.Id AND x.RateIndex = p.RateIndex);
GO

INSERT INTO dbo.Services (Name, Price)
SELECT v.Name, v.Price
FROM (VALUES
    (N'Nước uống', 10000),
    (N'Áo tập',     5000),
    (N'Thuê bóng', 20000)
) AS v (Name, Price)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Services s WHERE s.Name = v.Name);
GO

/* Kiểm tra nhanh: Users=3, Fields=4, FieldRates=24, Services=3 */
SELECT
    (SELECT COUNT(*) FROM dbo.Users)      AS Users,
    (SELECT COUNT(*) FROM dbo.Fields)     AS Fields,
    (SELECT COUNT(*) FROM dbo.FieldRates) AS FieldRates,
    (SELECT COUNT(*) FROM dbo.Services)   AS Services;
GO
