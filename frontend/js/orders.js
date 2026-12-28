import { byId, page, safe, isManager, addButton } from './common.js';
import {
    orderTime, orderStatus, startTime, isExpired, isOverdue, bookings, fields, services, dateKey, vietnamNow, money,
    endTime, showTime, dateTime, orderApi, loadOrders, initPage
} from './data.js';
import { extraTotal, billDetails, initServices, serviceItems, paymentLabel, orderInfo } from './billing.js';

const filter = byId('filter');
const list = byId('list');
const details = byId('details');

function orderGroup(order)
{
    if (order.status === 'CANCELLED') return 'cancelled';
    if (order.status === 'COMPLETED') return 'history';
    if (order.status === 'IN_USE') return 'playing';
    if (order.status === 'PENDING_PAYMENT') return 'checkout';
    const end = endTime(order);
    return isExpired(order) || end <= new Date() ? 'history' : 'next';
}

const search = byId('orderSearch');
let onOrderChange;
let orderVersion = 0;

function orderRow({ order, group })
{
    const row = document.createElement('article');
    row.className = 'order';
    const refunded = order.payments?.find(p => p.kind === 'REFUND');
    row.innerHTML = `
        <div>
            <small>${safe(order.code)}</small>
            <h3>${safe(order.fieldName)}</h3>
            <p>${safe(orderTime(order))}</p>
        </div>
        <div>
            <span class="badge ${group}">${safe(orderStatus(order))}</span>
            <p>${paymentLabel(order)}</p>
        </div>
        <div><strong>${money(order.bill.total)}</strong>
            <p>${refunded ? 'Đã hoàn' : 'Đã thu'} ${money(refunded?.amount ?? order.paid ?? 0)}</p></div>
        <button class="outline">Chi tiết</button>`;
    const button = row.querySelector('button');
    button.onclick = async () => {
        const version = ++orderVersion;
        button.disabled = true;
        try
        {
            const latest = await orderApi(order.code);
            if (version !== orderVersion || !bookings.includes(order)) return;
            Object.assign(order, latest);
            showOrder(order);
            showOrders();
            onOrderChange?.();
        }
        catch (error)
        {
            byId('orderScope').textContent = error.status ? error.message :
                'Chưa tải được phiếu mới nhất. Vui lòng thử lại.';
        }
        finally { button.disabled = false; }
    };
    return row;
}

function showOrders()
{
    const query = search.value.trim().toLowerCase();
    const group = filter.value;
    const rows = [];
    for (const order of bookings)
    {
        const category = orderGroup(order);
        if (group !== 'all' && category !== group) continue;
        const text = [order.code, order.fieldName, order.contactName, order.contactPhone].join(' ');
        if (!text.toLowerCase().includes(query)) continue;
        rows.push({ order, group: category, time: startTime(order.date, order.hour) });
    }

    // Nếu trùng giờ, ưu tiên đơn tạo sau. Lịch sắp tới xếp từ gần đến xa.
    rows.reverse();
    const direction = group === 'next' ? 1 : -1;
    rows.sort((a, b) => direction * (a.time - b.time));
    list.replaceChildren(...rows.map(orderRow));
    if (!rows.length) list.textContent = 'Chưa có lịch đặt phù hợp.';
}

function showOrder(order)
{
    const expiry = order.status === 'TEMP_LOCKED' && !isExpired(order) && order.holdExpiresAt
        ? '<p>Hạn giữ chỗ ' + dateTime(order.holdExpiresAt) + '</p>' : '';
    const info = byId('info');
    info.innerHTML = `
        <small>${safe(order.code)} · ${safe(orderStatus(order))}</small>
        <h3>${safe(order.fieldName)}</h3>
        <p>${safe(orderTime(order))} · ${Number(order.minutes)} phút</p>
        <p>${safe(order.contactName || '')} · ${safe(order.contactPhone || '')}</p>
        ${expiry}
        <h3>Hóa đơn</h3>
        ${orderInfo(order)}
        ${billDetails(order.bill, order)}
        <div id="commands" class="tools"></div>
        <p id="orderMessage" role="status"></p>`;
    const commands = info.querySelector('#commands');
    showActions(order, commands);
    details.dataset.code = order.code;
    if (!details.open) details.showModal();
}

