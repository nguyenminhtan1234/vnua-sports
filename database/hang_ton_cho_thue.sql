USE QLSANBONG;
GO

/* ---------------------------------------------------------------------
   1. Bảng tồn kho hiện tại cho từng dịch vụ phụ (quan hệ 1-1 với Services)
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ServiceInventory', N'U') IS NULL
CREATE TABLE dbo.ServiceInventory (
    ServiceId       INT          NOT NULL,
    ItemType        VARCHAR(15)  NOT NULL,  -- 'CONSUMABLE' (bán đứt) | 'RENTAL' (cho thuê)
    Unit            NVARCHAR(30) NOT NULL,  -- Chai, Lon, Bộ, Quả...
    QuantityOnHand  INT          NOT NULL CONSTRAINT DF_ServiceInv_OnHand    DEFAULT 0,
    QuantityRented  INT          NOT NULL CONSTRAINT DF_ServiceInv_Rented    DEFAULT 0,
    MinThreshold    INT          NOT NULL CONSTRAINT DF_ServiceInv_Threshold DEFAULT 5,
    UpdatedAt       DATETIME2(3) NOT NULL CONSTRAINT DF_ServiceInv_UpdatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_ServiceInventory          PRIMARY KEY (ServiceId),
    CONSTRAINT FK_ServiceInventory_Services FOREIGN KEY (ServiceId) REFERENCES dbo.Services (Id) ON DELETE CASCADE,
    CONSTRAINT CK_ServiceInventory_Type     CHECK (ItemType IN ('CONSUMABLE', 'RENTAL')),
    CONSTRAINT CK_ServiceInventory_Qty      CHECK (QuantityOnHand >= 0 AND QuantityRented >= 0 AND MinThreshold >= 0)
);
GO

/* ---------------------------------------------------------------------
   2. Bảng lịch sử biến động kho (nhập, bán, cho thuê, trả, hỏng, kiểm kê)
   --------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.InventoryTransactions', N'U') IS NULL
CREATE TABLE dbo.InventoryTransactions (
    Id         INT IDENTITY(1,1) NOT NULL,
    ServiceId  INT               NOT NULL,
    BookingId  INT               NULL,      -- Gắn với đơn đặt sân nếu phát sinh khi khách đặt/chơi
    TxType     VARCHAR(20)       NOT NULL,
    Quantity   INT               NOT NULL,
    Note       NVARCHAR(255)     NULL,
    CreatedBy  INT               NULL,      -- Nhân viên/chủ sân thao tác
    CreatedAt  DATETIME2(3)      NOT NULL CONSTRAINT DF_InvTx_CreatedAt DEFAULT SYSUTCDATETIME(),
    CONSTRAINT PK_InventoryTransactions          PRIMARY KEY (Id),
    CONSTRAINT FK_InvTx_Services                 FOREIGN KEY (ServiceId) REFERENCES dbo.Services (Id),
    CONSTRAINT FK_InvTx_Bookings                 FOREIGN KEY (BookingId) REFERENCES dbo.Bookings (Id),
    CONSTRAINT FK_InvTx_Users                    FOREIGN KEY (CreatedBy) REFERENCES dbo.Users (Id),
    CONSTRAINT CK_InvTx_Type                     CHECK (TxType IN ('IMPORT', 'SALE', 'RENT_OUT', 'RETURN', 'DAMAGED', 'ADJUST')),
    CONSTRAINT CK_InvTx_Quantity                 CHECK (Quantity > 0)
);
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InvTx_Service_Date' AND object_id = OBJECT_ID(N'dbo.InventoryTransactions'))
    CREATE INDEX IX_InvTx_Service_Date ON dbo.InventoryTransactions (ServiceId, CreatedAt DESC);
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_InvTx_Booking' AND object_id = OBJECT_ID(N'dbo.InventoryTransactions'))
    CREATE INDEX IX_InvTx_Booking ON dbo.InventoryTransactions (BookingId) WHERE BookingId IS NOT NULL;
GO

/* ---------------------------------------------------------------------
   3. Dữ liệu mẫu: Nước uống, Áo tập, Thuê bóng
   --------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Services WHERE Name = N'Nước suối')
    INSERT INTO dbo.Services (Name, Price) VALUES (N'Nước suối', 10000);
IF NOT EXISTS (SELECT 1 FROM dbo.Services WHERE Name = N'Nước tăng lực')
    INSERT INTO dbo.Services (Name, Price) VALUES (N'Nước tăng lực', 15000);
IF NOT EXISTS (SELECT 1 FROM dbo.Services WHERE Name = N'Áo tập (1 áo)')
    INSERT INTO dbo.Services (Name, Price) VALUES (N'Áo tập (1 áo)', 3000);
IF NOT EXISTS (SELECT 1 FROM dbo.Services WHERE Name = N'Thuê bóng thi đấu')
    INSERT INTO dbo.Services (Name, Price) VALUES (N'Thuê bóng thi đấu', 25000);
GO

INSERT INTO dbo.ServiceInventory (ServiceId, ItemType, Unit, QuantityOnHand, QuantityRented, MinThreshold)
SELECT s.Id, v.ItemType, v.Unit, v.QtyOnHand, 0, v.MinThreshold
FROM (VALUES
    (N'Nước suối',         'CONSUMABLE', N'Chai', 100, 20),
    (N'Nước tăng lực',     'CONSUMABLE', N'Lon',   60, 15),
    (N'Áo tập (1 áo)', 'RENTAL',     N'Bộ',    60,  2),
    (N'Thuê bóng thi đấu', 'RENTAL',     N'Quả',   12,  3)
) AS v (ServiceName, ItemType, Unit, QtyOnHand, MinThreshold)
INNER JOIN dbo.Services s ON s.Name = v.ServiceName
WHERE NOT EXISTS (SELECT 1 FROM dbo.ServiceInventory i WHERE i.ServiceId = s.Id);
GO

/* ---------------------------------------------------------------------
   4. Kiểm tra nhanh danh sách tồn kho
   --------------------------------------------------------------------- */
SELECT 
    s.Name AS TenDichVu,
    s.Price AS DonGia,
    i.ItemType AS Loai,
    i.Unit AS DonVi,
    i.QuantityOnHand AS TonKhoSanSang,
    i.QuantityRented AS DangChoThue,
    CASE WHEN i.QuantityOnHand <= i.MinThreshold THEN N'Sắp hết' ELSE N'Đủ hàng' END AS TrangThai
FROM dbo.ServiceInventory i
INNER JOIN dbo.Services s ON s.Id = i.ServiceId;
GO