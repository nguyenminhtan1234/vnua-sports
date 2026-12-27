import { page, safe, isManager } from './common.js';
import {
    orderTime, orderStatus, startTime, isExpired, isOverdue, bookings, fields, services, dateKey, vietnamNow, money,
    fetchOrder, readOrders, updateBooking, live, saveBookings, startPage
} from './data.js';
import { extraTotal, billDetails, setupServices, servicePayload, paymentLabel, orderInfo } from './billing.js';

const filter = document.querySelector('#filter');
const list = document.querySelector('#list');
const details = document.querySelector('#details');

function orderGroup(order)
{
    if (order.status === 'CANCELLED') return 'cancelled';
    if (order.status === 'COMPLETED') return 'history';
    if (order.status === 'IN_USE') return 'playing';
    if (order.status === 'PENDING_PAYMENT') return 'checkout';
    const end = startTime(order.date, order.hour + order.minutes / 60);
    return isExpired(order) || end <= new Date() ? 'history' : 'next';
}

const search = document.querySelector('#orderSearch');
const localDesk = () => page === 'admin' && !live.orders;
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
        <div><strong>${live.orders ? '' : 'Tạm tính '}${money(order.bill.total)}</strong>
            <p>${refunded ? 'Đã hoàn' : live.orders ? 'Đã thu' : 'Ghi nhận trong phiên'} ${money(refunded?.amount ?? order.paid ?? 0)}</p></div>
        <button class="outline">Chi tiết</button>`;
    const button = row.querySelector('button');
    button.onclick = async () => {
        const version = ++orderVersion;
        button.disabled = true;
        try
        {
            if (live.orders)
            {
                const latest = await fetchOrder(order.code);
                if (version !== orderVersion || !bookings.includes(order)) return;
                Object.assign(order, latest);
            }
            showOrder(order);
            showOrders();
            onOrderChange?.();
        }
        catch (error)
        {
            document.querySelector('#orderScope').textContent = error.status ? error.message :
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
        const text = [order.code, order.fieldName, order.name, order.phone].join(' ');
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

function orderScope()
{
    if (live.orders) return 'Dữ liệu từ máy chủ.';
    if (localDesk()) return 'Sổ quầy trong phiên. Các thay đổi chỉ nằm trong tab này, chưa đồng bộ máy chủ.';
    return 'Để thay đổi hoặc hủy lịch, vui lòng liên hệ quầy.';
}

function showOrder(order)
{
    const expiry = order.status === 'TEMP_LOCKED' && !isExpired(order) && order.holdExpiresAt
        ? '<p>Hạn giữ chỗ ' + new Date(order.holdExpiresAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) + '</p>' : '';
    const info = document.querySelector('#info');
    info.innerHTML = `
        <small>${safe(order.code)} · ${safe(orderStatus(order))}</small>
        <h3>${safe(order.fieldName)}</h3>
        <p>${safe(orderTime(order))} · ${Number(order.minutes)} phút</p>
        <p>${safe(order.name || '')} · ${safe(order.phone || '')}</p>
        ${expiry}
        <h3>${live.orders ? 'Hóa đơn' : 'Chi phí dự kiến'}</h3>
        ${orderInfo(order)}
        ${billDetails(order.bill, order)}
        <p class="scope">${orderScope()}</p>
        <div id="commands" class="tools"></div>
        <p id="orderMessage" role="status"></p>`;
    const commands = info.querySelector('#commands');
    showCommands(order, commands);
    details.dataset.code = order.code;
    if (!details.open) details.showModal();
}

function addButton(container, label, action, secondary = false)
{
    const button = document.createElement('button');
    button.type = 'button';
    button.className = secondary ? 'outline' : 'button';
    button.textContent = label;
    button.onclick = action;
    container.append(button);
}

function showCommands(order, commands)
{
    if (isExpired(order) || ['COMPLETED', 'CANCELLED'].includes(order.status)) return;
    const paid = order.paid || 0;
    const start = startTime(order.date, order.hour);
    const end = startTime(order.date, order.hour + order.minutes / 60);
    const now = new Date();
    const beforePlay = ['PENDING_CONFIRMATION', 'TEMP_LOCKED', 'CONFIRMED'].includes(order.status);

    function command(label, action, body, method)
    {
        addButton(commands, label, () => changeOrder(order, commands, action, label, body, method));
    }

    if (live.orders && beforePlay && paid < order.bill.total)
    {
        if (page === 'admin' || (!paid && start > now))
            addButton(commands, 'Hủy lịch', () => cancelOrder(order, commands), true);
        else if (paid && start > now)
            document.querySelector('#orderMessage').textContent = 'Đơn đã cọc. Vui lòng liên hệ quản lý để hủy và đối chiếu tiền cọc.';
    }
    if (live.orders && order.status === 'TEMP_LOCKED')
    {
        addButton(commands, 'Xem QR mô phỏng', () => {
            location.href = 'payment.html?code=' + encodeURIComponent(order.code);
        });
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
    if (order.status === 'CONFIRMED' && paid >= order.bill.deposit && order.date === dateKey(vietnamNow()) && end > now)
    {
        const maintenance = fields.find(field => field.id === order.fieldId)?.maintenance;
        const occupied = bookings.some(item => item.fieldId === order.fieldId && item.code !== order.code &&
            (item.status === 'IN_USE' || (item.date === order.date && !isExpired(item) && item.status !== 'CANCELLED' &&
                item.hour < order.hour && startTime(item.date, item.hour + item.minutes / 60) > now)));
        if (maintenance || occupied)
        {
            document.querySelector('#orderMessage').textContent = maintenance
                ? 'Cần mở lại sân đang bảo trì trước khi nhận khách.'
                : 'Sân đang được sử dụng hoặc có khung giờ khác trước giờ đặt.';
        }
        else
        {
            const time = start.toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
            command(now < start ? 'Nhận sân sớm (giờ đặt ' + time + ')' : 'Nhận sân', 'check-in');
        }
    }
    if (order.status === 'IN_USE')
    {
        if (services.length && (live.services || localDesk()))
        {
            addButton(commands, 'Dịch vụ phát sinh', () => editExtras(order, commands), true);
        }
        if (isOverdue(order))
            document.querySelector('#orderMessage').textContent =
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
    addButton(commands, 'Quay lại', () => showOrder(order), true);
    form.onsubmit = event => {
        event.preventDefault();
        const reason = form.elements.reason.value.trim();
        changeOrder(order, commands, 'cancel', 'Hủy lịch' + refund, { reason }, 'POST');
    };
}

function editExtras(order, commands)
{
    // PUT thay thế toàn bộ dịch vụ phát sinh. Không được vô tình xóa món đã ngừng bán.
    if (live.services && order.bill.added?.some(item =>
        !services.some(service => service.id === item.serviceId && service.isActive)))
    {
        document.querySelector('#orderMessage').textContent =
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
    setupServices(form.querySelector('.services'), order.bill.added || [], selected => {
        items = selected;
        balance.textContent = 'Còn lại ' + money(original + extraTotal(items) - (order.paid || 0));
    });
    form.onsubmit = event => {
        event.preventDefault();
        const data = localDesk() ? items : servicePayload(items);
        changeOrder(order, commands, 'extras', 'Cập nhật dịch vụ', { items: data }, 'PUT');
    };
    addButton(commands, 'Quay lại', () => showOrder(order), true);
}

async function changeOrder(order, commands, action, label, body, method = 'PATCH')
{
    if (commands.inert || isExpired(order)) return;
    const warning = localDesk() ? '\nChỉ ghi trong phiên này.' : '';
    if (!confirm(label + ' · ' + order.code + '?' + warning)) return;

    ++orderVersion;
    commands.inert = true;
    const message = details.querySelector('#orderMessage');
    message.textContent = 'Đang cập nhật…';
    try
    {
        let updated;
        if (live.orders)
        {
            updated = await updateBooking(order.code, action, body, method);
        }
        else
        {
            if (!isManager || !localDesk()) throw new Error('Chỉ quản lý được ghi sổ tại quầy.');
            updated = recordAtDesk(order, action, body);
            saveBookings(bookings.map(item => item === order ? updated : item));
        }
        ++orderVersion;
        Object.assign(order, updated);
        refreshOrders(order);
        onOrderChange?.();
    }
    catch (error)
    {
        commands.inert = false;
        if (error.status === 409)
        {
            try
            {
                Object.assign(order, await fetchOrder(order.code));
                refreshOrders(order);
                onOrderChange?.();
            }
            catch { /* Giữ thông báo gốc nếu chưa thể tải lại phiếu. */ }
        }
        const target = details.querySelector('#orderMessage');
        if (target && details.dataset.code === order.code)
            target.textContent = error.status ? error.message : 'Chưa nhận được kết quả. Hãy mở lại phiếu để kiểm tra.';
    }
}

// Sao chép trước khi ghi sổ để đơn gốc không đổi nếu lưu thất bại.
function recordAtDesk(order, action, body)
{
    const next = structuredClone(order);
    const bill = next.bill;
    if (action === 'confirm') next.status = 'CONFIRMED';
    else if (action === 'check-in') next.status = 'IN_USE';
    else if (action === 'extras')
    {
        bill.total += extraTotal(body.items) - extraTotal(bill.added);
        bill.added = body.items;
    }
    else if (action === 'check-out') next.status = next.paid >= bill.total ? 'COMPLETED' : 'PENDING_PAYMENT';
    else if (action === 'deposit' || action === 'collect-payment')
    {
        const target = action === 'deposit' ? bill.deposit : bill.total;
        const amount = target - (next.paid || 0);
        if (amount <= 0) throw new Error('Khoản này đã thu.');
        next.payments ??= [];
        next.payments.push({ date: dateKey(vietnamNow()), amount });
        next.paid = target;
        if (action === 'collect-payment') next.status = 'COMPLETED';
    }
    else throw new Error('Chưa hỗ trợ thao tác này.');
    return next;
}

export function setupOrders(onChange)
{
    onOrderChange = onChange;
    search.oninput = showOrders;
    document.querySelector('#orderScope').textContent = live.orders
        ? 'Danh sách từ máy chủ.'
        : 'Chỉ có phiếu trong tab này. Hãy lưu mã đơn trước khi đăng xuất.';
    filter.onchange = showOrders;
    showOrders();
    let loading = false;
    const editing = () => details.open && details.querySelector('form.stack, #commands[inert]');
    async function reload()
    {
        if (!live.orders || loading || document.hidden || editing()) return;
        loading = true;
        const code = details.open && details.dataset.code;
        const version = orderVersion;
        try
        {
            const applied = await readOrders(() => orderVersion === version && !editing());
            if (!applied) return;
            showOrders();
            const current = bookings.find(row => row.code === code);
            if (current && details.open && details.dataset.code === code) showOrder(current);
            onOrderChange?.();
            document.querySelector('#orderScope').textContent = 'Danh sách từ máy chủ.';
        }
        catch
        {
            document.querySelector('#orderScope').textContent = 'Chưa làm mới được danh sách. Đang hiển thị dữ liệu lần trước.';
        }
        finally { loading = false; }
    }
    document.addEventListener('visibilitychange', reload);
    setInterval(reload, 30000);
}

export function refreshOrders(order)
{
    showOrders();
    if (details.open && details.dataset.code === order.code) showOrder(order);
}

if (page === 'my-bookings') startPage(setupOrders, refreshOrders);
