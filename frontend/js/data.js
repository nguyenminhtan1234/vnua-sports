import {
    byId, page, root, readSession, saveSession, api, optionalApi, currentUser, sessionReady, showError
} from './common.js';

export const fields = [];
export const bookings = [];
// Chỉ dùng giá tham khảo khi chưa nhận được bảng giá của sân.
// Ba giá đầu cho ngày thường, ba giá sau cho cuối tuần.
const referenceRates = {
    5: [150000, 180000, 220000, 180000, 220000, 260000],
    7: [200000, 250000, 300000, 250000, 300000, 400000],
    11: [350000, 400000, 500000, 400000, 500000, 600000]
};

export function rateIndex(date, hour)
{
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const offset = weekend ? 3 : 0;
    if (hour < 16) return offset;
    return hour < 18 ? offset + 1 : offset + 2;
}

export const openHour = 6;
export const closeHour = 22;
export const hourStep = 0.5;
export const durations = [60, 90, 120];
export const states = ['Trống', 'Đã đặt', 'Bảo trì', 'Đang sử dụng', 'Đã qua', 'Tạm giữ', 'Chưa rõ'];
export const periods = ['06:00 – 16:00', '16:00 – 18:00', '18:00 – 22:00'];
export const dayTypes = ['Thứ 2 – Thứ 6', 'Thứ 7 – CN'];
export let services = readSession('vnuaReferenceServices', [
    { name: 'Nước uống', price: 10000 },
    { name: 'Áo tập', price: 5000 },
    { name: 'Thuê bóng', price: 20000 }
]);

const statusLabels = {
    TEMP_LOCKED: 'Tạm giữ chỗ', PENDING_CONFIRMATION: 'Chờ xác nhận',
    CONFIRMED: 'Đã xác nhận', IN_USE: 'Đang sử dụng',
    PENDING_PAYMENT: 'Chờ thanh toán', COMPLETED: 'Hoàn thành',
    CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn giữ chỗ'
};

export function orderStatus(order)
{
    if (isOverdue(order)) return 'Đang sử dụng · Quá giờ';
    return isExpired(order) ? statusLabels.EXPIRED : statusLabels[order.status] || order.status;
}

export function orderTime(order)
{
    return formatDate(order.date) + ' · ' + timeRange(order.hour, order.minutes);
}

export function startTime(date, hour)
{
    return new Date(Date.parse(date + 'T00:00:00+07:00') + hour * 3600000);
}

export function endTime(order)
{
    return startTime(order.date, order.hour + order.minutes / 60);
}

