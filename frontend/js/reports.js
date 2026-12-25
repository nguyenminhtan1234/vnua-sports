import { role, optionalApi, safe } from './common.js';
import {
    bookings, fields, live, closeHour, openHour, hourStep, money, dateKey, orderTime, orderStatus
} from './data.js';

const period = document.querySelector('#period');
const reportDate = document.querySelector('#reportDate');

// Sổ thu theo ngày giao dịch. Nếu chưa có sổ, chỉ dùng số tiền của đơn trong kỳ.
function collectedInPeriod(order, key, inPeriod)
{
    if (!order.payments?.length) return inPeriod ? order.paid || 0 : 0;
    let total = 0;
    for (const payment of order.payments)
    {
        if (payment.date.startsWith(key)) total += payment.amount;
    }
    return total;
}

// Hai đơn trùng giờ chỉ chiếm một ô 30 phút trên cùng sân.
function countSlots(slots, order)
{
    const end = Math.min(closeHour, order.hour + order.minutes / 60);
    for (let hour = Math.max(openHour, order.hour); hour < end; hour += hourStep)
    {
        slots.add(order.date + '-' + hour);
    }
}

function summarizePeriod(key, catalog, orders)
{
    const [year, month, day] = key.split('-').map(Number);
    const days = day ? 1 : new Date(year, month, 0).getDate();
    const slotCount = days * (closeHour - openHour) / hourStep;
    const byField = new Map();
    for (const field of catalog) byField.set(field.id, { slots: new Set(), paid: 0 });

    const rows = [];
    const excluded = ['TEMP_LOCKED', 'EXPIRED', 'CANCELLED'];
    let totalRevenue = 0;
    for (const order of orders)
    {
        const inPeriod = order.date.startsWith(key) && !excluded.includes(order.status);
        const entry = byField.get(order.fieldId);
        if (entry) entry.paid += collectedInPeriod(order, key, inPeriod);
        if (!inPeriod) continue;
        if (entry) countSlots(entry.slots, order);
        rows.push(order);
        totalRevenue += order.bill.total;
    }

    let used = 0;
    let available = 0;
    let collectedRevenue = 0;
    const stats = [];
    for (const field of catalog)
    {
        const { slots, paid } = byField.get(field.id);
        // Khi thiếu lịch bảo trì, chỉ ước tính theo trạng thái hiện tại.
        const capacity = field.maintenance ? slots.size : slotCount;
        stats.push({ name: field.name, used: slots.size, available: capacity, paid });
        used += slots.size;
        available += capacity;
        collectedRevenue += paid;
    }
    rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return {
        stats, used, available, collectedRevenue, totalRevenue,
        totalBookings: rows.length, recentBookings: rows.slice(0, 5)
    };
}

function percent(used, available)
{
    if (!available) return '—';
    return (used / available).toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
}

function drawBreakdown(stats)
{
    const byAmount = document.querySelector('#measure').value === 'paid';
    const limit = Math.max(1, ...stats.map(item => item.paid));
    document.querySelector('#breakdown').innerHTML = stats.map(item => {
        const width = byAmount ? item.paid / limit : item.used / (item.available || 1);
        const value = byAmount ? money(item.paid) : percent(item.used, item.available);
        return `<div class="bar-label"><strong>${safe(item.name)}</strong><b>${value}</b></div>
            <div class="track"><i style="width:${Math.min(100, 100 * width)}%"></i></div>
            <small>${item.used / 2} / ${item.available / 2} giờ sân</small>`;
    }).join('') || '<p>Chưa có sân trong kỳ.</p>';
}

function showMetrics(report, ratio)
{
    const metrics = [
        ['Doanh thu đã thu', money(report.collectedRevenue)],
        ['Giá trị đơn', money(report.totalRevenue)],
        ['Lượt đặt', report.totalBookings],
        ['Tỷ lệ lấp đầy', ratio]
    ];
    document.querySelector('#metrics').innerHTML = metrics.map(([title, value]) =>
        `<div>${title}<strong>${safe(value)}</strong></div>`).join('');
}

function showRecent(report)
{
    document.querySelector('#recent').innerHTML = report.recentBookings.map(order =>
        `<div class="entry"><div><strong>${safe(order.fieldName)}</strong>
            <p>${safe(orderTime(order))}</p></div><span class="badge">${safe(orderStatus(order))}</span>
            <b>${money(order.bill.total)}</b></div>`).join('') || '<p>Chưa có đơn trong kỳ này.</p>';
}

