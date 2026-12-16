// =============================================================================
// VNUA SPORTS - Seed Script tạo dữ liệu mẫu ban đầu
// Chạy lệnh: npx prisma db seed (hoặc node prisma/seed.js)
// =============================================================================

require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

/**
 * Khởi tạo PrismaClient tương thích cả Prisma 7 (Driver Adapter) và Prisma 6.
 */
function createPrismaClient() {
  try {
    const { PrismaPg } = require('@prisma/adapter-pg');
    const { Pool } = require('pg');
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const adapter = new PrismaPg(pool);
    return {
      prisma: new PrismaClient({ adapter }),
      disconnect: async (prisma) => {
        await prisma.$disconnect();
        await pool.end();
      },
    };
  } catch (err) {
    if (err.code !== 'MODULE_NOT_FOUND') {
      throw err;
    }
    const prisma = new PrismaClient();
    return {
      prisma,
      disconnect: async (client) => client.$disconnect(),
    };
  }
}

function formatDateYMD(date) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatDateDDMM(date) {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${d}${m}`;
}

function getDateOnlyUTC(offsetDays = 0) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
}

function getDayType(date) {
  const day = date.getUTCDay(); // 0 = CN, 6 = T7
  return day === 0 || day === 6 ? 'WEEKEND' : 'WEEKDAY';
}

async function main() {
  const { prisma, disconnect } = createPrismaClient();

  try {
    console.log('🌱 Bắt đầu seed dữ liệu mẫu cho hệ thống VNUA SPORTS...');

    // -------------------------------------------------------------------------
    // 1. TẠO NGƯỜI DÙNG MẪU (3 VAI TRÒ: OWNER, STAFF, CUSTOMER)
    // -------------------------------------------------------------------------
    const ownerPassword = await bcrypt.hash('Admin@123', 10);
    const staffPassword = await bcrypt.hash('Staff@123', 10);
    const customerPassword = await bcrypt.hash('User@123', 10);

    const owner = await prisma.user.upsert({
      where: { email: 'owner@vnuasports.vn' },
      update: {},
      create: {
        fullName: 'Nguyễn Minh Tuấn (Chủ sân)',
        email: 'owner@vnuasports.vn',
        phone: '0981000001',
        passwordHash: ownerPassword,
        role: 'OWNER',
      },
    });

    const staff = await prisma.user.upsert({
      where: { email: 'staff@vnuasports.vn' },
      update: {},
      create: {
        fullName: 'Phạm Văn Hùng (Nhân viên trực sân)',
        email: 'staff@vnuasports.vn',
        phone: '0981000002',
        passwordHash: staffPassword,
        role: 'STAFF',
      },
    });

    const customer1 = await prisma.user.upsert({
      where: { email: 'sinhvien1@vnua.edu.vn' },
      update: {},
      create: {
        fullName: 'Trần Đức Anh',
        email: 'sinhvien1@vnua.edu.vn',
        phone: '0981000003',
        passwordHash: customerPassword,
        role: 'CUSTOMER',
      },
    });

    const customer2 = await prisma.user.upsert({
      where: { email: 'sinhvien2@vnua.edu.vn' },
      update: {},
      create: {
        fullName: 'Lê Quang Hải',
        email: 'sinhvien2@vnua.edu.vn',
        phone: '0981000004',
        passwordHash: customerPassword,
        role: 'CUSTOMER',
      },
    });

    console.log('✅ Đã tạo 4 tài khoản mẫu (OWNER, STAFF, CUSTOMER).');

    // -------------------------------------------------------------------------
    // 2. TẠO 3 SÂN BÓNG MẪU THEO ĐẶC TẢ VNUA SPORTS
    // -------------------------------------------------------------------------
    const fieldsData = [
      {
        code: 'VNUA-01',
        name: 'Sân cỏ nhân tạo VNUA 1',
        type: 'FIELD_7',
        basePrice: 300000,
        depositPercent: 30,
        description:
          'Sân 7 người tiêu chuẩn mặt cỏ nhân tạo cao cấp, hệ thống đèn LED chống chói phục vụ thi đấu buổi tối.',
        imageUrl: '/images/fields/vnua-san-1.jpg',
        amenities: ['Đèn LED cao áp', 'Nước uống miễn phí', 'Phòng thay đồ', 'Bãi giữ xe'],
        status: 'ACTIVE',
      },
      {
        code: 'VNUA-02',
        name: 'Sân cỏ nhân tạo VNUA 2',
        type: 'FIELD_5',
        basePrice: 220000,
        depositPercent: 30,
        description:
          'Sân 5 người phù hợp cho sinh viên giao hữu nhanh, mặt cỏ êm giảm chấn thương, có lưới chắn bóng bao quanh.',
        imageUrl: '/images/fields/vnua-san-2.jpg',
        amenities: ['Đèn LED', 'Lưới chắn bóng', 'Ghế chờ có mái che', 'Bãi giữ xe'],
        status: 'ACTIVE',
      },
      {
        code: 'VNUA-TT',
        name: 'Sân bóng trung tâm VNUA',
        type: 'FIELD_7',
        basePrice: 350000,
        depositPercent: 30,
        description:
          'Sân 7 người vị trí trung tâm Học viện, khán đài mini, hệ thống thoát nước nhanh và âm thanh sự kiện giải đấu.',
        imageUrl: '/images/fields/vnua-san-tt.jpg',
        amenities: ['Đèn LED thi đấu', 'Khán đài mini', 'Phòng thay đồ VIP', 'Wifi', 'Căng tin'],
        status: 'ACTIVE',
      },
    ];

    const fields = {};
    for (const f of fieldsData) {
      fields[f.code] = await prisma.field.upsert({
        where: { code: f.code },
        update: {
          name: f.name,
          type: f.type,
          basePrice: f.basePrice,
          depositPercent: f.depositPercent,
          description: f.description,
          amenities: f.amenities,
          status: f.status,
        },
        create: f,
      });
    }

    console.log('✅ Đã tạo 3 sân mẫu: VNUA 1 (300k/h), VNUA 2 (220k/h), Trung tâm VNUA (350k/h).');

    // -------------------------------------------------------------------------
    // 3. TẠO KHUNG GIỜ THEO 3 BUỔI (SÁNG / CHIỀU / TỐI)
    // -------------------------------------------------------------------------
    const timeSlotsData = [
      // Buổi Sáng (MORNING)
      { code: 'SLOT_06_07', label: '06:00 - 07:00', startTime: '06:00', endTime: '07:00', session: 'MORNING', slotType: 'NORMAL', sortOrder: 1 },
      { code: 'SLOT_07_08', label: '07:00 - 08:00', startTime: '07:00', endTime: '08:00', session: 'MORNING', slotType: 'NORMAL', sortOrder: 2 },
      { code: 'SLOT_08_09', label: '08:00 - 09:00', startTime: '08:00', endTime: '09:00', session: 'MORNING', slotType: 'NORMAL', sortOrder: 3 },
      { code: 'SLOT_09_10', label: '09:00 - 10:00', startTime: '09:00', endTime: '10:00', session: 'MORNING', slotType: 'NORMAL', sortOrder: 4 },
      // Buổi Chiều (AFTERNOON)
      { code: 'SLOT_14_15', label: '14:00 - 15:00', startTime: '14:00', endTime: '15:00', session: 'AFTERNOON', slotType: 'NORMAL', sortOrder: 5 },
      { code: 'SLOT_15_16', label: '15:00 - 16:00', startTime: '15:00', endTime: '16:00', session: 'AFTERNOON', slotType: 'NORMAL', sortOrder: 6 },
      { code: 'SLOT_16_17', label: '16:00 - 17:00', startTime: '16:00', endTime: '17:00', session: 'AFTERNOON', slotType: 'NORMAL', sortOrder: 7 },
      { code: 'SLOT_17_18', label: '17:00 - 18:00', startTime: '17:00', endTime: '18:00', session: 'AFTERNOON', slotType: 'PEAK', sortOrder: 8 },
      // Buổi Tối (EVENING)
      { code: 'SLOT_18_19', label: '18:00 - 19:00', startTime: '18:00', endTime: '19:00', session: 'EVENING', slotType: 'PEAK', sortOrder: 9 },
      { code: 'SLOT_19_20', label: '19:00 - 20:00', startTime: '19:00', endTime: '20:00', session: 'EVENING', slotType: 'PEAK', sortOrder: 10 },
      { code: 'SLOT_20_21', label: '20:00 - 21:00', startTime: '20:00', endTime: '21:00', session: 'EVENING', slotType: 'PEAK', sortOrder: 11 },
      { code: 'SLOT_21_22', label: '21:00 - 22:00', startTime: '21:00', endTime: '22:00', session: 'EVENING', slotType: 'NORMAL', sortOrder: 12 },
    ];

    const slots = {};
    for (const s of timeSlotsData) {
      slots[s.code] = await prisma.timeSlot.upsert({
        where: { code: s.code },
        update: {
          label: s.label,
          startTime: s.startTime,
          endTime: s.endTime,
          session: s.session,
          slotType: s.slotType,
          sortOrder: s.sortOrder,
        },
        create: s,
      });
    }

    console.log('✅ Đã tạo 12 khung giờ (Sáng / Chiều / Tối, gồm Giờ thường & Giờ vàng).');

    // -------------------------------------------------------------------------
    // 4. TẠO QUY TẮC GIÁ ĐỘNG (THỨ 2-6 / THỨ 7-CN x GIỜ THƯỜNG / GIỜ VÀNG)
    // -------------------------------------------------------------------------
    const defaultPricingRules = [
      { name: 'Giờ thường (Thứ 2 - Thứ 6)', dayType: 'WEEKDAY', slotType: 'NORMAL', multiplier: '1.00' },
      { name: 'Giờ vàng (Thứ 2 - Thứ 6, +25%)', dayType: 'WEEKDAY', slotType: 'PEAK', multiplier: '1.25' },
      { name: 'Giờ thường cuối tuần (Thứ 7 - CN, +15%)', dayType: 'WEEKEND', slotType: 'NORMAL', multiplier: '1.15' },
      { name: 'Giờ vàng cuối tuần (Thứ 7 - CN, +40%)', dayType: 'WEEKEND', slotType: 'PEAK', multiplier: '1.40' },
    ];

    for (const rule of defaultPricingRules) {
      const existing = await prisma.pricingRule.findFirst({
        where: { fieldId: null, dayType: rule.dayType, slotType: rule.slotType },
      });
      if (existing) {
        await prisma.pricingRule.update({
          where: { id: existing.id },
          data: { name: rule.name, multiplier: rule.multiplier, isActive: true },
        });
      } else {
        await prisma.pricingRule.create({
          data: { ...rule, fieldId: null },
        });
      }
    }

    console.log('✅ Đã tạo 4 quy tắc giá động theo ngày & khung giờ.');

    // -------------------------------------------------------------------------
    // 5. TẠO DỊCH VỤ PHỤ (NƯỚC UỐNG, ÁO TẬP, THUÊ BÓNG)
    // -------------------------------------------------------------------------
    const servicesData = [
      { code: 'SRV_WATER', name: 'Nước lọc Aquafina 500ml', category: 'DRINK', unit: 'chai', price: 10000, stock: 200 },
      { code: 'SRV_REVIVE', name: 'Nước bù khoáng Revive', category: 'DRINK', unit: 'chai', price: 15000, stock: 150 },
      { code: 'SRV_BIB', name: 'Thuê áo tập (áo bib phân đội)', category: 'EQUIPMENT', unit: 'bộ (7 áo)', price: 30000, stock: 30 },
      { code: 'SRV_BALL', name: 'Thuê bóng đá tiêu chuẩn số 5', category: 'EQUIPMENT', unit: 'quả', price: 40000, stock: 20 },
    ];

    const services = {};
    for (const srv of servicesData) {
      services[srv.code] = await prisma.service.upsert({
        where: { code: srv.code },
        update: { name: srv.name, price: srv.price, unit: srv.unit, category: srv.category },
        create: srv,
      });
    }

    console.log('✅ Đã tạo 4 dịch vụ phụ mẫu (nước uống, áo tập, thuê bóng).');

    // -------------------------------------------------------------------------
    // 6. TẠO DỮ LIỆU ĐẶT SÂN & BẢO TRÌ MẪU ĐỂ HIỂN THỊ ĐỦ 5 TRẠNG THÁI TRÊN MA TRẬN
    // -------------------------------------------------------------------------
    const today = getDateOnlyUTC(0);
    const yesterday = getDateOnlyUTC(-1);
    const todayYMD = formatDateYMD(today);
    const yesterdayYMD = formatDateYMD(yesterday);
    const todayDDMM = formatDateDDMM(today);
    const yesterdayDDMM = formatDateDDMM(yesterday);

    const calcSlotPrice = (field, slot, date) => {
      const dayType = getDayType(date);
      const multMap = {
        WEEKDAY_NORMAL: 1.0,
        WEEKDAY_PEAK: 1.25,
        WEEKEND_NORMAL: 1.15,
        WEEKEND_PEAK: 1.4,
      };
      const mult = multMap[`${dayType}_${slot.slotType}`] || 1.0;
      return Math.round(field.basePrice * mult);
    };

    // Helper tạo đơn mẫu idempotent theo bookingCode
    async function seedSampleBooking({
      bookingCode,
      user,
      field,
      date,
      dateYMD,
      slotList,
      serviceList = [],
      status,
      paymentMethod,
      paymentStatus,
      paidAmount,
      holdMinutes = null,
      checkedInBy = null,
      isSimulatedPayment = false,
      note = null,
    }) {
      const existing = await prisma.booking.findUnique({ where: { bookingCode } });
      if (existing) return existing;

      const dayType = getDayType(date);
      const fieldSubtotal = slotList.reduce((sum, s) => sum + calcSlotPrice(field, s, date), 0);
      const serviceSubtotal = serviceList.reduce((sum, item) => sum + item.service.price * item.quantity, 0);
      const totalAmount = fieldSubtotal + serviceSubtotal;
      const depositAmount = Math.round((totalAmount * field.depositPercent) / 100);
      const isActiveStatus = ['TEMP_LOCKED', 'PENDING_CASH', 'CONFIRMED', 'IN_USE', 'COMPLETED'].includes(status);

      return prisma.booking.create({
        data: {
          bookingCode,
          userId: user.id,
          fieldId: field.id,
          bookingDate: date,
          status,
          paymentMethod,
          paymentStatus,
          fieldSubtotal,
          serviceSubtotal,
          totalAmount,
          depositAmount,
          paidAmount,
          holdExpiresAt: holdMinutes ? new Date(Date.now() + holdMinutes * 60 * 1000) : null,
          checkedInAt: status === 'IN_USE' || status === 'COMPLETED' ? new Date() : null,
          checkedInById: checkedInBy ? checkedInBy.id : null,
          note,
          slots: {
            create: slotList.map((s) => ({
              fieldId: field.id,
              bookingDate: date,
              timeSlotId: s.id,
              unitPrice: calcSlotPrice(field, s, date),
              slotType: s.slotType,
              dayType,
              activeSlotKey: isActiveStatus ? `${field.id}_${dateYMD}_${s.id}` : null,
            })),
          },
          services: {
            create: serviceList.map((item) => ({
              serviceId: item.service.id,
              quantity: item.quantity,
              unitPrice: item.service.price,
              subtotal: item.service.price * item.quantity,
            })),
          },
          ...(paidAmount > 0
            ? {
                payments: {
                  create: {
                    amount: paidAmount,
                    method: paymentMethod,
                    isDeposit: paidAmount < totalAmount,
                    isSimulated: isSimulatedPayment,
                    transactionRef: `TXN-${bookingCode}`,
                    confirmedById: paymentMethod === 'CASH' && staff ? staff.id : null,
                    note: paymentMethod === 'QR_TRANSFER' ? 'Thanh toán QR mẫu' : 'Thu tiền mặt tại quầy',
                  },
                },
              }
            : {}),
        },
      });
    }

    // Đơn 1 (Hôm nay): Sân VNUA 1 - 18:00-19:00 -> CONFIRMED (Đã đặt - đã cọc QR + nước + áo tập)
    const f1 = fields['VNUA-01'];
    const s18 = slots['SLOT_18_19'];
    const s18Price = calcSlotPrice(f1, s18, today);
    const b1Total = s18Price + services['SRV_WATER'].price * 10 + services['SRV_BIB'].price * 1;
    await seedSampleBooking({
      bookingCode: `VNUA-${todayDDMM}-01`,
      user: customer1,
      field: f1,
      date: today,
      dateYMD: todayYMD,
      slotList: [s18],
      serviceList: [
        { service: services['SRV_WATER'], quantity: 10 },
        { service: services['SRV_BIB'], quantity: 1 },
      ],
      status: 'CONFIRMED',
      paymentMethod: 'QR_TRANSFER',
      paymentStatus: 'DEPOSIT_PAID',
      paidAmount: Math.round((b1Total * f1.depositPercent) / 100),
      isSimulatedPayment: true,
      note: 'Đội bóng lớp K67CNTTA đặt trước',
    });

    // Đơn 2 (Hôm nay): Sân VNUA 2 - 19:00-20:00 -> PENDING_CASH (Đã đặt - chờ thanh toán tiền mặt tại sân)
    await seedSampleBooking({
      bookingCode: `VNUA-${todayDDMM}-02`,
      user: customer2,
      field: fields['VNUA-02'],
      date: today,
      dateYMD: todayYMD,
      slotList: [slots['SLOT_19_20']],
      serviceList: [{ service: services['SRV_BALL'], quantity: 1 }],
      status: 'PENDING_CASH',
      paymentMethod: 'CASH',
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      note: 'Thanh toán tiền mặt tại quầy trước giờ bóng lăn 15 phút',
    });

    // Đơn 3 (Hôm nay): Sân Trung tâm - 17:00-18:00 -> IN_USE (Đang sử dụng - đã check-in)
    const fTT = fields['VNUA-TT'];
    const s17 = slots['SLOT_17_18'];
    const s17Total = calcSlotPrice(fTT, s17, today) + services['SRV_REVIVE'].price * 6;
    await seedSampleBooking({
      bookingCode: `VNUA-${todayDDMM}-03`,
      user: customer1,
      field: fTT,
      date: today,
      dateYMD: todayYMD,
      slotList: [s17],
      serviceList: [{ service: services['SRV_REVIVE'], quantity: 6 }],
      status: 'IN_USE',
      paymentMethod: 'CASH',
      paymentStatus: 'FULLY_PAID',
      paidAmount: s17Total,
      checkedInBy: staff,
      note: 'Nhân viên đã check-in nhận sân',
    });

    // Đơn 4 (Hôm nay): Sân VNUA 1 - 20:00-21:00 -> TEMP_LOCKED (Tạm khóa 10 phút chờ thanh toán QR)
    await seedSampleBooking({
      bookingCode: `VNUA-${todayDDMM}-04`,
      user: customer2,
      field: f1,
      date: today,
      dateYMD: todayYMD,
      slotList: [slots['SLOT_20_21']],
      status: 'TEMP_LOCKED',
      paymentMethod: 'QR_TRANSFER',
      paymentStatus: 'UNPAID',
      paidAmount: 0,
      holdMinutes: 10,
      note: 'Đang giữ slot chờ quét mã QR',
    });

    // Đơn 5 (Hôm qua): Sân Trung tâm - 18:00-19:00 -> COMPLETED (Dữ liệu lịch sử cho báo cáo Chủ sân)
    const yTotal = calcSlotPrice(fTT, s18, yesterday) + services['SRV_WATER'].price * 14;
    await seedSampleBooking({
      bookingCode: `VNUA-${yesterdayDDMM}-01`,
      user: customer1,
      field: fTT,
      date: yesterday,
      dateYMD: yesterdayYMD,
      slotList: [s18],
      serviceList: [{ service: services['SRV_WATER'], quantity: 14 }],
      status: 'COMPLETED',
      paymentMethod: 'QR_TRANSFER',
      paymentStatus: 'FULLY_PAID',
      paidAmount: yTotal,
      checkedInBy: staff,
      isSimulatedPayment: true,
      note: 'Đã hoàn thành trận giao hữu',
    });

    // Lịch bảo trì mẫu (Hôm nay): Khóa bảo trì khung 15:00-16:00 trên Sân VNUA 2
    const existingMaintenance = await prisma.fieldMaintenance.findFirst({
      where: {
        fieldId: fields['VNUA-02'].id,
        maintenanceDate: today,
        timeSlotId: slots['SLOT_15_16'].id,
      },
    });
    if (!existingMaintenance) {
      await prisma.fieldMaintenance.create({
        data: {
          fieldId: fields['VNUA-02'].id,
          maintenanceDate: today,
          timeSlotId: slots['SLOT_15_16'].id,
          reason: 'Bảo dưỡng mặt cỏ và kiểm tra lưới chắn bóng định kỳ',
          isActive: true,
          createdById: staff.id,
        },
      });
    }

    console.log('✅ Đã tạo các đơn đặt sân & bảo trì mẫu (đủ trạng thái Trống / Tạm khóa / Đã đặt / Đang sử dụng / Bảo trì).');
    console.log('🎉 Seed dữ liệu VNUA SPORTS hoàn tất!');
  } finally {
    await disconnect(prisma);
  }
}

main().catch((err) => {
  console.error('❌ Lỗi khi seed dữ liệu:', err);
  process.exit(1);
});
