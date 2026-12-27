import { DEFAULT_SERVICES } from '../src/services/pricing.service.js';

const SEED_FIELDS = [
  { id: 1, name: 'Sân 7 người - A1', type: '7v7' },
  { id: 2, name: 'Sân 5 người - B1', type: '5v5' },
  { id: 3, name: 'Sân 11 người - C1', type: '11v11' },
];

export async function seedCatalog(db) {
  // Giữ mã sân trùng với danh mục dự phòng trên FE, không ghi đè sân đã có.
  for (const field of SEED_FIELDS) {
    await db.query(
      `IF NOT EXISTS (SELECT 1 FROM fields WHERE id = @p1 OR name = @p2)
       BEGIN
         SET IDENTITY_INSERT fields ON;
         INSERT INTO fields (id, name, type, status, created_at, updated_at)
         VALUES (@p1, @p2, @p3, 'AVAILABLE', SYSUTCDATETIME(), SYSUTCDATETIME());
         SET IDENTITY_INSERT fields OFF;
       END`,
      [field.id, field.name, field.type]
    );
  }

  for (const service of DEFAULT_SERVICES) {
    await db.query(
      `IF NOT EXISTS (SELECT 1 FROM dbo.services WHERE name = @p1)
         INSERT INTO dbo.services (name, unit_price, is_active) VALUES (@p1, @p2, 1)`,
      [service.name, service.price]
    );
  }
}