export function dateTime(value)
{
    return new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

// Các bộ chọn ngày cần ngày, giờ trên đồng hồ Việt Nam dù trình duyệt ở múi giờ khác.
export function vietnamNow()
{
    const vn = new Date(Date.now() + 7 * 3600000);
    return new Date(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate(), vn.getUTCHours(), vn.getUTCMinutes());
}

export function showConflict()
{
    alert('Khung giờ này đã có người đặt hoặc không còn trống. Vui lòng chọn giờ khác.');
}

// Trang chủ gợi ý ba thời lượng. Trên lịch có thể chọn thêm từng 30 phút.
export function isDuration(minutes)
{
    return minutes >= durations[0] && minutes <= (closeHour - openHour) * 60 && minutes % 30 === 0;
}

// Khi tải lại lịch vẫn cho giữ lựa chọn tạm chỉ có một ô.
export function isFree(field, start, end)
{
    for (let hour = start; hour < end; hour += hourStep)
    {
        if (getState(field, hour) !== slotState.free) return false;
    }
    return true;
}

export function canBook(field, hour, minutes)
{
    const end = hour + minutes / 60;
    return isDuration(minutes) && hour % hourStep === 0 && hour >= openHour &&
        end <= closeHour && isFree(field, hour, end);
}

export function pad(number)
{
    return String(number).padStart(2, '0');
}

// Ngày theo giờ địa phương để không bị lệch ngày khi chuyển trang.
export function dateKey(date)
{
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

export function formatDate(dateString)
{
    return String(dateString).split('-').reverse().join('/');
}

export function dayLabel(date)
{
    return date.getDate() + ' tháng ' + (date.getMonth() + 1);
}

export function showTime(hour)
{
    return pad(Math.floor(hour)) + ':' + pad((hour % 1) * 60);
}

export function timeRange(hour, minutes)
{
    return showTime(hour) + ' – ' + showTime(hour + minutes / 60);
}

const vnd = new Intl.NumberFormat('vi-VN');

export function money(price)
{
    return vnd.format(price) + 'đ';
}

// Truyền lựa chọn trên URL, không đưa dữ liệu cá nhân vào đây.
export function slotQuery(id, date, hour, minutes)
{
    return `?field=${id}&date=${dateKey(date)}&hour=${hour}&duration=${minutes}`;
}

export const params = new URLSearchParams(location.search);
export const today = vietnamNow();
today.setHours(0, 0, 0, 0);

export function readDate(value)
{
    const date = new Date(value + 'T00:00:00');
    return date >= today ? date : new Date(today);
}

export const playDate = readDate(params.get('date'));
export const requestedDuration = Number(params.get('duration'));
export let duration = isDuration(requestedDuration) ? requestedDuration : durations[0];

// Giữ cả khoảng chơi dài hơn 2 giờ khi đi từ lịch sang chi tiết sân.
export function initDuration(onChange)
{
    const select = byId('duration');
    const limit = Math.max(duration, durations[durations.length - 1]);
    for (let minutes = durations[0]; minutes <= limit; minutes += 30)
    {
        select.add(new Option(minutes + ' phút', minutes));
    }
    select.value = duration;
    select.onchange = function ()
    {
        duration = Number(select.value);
        onChange();
    };
    return select;
}

export function isOverdue(order)
{
    return order.status === 'IN_USE' && endTime(order) <= Date.now();
}

export function isExpired(order)
{
    if (order.status === 'PENDING_CONFIRMATION' && !order.paid)
        return endTime(order) <= Date.now();
    return order.status === 'EXPIRED' || (order.status === 'TEMP_LOCKED' &&
        Boolean(order.holdExpiresAt) && Date.parse(order.holdExpiresAt) <= Date.now());
}

export function saveBookings(rows = bookings)
{
    saveSession('vnuaReceipts', { userId: currentUser.id, bookings: rows });
}

export const live = { fields: false, services: false, orders: false };
let calendar = { slots: new Map() };
export const slotState = { free: 0, booked: 1, maintenance: 2, inUse: 3, past: 4, held: 5, unknown: 6 };

// Lịch chung của khách và quản lý. Ô thiếu dữ liệu không được coi là trống.
export async function getSchedule(date)
{
    const key = dateKey(date);
    const result = await api('/fields/schedule?date=' + key);
    if (result.date !== key || result.hourStep !== hourStep || !Array.isArray(result.fields))
        throw new Error('Sai định dạng lịch');

    const slots = new Map();
    const overdue = new Set();
    for (const field of result.fields)
    {
        if (field.overdue) overdue.add(field.id);
        const row = new Map();
        for (const slot of field.slots)
        {
            let state = slot.state;
            if (!Number.isInteger(state) || !states[state]) state = slotState.unknown;
            if (field.maintenance && state === slotState.free) state = slotState.maintenance;
            row.set(slot.hour, state);
        }
        slots.set(field.id, row);
    }
    return { midnight: startTime(key, 0).getTime(), slots, overdue };
}

export function setSchedule(value)
{
    calendar = value;
}

export function getState(field, hour)
{
    const state = calendar.slots.get(field.id)?.get(hour) ?? slotState.unknown;
    if (state !== slotState.free) return state;
    const minute = Math.floor(Date.now() / 60000) * 60000;
    return calendar.midnight + hour * 3600000 < minute ? slotState.past : state;
}

export function readOrder(row)
{
    return {
        ...row, name: row.contactName ?? row.name, phone: row.contactPhone ?? row.phone,
        date: row.date ?? row.bookingDate, hour: row.hour ?? row.startHour,
        method: row.paymentMethod ?? row.method
    };
}

// Giữ cùng mã cho lần thử lại sau lỗi mạng để tránh thu tiền hai lần.
const requests = new Map();

function requestId()
{
    if (crypto.randomUUID) return crypto.randomUUID();
    // getRandomValues vẫn dùng được khi demo qua HTTP trong mạng nội bộ.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

export async function orderApi(code, action, body, method)
{
    const path = '/bookings/' + encodeURIComponent(code) + (action ? '/' + action : '');
    if (['simulate-qr', 'deposit', 'collect-payment', 'cancel'].includes(action))
    {
        if (!requests.has(path)) requests.set(path, requestId());
        body = { ...body, requestId: requests.get(path) };
    }
    const row = await api(path, body, method);
    if (row.code !== code || !row.bill) throw new Error('Phiếu trả về không hợp lệ.');
    requests.delete(path);
    return readOrder(row);
}

export async function loadOrders(canApply = () => true)
{
    const data = await optionalApi(page === 'admin' ? '/bookings' : '/bookings/my');
    if (data === null || !canApply()) return false;
    if (!Array.isArray(data)) throw new Error('Sai định dạng danh sách đơn');
    live.orders = true;
    bookings.splice(0, bookings.length, ...data.map(readOrder));
    return true;
}

async function getFields()
{
    let rows;
    try { rows = await optionalApi('/fields'); }
    catch (error)
    {
        // Trang chủ có thể xem danh mục khi mất kết nối. Đặt sân vẫn phải đọc lịch chung.
        if (page !== 'home' || (error.status && error.status < 500)) throw error;
        rows = null;
    }
    live.fields = rows !== null;
    if (live.fields) return rows;

    const response = await fetch(root + 'data/fields.json', { cache: 'no-store' });
    if (!response.ok) throw new Error('Không tải được danh sách sân');
    return response.json();
}

async function loadServices()
{
    const catalog = await optionalApi(page === 'admin' ? '/services?includeInactive=true' : '/services');
    live.services = catalog !== null;
    if (live.services) services = catalog;
}

export async function loadFields()
{
    const rows = await getFields();
    fields.length = 0;
    const rates = readSession('vnuaReferenceRates', {});
    const holds = readSession('vnuaMaintenance', {});
    for (const row of rows)
    {
        const maintenance = row.maintenance ?? (row.status !== 'AVAILABLE');
        const players = row.players ?? Number(row.type.split('v')[0]);
        fields.push({
            ...row, players,
            originalMaintenance: maintenance,
            maintenance: maintenance || (!live.fields && Boolean(holds[row.id])),
            rates: (!live.fields && rates[row.id]) || row.rates || [...referenceRates[players]]
        });
    }
}

// Giữ thứ tự sân và lựa chọn hiện tại khi nhận dữ liệu mới.
export function updateFields(rows)
{
    const latest = new Map(rows.map(row => [row.id, row]));
    for (const field of fields) Object.assign(field, latest.get(field.id));
}

export async function initPage(init, onExpiry)
{
    if (!await sessionReady) return;
    try
    {
        const saved = currentUser && readSession('vnuaReceipts');
        if (saved && saved.userId === currentUser.id && Array.isArray(saved.bookings))
            bookings.push(...saved.bookings);
        if (page === 'payment' && params.has('code')) return init();
        const tasks = [];
        if (page !== 'my-bookings') tasks.push(loadFields());
        if (['admin', 'booking', 'payment'].includes(page)) tasks.push(loadServices());
        if (['admin', 'my-bookings'].includes(page)) tasks.push(loadOrders());
        if (['field-detail', 'booking', 'payment'].includes(page))
        {
            tasks.push(getSchedule(playDate).then(setSchedule));
        }
        await Promise.all(tasks);
    }
    catch
    {
        showError();
        return;
    }
    if (!fields.length && !['my-bookings', 'admin', 'payment'].includes(page))
    {
        document.querySelector('main').innerHTML = '<p class="content" role="status">Chưa có sân nào.</p>';
        return;
    }
    init();

    // Cập nhật các trang đang mở mà không tải lại biểu mẫu đang nhập.
    if (!onExpiry) return;
    for (const order of bookings)
    {
        if (order.status !== 'TEMP_LOCKED' || !order.holdExpiresAt || isExpired(order)) continue;
        setTimeout(() => {
            const current = bookings.find(item => item.code === order.code);
            if (current && isExpired(current)) onExpiry(current);
        }, Date.parse(order.holdExpiresAt) - Date.now() + 50);
    }
}
