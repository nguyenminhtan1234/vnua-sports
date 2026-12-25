import { api, safe } from './common.js';
import {
    bookings, fields, live, money, dateKey, orderTime, orderStatus
} from './data.js';

const SLOTS_PER_DAY = 32; // 06:00 - 22:00, khớp backend/src/services/stats.service.js

const sectionEl = document.querySelector('#reports');
const fromInput = document.querySelector('#reportFrom');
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
    const end = new Date();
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

function renderMetrics(summary, isOwner) {
    if (!metricsEl) return;
    const cards = [
        ['Tổng lượt đặt', summary.totalBookings],
        ['Đã xác nhận / Hoàn tất', summary.confirmedBookings],
        ['Đang tạm khóa', summary.tempLockedBookings],
        ['Đã hủy / Hết hạn', summary.cancelledBookings],
    ];
    if (isOwner && summary.totalRevenue !== undefined) {
        cards.unshift(['Doanh thu ước tính', money(summary.totalRevenue)]);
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
}

function renderBreakdown(report) {
    if (!breakdownEl || !report) return;
    const { byField, range, isOwner } = report;
    if (!byField.length) {
        breakdownEl.innerHTML = '<p>Chưa có dữ liệu sân trong khoảng thời gian đã chọn.</p>';
        return;
    }

    if (measureSelect) {
        const paidOpt = measureSelect.querySelector('option[value="paid"]');
        if (paidOpt) paidOpt.disabled = !isOwner;
        if (!isOwner && measureSelect.value === 'paid') measureSelect.value = 'usage';
    }

    const byAmount = isOwner && (!measureSelect || measureSelect.value === 'paid');
    const maxRevenue = Math.max(1, ...byField.map((f) => Number(f.revenue || 0)));
    const perFieldCapacity = Math.max(0, Number(range.days || 1) * SLOTS_PER_DAY);

    breakdownEl.innerHTML = byField.map((f) => {
        const used = Number(f.slotsBooked || 0);
        const rev = Number(f.revenue || 0);
        const ratio = byAmount ? rev / maxRevenue : (perFieldCapacity ? used / perFieldCapacity : 0);
        const value = byAmount ? money(rev) : formatPercent(used, perFieldCapacity);
        return `
            <div class="bar-label">
                <strong>${safe(f.fieldName)}</strong>
                <b>${safe(value)}</b>
            </div>
            <div class="track"><i style="width:${Math.min(100, Math.max(0, ratio * 100))}%"></i></div>
            <small>${used / 2} / ${perFieldCapacity / 2} giờ sân · ${f.confirmedBookings}/${f.totalBookings} lượt hợp lệ</small>`;
    }).join('');
}

function renderRecent(range, fieldId) {
    if (!recentEl) return;
    if (!live.orders) {
        recentEl.innerHTML = '<p>Chưa có API danh sách đơn để hiển thị lịch đặt gần nhất.</p>';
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
    if (!fromInput || !toInput) return;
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

        const { summary, byField, role: apiRole, range } = data;
        const isOwner = apiRole === 'OWNER';

        if (!fieldId) populateFieldOptions(byField);

        lastReport = { byField, range, isOwner };
        if (sourceEl) {
            sourceEl.textContent = summary.totalBookings === 0
                ? `Không có lượt đặt nào từ ${range.from} đến ${range.to}.`
                : `Dữ liệu thực tế từ ${range.from} đến ${range.to} (${apiRole}). Doanh thu ước tính theo bảng giá máy chủ.`;
        }

        renderMetrics(summary, isOwner);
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
    if (!fromInput || !toInput) return;
    setQuickRange(7);
    populateFieldOptions();

    fromInput.onchange = () => void showReport();
    toInput.onchange = () => void showReport();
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
