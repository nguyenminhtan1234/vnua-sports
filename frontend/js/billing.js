import { api, safe } from './common.js';
import { dateKey, dateTime, live, services, money, timeRange, rateIndex, hourStep, isDuration, isExpired } from './data.js';

// BE tính lại phần phát sinh theo danh mục lúc lưu. Giữ số lượng đã chọn.
export function initServices(container, selected, onChange)
{
    const items = [];
    for (const [index, service] of services.entries())
    {
        if (service.isActive === false) continue;
        const saved = selected.find(item => service.id != null
            ? item.serviceId === service.id
            : item.serviceId == null && item.index === index);
        const { id, name, price } = service;
        items.push({ index, serviceId: id, name, price, count: Number(saved?.count) || 0 });
    }
    container.innerHTML = items.map(item => `
        <label>
            <span>${safe(item.name)}<small>${money(item.price)} / đơn vị</small></span>
            <input type="number" min="0" max="99" value="${item.count}">
        </label>`).join('');

    const inputs = container.querySelectorAll('input');
    container.oninput = function ()
    {
        const choices = [];
        for (const [index, input] of inputs.entries())
        {
            const count = Number(input.value);
            if (count > 0 && input.validity.valid)
            {
                choices.push({ ...items[index], count });
            }
        }
        onChange(choices);
    };
    container.oninput();
}

// Không suy ra mã từ vị trí của một dịch vụ tự thêm trong tab.
const defaultServiceIds = new Map([
    ['Nước uống', 1], ['Áo tập', 2], ['Thuê bóng', 3]
]);

export function serviceItems(items)
{
    const extras = [];
    for (const item of items)
    {
        let serviceId = item.serviceId;
        if (serviceId == null && !live.services) serviceId = defaultServiceIds.get(item.name);
        if (serviceId != null) extras.push({ serviceId, count: item.count });
    }
    return extras;
}

// Mỗi trang có một báo giá đang hiển thị. Bỏ qua phản hồi cũ khi đổi giờ hoặc dịch vụ.
let quoteVersion = 0;

export async function previewBill({ field, date, hour, minutes, extras = [] }, render)
{
    const version = ++quoteVersion;
    if (!field)
    {
        render({ total: 0 });
        return;
    }

    // Hiển thị ngay giá dự tính, kể cả khi mới chọn một ô 30 phút.
    const estimate = makeBill(field, date, hour, minutes, extras);
    const pending = isDuration(minutes);
    render(estimate, '', pending);
    if (!pending) return;

    const items = serviceItems(extras);
    if (items.length !== extras.length)
    {
        render(estimate, 'Có dịch vụ chưa được máy chủ xác nhận.');
        return;
    }

    let quote;
    try
    {
        quote = await api('/bookings/quote', {
            fieldId: field.id, date: dateKey(date), hour, minutes, extras: items
        });
    }
    catch (error)
    {
        if (version === quoteVersion)
            render(estimate, error.status ? error.message : 'Không thể kết nối để lấy báo giá.');
        return;
    }
    const bill = quote.bill;
    if (version !== quoteVersion) return;
    if (!Number.isFinite(bill?.total) || !Number.isFinite(bill.deposit) || !Array.isArray(bill.lines))
    {
        render(estimate, 'Báo giá không hợp lệ.');
        return;
    }
    render(bill);
}

export function extraTotal(items = [])
{
    let total = 0;
    for (const item of items) total += item.price * item.count;
    return total;
}

function serviceLine(item)
{
    return { label: item.name + ' × ' + item.count, cost: item.price * item.count };
}

// Tính từng nửa giờ để một lượt chơi có thể đi qua nhiều mức giá.
function makeBill(field, date, start, minutes, extras = [])
{
    const lines = [];
    let hour = start;
    const end = start + minutes / 60;
    while (hour < end)
    {
        const from = hour;
        const rate = field.rates[rateIndex(date, hour)];
        hour += hourStep;
        while (hour < end && field.rates[rateIndex(date, hour)] === rate)
        {
            hour += hourStep;
        }
        const cost = Math.round((hour - from) * rate);
        lines.push({ label: timeRange(from, (hour - from) * 60), cost });
    }
    lines.push(...extras.map(serviceLine));
    const total = lines.reduce((sum, line) => sum + line.cost, 0);

    // Chỉ tính cọc một lần trên tiền sân và các món đặt trước.
    return { lines, total, deposit: Math.round(total * 0.3) };
}

function billRow(label, amount)
{
    return `<div><span>${safe(label)}</span><b>${money(amount)}</b></div>`;
}

export function paymentLabel(order)
{
    if (order.payments?.some(p => p.kind === 'REFUND')) return 'Đã hoàn tiền';
    if (isExpired(order) || order.status === 'CANCELLED') return 'Đã đóng đơn';
    if (order.paymentStatus === 'PAID' || order.paid >= order.bill.total) return 'Đã thanh toán';
    return order.paid > 0 ? 'Đã đặt cọc' : 'Chưa đặt cọc';
}

export function orderInfo(order)
{
    const method = order.method === 'QR_TRANSFER' ? 'QR mô phỏng' : 'Tại sân';
    let html = `<p>${method} · ${paymentLabel(order)}</p>`;
    for (const [label, time] of [['Nhận sân', order.checkedInAt], ['Trả sân', order.checkedOutAt]])
    {
        if (time) html += `<p>${label} lúc ${dateTime(time)}</p>`;
    }
    if (order.cancelReason) html += `<p>Lý do hủy · ${safe(order.cancelReason)}</p>`;
    return html;
}

export function billDetails(bill, order = null)
{
    let html = '';
    for (const line of bill.lines)
    {
        html += billRow(line.label, line.cost);
    }
    for (const item of bill.added || [])
    {
        const line = serviceLine(item);
        html += billRow('Phát sinh · ' + line.label, line.cost);
    }
    html += `<div class="sum">${order ? 'Tổng cộng' : 'Tạm tính'} <b>${money(bill.total)}</b></div>`;
    html += billRow('Cọc ban đầu (30%)', bill.deposit);
    if (order && !isExpired(order) && order.status !== 'CANCELLED')
    {
        const paid = order.paid || 0;
        html += billRow('Đã thu', paid);
        html += billRow('Còn lại', order.remaining ?? Math.max(0, bill.total - paid));
    }
    return `<div class="bill">${html}</div>` + paymentHistory(order);
}

function paymentHistory(order)
{
    const payments = order?.payments?.filter(p => p.occurredAt) || [];
    if (!payments.length) return '';
    const labels = { DEPOSIT: 'Đặt cọc', BALANCE: 'Thanh toán còn lại', REFUND: 'Hoàn tiền' };
    const rows = payments.map(payment => {
        const date = dateTime(payment.occurredAt);
        const method = payment.method === 'QR_TRANSFER' ? 'QR mô phỏng' : 'Tại sân';
        const amount = payment.kind === 'REFUND' ? -payment.amount : payment.amount;
        return billRow(labels[payment.kind] + ' · ' + method + ' · ' + date, amount);
    });
    return `<h3>Lịch sử giao dịch</h3><div class="bill">${rows.join('')}</div>`;
}