// Kiểm tra trước khi hiện nút nhận sân. Máy chủ vẫn kiểm tra lại khi bấm.
function checkInLabel(order, now)
{
    if (order.date !== dateKey(vietnamNow()) || endTime(order) <= now) return '';
    if (fields.find(field => field.id === order.fieldId)?.maintenance)
    {
        byId('orderMessage').textContent = 'Cần mở lại sân đang bảo trì trước khi nhận khách.';
        return '';
    }
    const occupied = bookings.some(other => {
        if (other.fieldId !== order.fieldId || other.code === order.code) return false;
        if (other.status === 'IN_USE') return true;
        if (other.status === 'CANCELLED' || isExpired(other)) return false;
        return other.date === order.date && other.hour < order.hour && endTime(other) > now;
    });
    if (occupied)
    {
        byId('orderMessage').textContent = 'Sân đang được sử dụng hoặc có khung giờ khác trước giờ đặt.';
        return '';
    }
    if (now >= startTime(order.date, order.hour)) return 'Nhận sân';
    return 'Nhận sân sớm (giờ đặt ' + showTime(order.hour) + ')';
}

function showActions(order, commands)
{
    if (isExpired(order) || ['COMPLETED', 'CANCELLED'].includes(order.status)) return;
    const paid = order.paid || 0;
    const start = startTime(order.date, order.hour);
    const end = endTime(order);
    const now = new Date();
    const beforePlay = ['PENDING_CONFIRMATION', 'TEMP_LOCKED', 'CONFIRMED'].includes(order.status);

    function command(label, action, body)
    {
        addButton(commands, label, () => changeOrder(order, commands, action, label, body), 'button');
    }

    if (beforePlay && paid < order.bill.total)
    {
        if (page === 'admin' || (!paid && start > now))
            addButton(commands, 'Hủy lịch', () => cancelOrder(order, commands));
        else if (paid && start > now)
            byId('orderMessage').textContent = 'Đơn đã cọc. Vui lòng liên hệ quản lý để hủy và đối chiếu tiền cọc.';
    }
    if (order.status === 'TEMP_LOCKED')
    {
        addButton(commands, 'Xem mã QR', () => {
            location.href = 'payment.html?code=' + encodeURIComponent(order.code);
        }, 'button');
    }
    if (!isManager || page !== 'admin') return;

    if (order.status === 'PENDING_CONFIRMATION' && end > now)
    {
        command('Xác nhận lịch', 'confirm');
    }
    if (['PENDING_CONFIRMATION', 'CONFIRMED'].includes(order.status) && end > now && paid < order.bill.deposit)
    {
        command('Nhận cọc tại sân ' + money(order.bill.deposit - paid), 'deposit', { paymentMethod: 'AT_FIELD' });
    }
    if (order.status === 'CONFIRMED' && paid >= order.bill.deposit)
    {
        const label = checkInLabel(order, now);
        if (label) command(label, 'check-in');
    }
    if (order.status === 'IN_USE')
    {
        if (services.length)
        {
            addButton(commands, 'Dịch vụ phát sinh', () => editExtras(order, commands));
        }
        if (isOverdue(order))
            byId('orderMessage').textContent =
                'Đã quá giờ thuê. Kiểm tra sân và ghi nhận trả sân trước khi nhận khách tiếp theo.';
        command('Trả sân', 'check-out');
    }
    if (order.status === 'PENDING_PAYMENT' && paid < order.bill.total)
    {
        command('Thu tại sân ' + money(order.bill.total - paid), 'collect-payment', { paymentMethod: 'AT_FIELD' });
    }
}

function cancelOrder(order, commands)
{
    const form = document.createElement('form');
    form.className = 'stack';
    const refund = order.paid ? ' và ghi nhận hoàn ' + money(order.paid) : '';
    form.innerHTML = `
        <label>Lý do hủy (không bắt buộc)
            <input name="reason" maxlength="500" placeholder="Nhập lý do hủy">
        </label>
        <p>Hủy lịch${refund}. Hệ thống không chuyển tiền thật.</p>
        <button class="button">Xác nhận hủy lịch</button>`;
    commands.replaceChildren(form);
    addButton(commands, 'Quay lại', () => showOrder(order));
    form.onsubmit = event => {
        event.preventDefault();
        const reason = form.elements.reason.value.trim();
        changeOrder(order, commands, 'cancel', 'Hủy lịch' + refund, { reason }, 'POST');
    };
}

