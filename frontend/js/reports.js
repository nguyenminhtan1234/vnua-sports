import { api, getRole, isManager, safe } from './common.js';
import {
    bookings, fields, live, money, dateKey, vietnamNow, orderTime, orderStatus
} from './data.js';

const SLOTS_PER_DAY = 32; // 06:00 - 22:00, khớp backend/src/services/stats.service.js

const sectionEl = document.querySelector('#reports');
const fromInput = document.querySelector('#reportFrom');
const monthInput = document.querySelector('#reportMonth');
const toInput = document.querySelector('#reportTo');
const fieldSelect = document.querySelector('#reportField');
const measureSelect = document.querySelector('#measure');
const sourceEl = document.querySelector('#reportSource');
const metricsEl = document.querySelector('#metrics');
const ringEl = document.querySelector('#ring');
const capacityEl = document.querySelector('#capacity');
const breakdownEl = document.querySelector('#breakdown');
const recentEl = document.querySelector('#recent');

let reportVersion = 0;
let lastReport = null;

function setQuickRange(days) {
    monthInput.value = '';
    const end = vietnamNow();
    const start = new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
    if (fromInput) fromInput.value = dateKey(start);
    if (toInput) toInput.value = dateKey(end);
}

export function populateFieldOptions(byField = []) {
    if (!fieldSelect) return;
    const current = fieldSelect.value;
    const list = byField.length
        ? byField.map((f) => ({ id: f.fieldId, name: f.fieldName }))
        : fields.map((f) => ({ id: f.id, name: f.name }));

    fieldSelect.innerHTML = '<option value="">Tất cả sân</option>';
    for (const item of list) {
        const opt = document.createElement('option');
        opt.value = String(item.id);
        opt.textContent = item.name;
        fieldSelect.appendChild(opt);
    }
    if ([...fieldSelect.options].some((o) => o.value === current)) {
        fieldSelect.value = current;
    }
}

function formatPercent(used, available) {
    if (!available) return '—';
    return (used / available).toLocaleString('vi-VN', {
        style: 'percent',
        maximumFractionDigits: 1,
    });
}

function clearReportViews() {
    lastReport = null;
    if (metricsEl) metricsEl.innerHTML = '';
    if (breakdownEl) breakdownEl.innerHTML = '';
    if (recentEl) recentEl.innerHTML = '';
    if (capacityEl) capacityEl.textContent = '';
    if (ringEl) {
        ringEl.style.setProperty('--fill', '0%');
        const strong = ringEl.querySelector('strong');
        if (strong) strong.textContent = '—';
    }
}

function renderMetrics(summary) {
    if (!metricsEl) return;
    const cards = [
        ['Tổng lượt đặt', summary.totalBookings],
        ['Lượt tính vào công suất', summary.confirmedBookings],
        ['Đang tạm khóa', summary.tempLockedBookings],
        ['Đã hủy / Hết hạn', summary.cancelledBookings],
    ];
    const projected = summary.projectedRevenue ?? summary.totalRevenue;
    if (projected !== undefined) cards.unshift(['Doanh thu dự kiến', money(projected)]);
    if (summary.collectedRevenue !== undefined) {
        cards.unshift(['Doanh thu thực thu', money(summary.collectedRevenue)]);
    }

    metricsEl.innerHTML = cards
        .map(([label, value]) => `<div>${safe(label)}<strong>${safe(String(value))}</strong></div>`)
        .join('');
}

function renderRing(summary) {
    if (!ringEl || !capacityEl) return;
    const used = Number(summary.totalSlotsBooked || 0);
    const available = Number(summary.totalCapacitySlots || 0);
    const rate = available ? Math.min(100, Math.max(0, (used * 100) / available)) : 0;

    ringEl.style.setProperty('--fill', `${rate}%`);
    const strong = ringEl.querySelector('strong');
    if (strong) strong.textContent = formatPercent(used, available);
    capacityEl.textContent = available
        ? `${used / 2} / ${available / 2} giờ sân đã đặt (${used} / ${available} slot 30 phút)`
        : 'Không có giờ sân khả dụng.';
    if (summary.beforeOpeningSlots) {
        capacityEl.textContent += ' Chỉ tính giờ hoạt động từ khi từng sân được tạo.';
    }
    if (summary.maintenanceSlots) {
        capacityEl.textContent += ' Đã trừ ' + summary.maintenanceSlots / 2 + ' giờ bảo trì.';
    }
}

function renderBreakdown(report) {
    if (!breakdownEl || !report) return;
    const { byField, range } = report;
    if (!byField.length) {
        breakdownEl.innerHTML = '<p>Chưa có dữ liệu sân trong khoảng thời gian đã chọn.</p>';
        return;
    }

    const measure = measureSelect?.value || 'revenue';
    const byAmount = measure !== 'usage';
    const revenue = (field) => measure === 'collectedRevenue'
        ? field.collectedRevenue
        : field.projectedRevenue ?? field.revenue;
    // Một kỳ chỉ có hoàn tiền có thể có thực thu âm.
    const maxRevenue = Math.max(1, ...byField.map((field) => Math.abs(revenue(field) ?? 0)));
    const fullCapacity = Number(range.days || 1) * SLOTS_PER_DAY;

    breakdownEl.innerHTML = byField.map((f) => {
        const perFieldCapacity = f.capacitySlots ?? fullCapacity;
        const used = Number(f.slotsBooked || 0);
        const pending = f.pendingBookings ? ` · ${f.pendingBookings} chờ xác nhận` : '';
        const rev = revenue(f);
        const usage = perFieldCapacity ? used / perFieldCapacity : 0;
        const ratio = byAmount ? Math.abs(rev ?? 0) / maxRevenue : usage;
        const value = byAmount ? (rev == null ? '—' : money(rev)) : formatPercent(used, perFieldCapacity);
        return `
            <div class="bar-label">
                <strong>${safe(f.fieldName)}</strong>
                <b>${safe(value)}</b>
            </div>
            <div class="track${byAmount && rev < 0 ? ' negative' : ''}"><i style="width:${Math.min(100, Math.max(0, ratio * 100))}%"></i></div>
            <small>${used / 2} / ${perFieldCapacity / 2} giờ sân · ${f.confirmedBookings}/${f.totalBookings} lượt tính công suất${pending}</small>`;
    }).join('');
}

