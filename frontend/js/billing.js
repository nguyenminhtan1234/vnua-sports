import { api, safe } from './common.js';
import { dateKey, live, services, money, showTime, hourStep, validDuration } from './data.js';

export function rateIndex(date, hour)
{
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const offset = weekend ? 3 : 0;
    if (hour < 16)
    {
        return offset;
    }
    return hour < 18 ? offset + 1 : offset + 2;
}

// Giữ đơn giá trên phiếu khi đổi số lượng. Dịch vụ trong tab chỉ có vị trí, chưa có mã.
function serviceChoice(service, index, selected)
{
    const saved = selected.find(item => {
        if (service.id != null) return item.serviceId === service.id;
        return item.serviceId == null && item.index === index;
    });
    const item = saved ?? service;
    return { index, serviceId: service.id, name: item.name, price: item.price, count: Number(item.count) || 0 };
}

export function setupServices(container, selected, onChange)
{
    const items = services.map((service, index) => serviceChoice(service, index, selected));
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

// Mã của DEFAULT_SERVICES trong BE khi chưa có API danh mục.
// Không suy ra mã từ vị trí của một dịch vụ tự thêm trong tab.
const defaultServiceIds = new Map([
    ['Nước uống', 1], ['Áo tập', 2], ['Thuê bóng', 3]
]);

export function servicePayload(items)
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
    render(makeBill(field, date, hour, minutes, extras));
    if (!validDuration(minutes)) return;

    const items = servicePayload(extras);
    if (items.length !== extras.length) return; // Dịch vụ riêng trong tab chưa có mã máy chủ.

    let quote;
    try
    {
        quote = await api('/bookings/quote', {
            fieldId: field.id, date: dateKey(date), hour, minutes, extras: items
        });
    }
    catch
    {
        // Giữ dự tính nếu API báo giá không khả dụng. Đặt sân vẫn cần máy chủ xác nhận.
        return;
    }
    const bill = quote.bill;
    if (version !== quoteVersion || !Number.isFinite(bill?.total) ||
        !Number.isFinite(bill.deposit) || !Array.isArray(bill.lines)) return;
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
export function makeBill(field, date, start, minutes, extras = [])
{
    const lines = [];
    let total = 0;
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
        lines.push({ label: showTime(from) + ' – ' + showTime(hour), cost });
        total += cost;
    }

    for (const item of extras)
    {
        const line = serviceLine(item);
        lines.push(line);
        total += line.cost;
    }

    // Chỉ tính cọc một lần trên tiền sân và các món đặt trước.
    return { lines, total, deposit: Math.round(total * 0.3) };
}

function billRow(label, amount)
{
    return `<div><span>${safe(label)}</span><b>${money(amount)}</b></div>`;
}

// Chi phí dự kiến hiển thị trên phiếu.
export function billDetails(bill, paid = null)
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
    html += `<div class="sum">${paid === null ? 'Tạm tính' : 'Tổng cộng'} <b>${money(bill.total)}</b></div>`;
    html += billRow('Cọc ban đầu (30%)', bill.deposit);
    if (paid !== null)
    {
        html += billRow('Đã thu', paid);
        html += billRow('Còn lại', Math.max(0, bill.total - paid));
    }
    return `<div class="bill">${html}</div>`;
}