function editExtras(order, commands)
{
    // PUT thay thế toàn bộ dịch vụ phát sinh. Không được vô tình xóa món đã ngừng bán.
    if (order.bill.added?.some(item =>
        !services.some(service => service.id === item.serviceId && service.isActive)))
    {
        byId('orderMessage').textContent =
            'Phiếu có dịch vụ đã ngừng cung cấp. Hãy mở lại dịch vụ trước khi sửa để giữ nguyên hóa đơn.';
        return;
    }
    const form = document.createElement('form');
    form.className = 'stack';
    form.innerHTML = `<h3>Dịch vụ phát sinh</h3><div class="services"></div>
        <p class="balance"></p>
        <button class="button">Lưu dịch vụ</button>`;
    commands.replaceChildren(form);
    const original = order.bill.total - extraTotal(order.bill.added);
    const balance = form.querySelector('.balance');
    let items = [];
    initServices(form.querySelector('.services'), order.bill.added || [], selected => {
        items = selected;
        balance.textContent = 'Còn lại ' + money(original + extraTotal(items) - (order.paid || 0));
    });
    form.onsubmit = event => {
        event.preventDefault();
        changeOrder(order, commands, 'extras', 'Cập nhật dịch vụ', { items: serviceItems(items) }, 'PUT');
    };
    addButton(commands, 'Quay lại', () => showOrder(order));
}

async function changeOrder(order, commands, action, label, body, method = 'PATCH')
{
    if (commands.inert || isExpired(order)) return;
    if (!confirm(label + ' · ' + order.code + '?')) return;

    ++orderVersion;
    commands.inert = true;
    const message = details.querySelector('#orderMessage');
    message.textContent = 'Đang cập nhật…';
    try
    {
        const updated = await orderApi(order.code, action, body, method);
        ++orderVersion;
        Object.assign(order, updated);
        refreshOrders(order);
    }
    catch (error)
    {
        commands.inert = false;
        if (error.status === 409)
        {
            try
            {
                Object.assign(order, await orderApi(order.code));
                refreshOrders(order);
            }
            catch { /* Giữ thông báo gốc nếu chưa thể tải lại phiếu. */ }
        }
        const target = details.querySelector('#orderMessage');
        if (target && details.dataset.code === order.code)
            target.textContent = error.status ? error.message : 'Chưa nhận được kết quả. Hãy mở lại phiếu để kiểm tra.';
    }
}

export function initOrders(onChange)
{
    onOrderChange = onChange;
    search.oninput = showOrders;
    byId('orderScope').textContent = 'Danh sách từ máy chủ.';
    filter.onchange = showOrders;
    showOrders();
    let loading = false;
    const editing = () => details.open && details.querySelector('form.stack, #commands[inert]');
    async function reload()
    {
        if (loading || document.hidden || editing()) return;
        loading = true;
        const code = details.open && details.dataset.code;
        const version = orderVersion;
        try
        {
            const applied = await loadOrders(() => orderVersion === version && !editing());
            if (!applied) return;
            showOrders();
            const current = bookings.find(row => row.code === code);
            if (current && details.open && details.dataset.code === code) showOrder(current);
            onOrderChange?.();
            byId('orderScope').textContent = 'Danh sách từ máy chủ.';
        }
        catch
        {
            byId('orderScope').textContent = 'Chưa làm mới được danh sách. Đang hiển thị dữ liệu lần trước.';
        }
        finally { loading = false; }
    }
    // Cập nhật các trang đang mở mà không tải lại biểu mẫu đang nhập.
    for (const order of bookings)
    {
        if (order.status !== 'TEMP_LOCKED' || !order.holdExpiresAt || isExpired(order)) continue;
        setTimeout(() => {
            const current = bookings.find(item => item.code === order.code);
            if (current && isExpired(current)) refreshOrders(current);
        }, Date.parse(order.holdExpiresAt) - Date.now() + 50);
    }

    document.addEventListener('visibilitychange', reload);
    // Trang quản lý tự chọn chu kỳ theo mục đang xem.
    if (page !== 'admin') setInterval(reload, 30000);
    return reload;
}

function refreshOrders(order)
{
    showOrders();
    if (details.open && details.dataset.code === order.code) showOrder(order);
    onOrderChange?.();
}

if (page === 'my-bookings') initPage(initOrders);