function renderRecent(range, fieldId) {
    if (!recentEl) return;
    if (!live.orders) {
        recentEl.innerHTML = '<p>Chưa tải được lịch đặt gần nhất. Hãy làm mới trang để thử lại.</p>';
        return;
    }
    const rows = bookings
        .filter((order) => {
            const inDate = order.date >= range.from && order.date <= range.to;
            const inField = !fieldId || Number(order.fieldId) === Number(fieldId);
            return inDate && inField;
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 5);

    recentEl.innerHTML = rows.map((order) => `
        <div class="entry">
            <div>
                <strong>${safe(order.fieldName)}</strong>
                <p>${safe(orderTime(order))}</p>
            </div>
            <span class="badge">${safe(orderStatus(order))}</span>
            <b>${money(order.bill?.total || 0)}</b>
        </div>`).join('') || '<p>Chưa có đơn trong khoảng thời gian này.</p>';
}

export async function showReport() {
    if (!isManager || !fromInput || !toInput) return;
    const version = ++reportVersion;
    const from = fromInput.value;
    const to = toInput.value;
    const fieldId = fieldSelect ? fieldSelect.value : '';

    if (sectionEl) sectionEl.classList.add('waiting');

    if (!from || !to) {
        if (sourceEl) sourceEl.textContent = 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.';
        clearReportViews();
        return;
    }
    if (from > to) {
        if (sourceEl) sourceEl.textContent = 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.';
        clearReportViews();
        return;
    }

    if (sourceEl) sourceEl.textContent = 'Đang tải dữ liệu thống kê...';

    const params = new URLSearchParams({ from, to });
    if (fieldId) params.set('fieldId', fieldId);

    try {
        const data = await api(`/owner/stats?${params.toString()}`);
        if (version !== reportVersion) return;

        if (getRole(data) !== 'manager') {
            clearReportViews();
            if (sourceEl) sourceEl.textContent = 'Bạn không có quyền xem thống kê.';
            return;
        }
        const { summary, byField, range } = data;

        if (!fieldId) populateFieldOptions(byField);

        lastReport = { byField, range };
        if (sourceEl) {
            const period = `Từ ${range.from} đến ${range.to} (giờ Việt Nam).`;
            const collected = summary.collectedRevenue === undefined
                ? 'Chưa có dữ liệu thực thu.'
                : `Thực thu theo ngày giao dịch gồm ${money(summary.deposits)} tiền cọc và ${money(summary.balances)} thu thêm, trừ ${money(summary.refunds)} đã hoàn.`;
            let projected = 'Dự kiến theo ngày chơi, gồm cả đơn chờ thanh toán.';
            if (summary.pendingBookings) {
                projected += ` Đã tính ${summary.pendingBookings} đơn chờ xác nhận vào dự kiến, chưa tính vào công suất.`;
            }
            const outstanding = summary.outstandingAmount === undefined ? '' : ` Còn phải thu ${money(summary.outstandingAmount)}.`;
            sourceEl.textContent = `${period} ${collected}\n${projected}${outstanding}`;
        }

        renderMetrics(summary);
        renderRing(summary);
        renderBreakdown(lastReport);
        renderRecent(range, fieldId);
        if (sectionEl) sectionEl.classList.remove('waiting');
    } catch (error) {
        if (version !== reportVersion) return;
        clearReportViews();
        if (sourceEl) {
            if (error.status === 401 || error.status === 403) {
                sourceEl.textContent = 'Bạn không có quyền xem thống kê (401/403).';
            } else {
                sourceEl.textContent = error.status
                    ? error.message
                    : 'Không thể kết nối máy chủ để tải thống kê.';
            }
        }
    }
}

export function setupReports() {
    if (!isManager || !fromInput || !toInput) return;
    setQuickRange(7);
    populateFieldOptions();

    monthInput.onchange = () => {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput.value) || !monthInput.validity.valid) return;
        const [year, month] = monthInput.value.split('-').map(Number);
        fromInput.value = monthInput.value + '-01';
        toInput.value = dateKey(new Date(year, month, 0));
        void showReport();
    };
    fromInput.onchange = toInput.onchange = () => {
        monthInput.value = '';
        void showReport();
    };
    if (fieldSelect) fieldSelect.onchange = () => void showReport();
    if (measureSelect) {
        measureSelect.onchange = () => {
            if (lastReport) renderBreakdown(lastReport);
        };
    }

    for (const btn of document.querySelectorAll('[data-range]')) {
        btn.onclick = () => {
            setQuickRange(Number(btn.dataset.range || 7));
            void showReport();
        };
    }
}