function renderReport(overview, detail, source)
{
    const report = overview || detail;
    // Ưu tiên số phút do máy chủ tổng hợp nếu có.
    const hasMinutes = Number.isFinite(overview?.availableMinutes) && Number.isFinite(overview?.bookedMinutes);
    const available = hasMinutes ? overview.availableMinutes / 30 : detail.available;
    const used = hasMinutes ? overview.bookedMinutes / 30 : detail.used;
    const ratio = percent(used, available);
    const hasDetails = !overview || live.orders;
    const showUsage = hasMinutes || hasDetails;

    if (overview) source.textContent = 'Doanh thu từ máy chủ.';
    else if (live.orders) source.textContent = 'Tổng hợp từ danh sách đơn theo ngày chơi. Chưa có sổ thu theo ngày giao dịch.';
    else source.textContent = 'Báo cáo trong phiên này. Chỉ tính các phiếu tại quầy và khoản thu được ghi trong tab này.';
    if (!hasDetails) source.textContent += ' Chưa có dữ liệu chi tiết từng sân.';
    if (!hasMinutes && hasDetails)
        source.textContent += ' Công suất ước tính theo tình trạng bảo trì hiện tại.';
    if (live.orders && overview)
        source.textContent += ' Biểu đồ từng sân tính theo ngày chơi.';

    showMetrics(report, showUsage ? ratio : '—');
    showRecent(report);
    const ring = document.querySelector('#ring');
    ring.style.setProperty('--fill', (available ? Math.min(100, used * 100 / available) : 0) + '%');
    ring.querySelector('strong').textContent = showUsage ? ratio : '—';
    if (!showUsage) ring.style.setProperty('--fill', '0%');
    document.querySelector('#capacity').textContent = available
        ? (used / 2) + ' giờ đã đặt trên ' + (available / 2) + ' giờ có thể cho thuê'
        : 'Không có giờ sân khả dụng.';
    document.querySelector('#measure').onchange = () => drawBreakdown(detail.stats);
    document.querySelector('#measure').disabled = !hasDetails;
    if (hasDetails) drawBreakdown(detail.stats);
    else document.querySelector('#breakdown').textContent = 'Chưa có dữ liệu chi tiết.';
    if (!showUsage) document.querySelector('#capacity').textContent = 'Máy chủ chưa cung cấp số giờ sân.';
}

let reportVersion = 0;
export async function showReport()
{
    if (role !== 'owner') return;
    const version = ++reportVersion;
    const key = reportDate.value;
    const source = document.querySelector('#reportSource');
    const section = document.querySelector('#reports');
    section.classList.add('waiting');
    if (!key || !reportDate.validity.valid)
    {
        source.textContent = 'Chọn ngày hoặc tháng cần xem.';
        return;
    }
    const unit = period.value === 'month' ? 'month' : 'day';
    source.textContent = 'Đang tổng hợp…';
    try
    {
        const overview = await optionalApi('/reports/overview?period=' + unit + '&date=' + key);
        if (version !== reportVersion) return;
        const detail = summarizePeriod(key, fields, bookings);
        if (overview?.period && (overview.period !== unit || overview.date !== key))
        {
            throw new Error('Sai kỳ báo cáo');
        }
        renderReport(overview, detail, source);
        section.classList.remove('waiting');
    }
    catch
    {
        if (version === reportVersion) source.textContent = 'Không đọc được báo cáo. Vui lòng kiểm tra lại kết nối.';
    }
}

export function setupReports()
{
    const now = document.querySelector('#reportNow');
    const current = () => dateKey(new Date()).slice(0, period.value === 'month' ? 7 : 10);
    reportDate.value = current();
    reportDate.onchange = showReport;
    now.onclick = () => {
        reportDate.value = current();
        showReport();
    };
    period.onchange = () => {
        const month = period.value === 'month';
        const key = (reportDate.value || current()).slice(0, 7);
        now.textContent = month ? 'Tháng này' : 'Hôm nay';
        reportDate.type = period.value;
        if (month) reportDate.value = key;
        else if (current().startsWith(key)) reportDate.value = current();
        else reportDate.value = key + '-01';
        showReport();
    };
}
