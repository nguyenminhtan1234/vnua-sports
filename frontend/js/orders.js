import { page, api, safe, isManager } from './common.js';
import {
    orderTime, orderStatus, startTime, isExpired, bookings, services, dateKey, money,
    normalizeOrder, live, saveBookings, startPage
} from './data.js';
import { extraTotal, billDetails, setupServices, servicePayload } from './billing.js';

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

function orderRow({ order, group })
{
    const row = document.createElement('article');
    row.className = 'order';
    row.innerHTML = `
        <div>
            <small>${safe(order.code)}</small>
            <h3>${safe(order.fieldName)}</h3>
            <p>${safe(orderTime(order))}</p>
        </div>
        <div>
            <span class="badge ${group}">${safe(orderStatus(order))}</span>
        </div>
        <div><strong>${live.orders ? '' : 'Tạm tính '}${money(order.bill.total)}</strong>
            <p>${live.orders ? 'Đã thu' : 'Ghi nhận trong phiên'} ${money(order.paid || 0)}</p></div>
        <button class="outline">Chi tiết</button>`;
    row.querySelector('button').onclick = () => showOrder(order);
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
    const paid = order.paid || 0;
    const expiry = order.status === 'TEMP_LOCKED' && order.holdExpiresAt
        ? '<p>Hạn giữ chỗ ' + new Date(order.holdExpiresAt).toLocaleString('vi-VN') + '</p>' : '';
    const info = document.querySelector('#info');
    info.innerHTML = `
        <small>${safe(order.code)} · ${safe(orderStatus(order))}</small>
        <h3>${safe(order.fieldName)}</h3>
        <p>${safe(orderTime(order))} · ${Number(order.minutes)} phút</p>
        <p>${safe(order.name || '')} · ${safe(order.phone || '')}</p>
        ${expiry}
        <h3>${live.orders ? 'Hóa đơn' : 'Chi phí dự kiến'}</h3>
        ${billDetails(order.bill, paid)}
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

    if (live.orders && beforePlay && paid < order.bill.total && (page === 'admin' || start > now))
    {
        command('Hủy lịch', 'cancel', {}, 'POST');
    }
    if (!isManager || page !== 'admin') return;

    if (order.status === 'PENDING_CONFIRMATION' && end > now)
    {
        command('Xác nhận lịch', 'confirm');
    }
    if (['PENDING_CONFIRMATION', 'CONFIRMED'].includes(order.status) && end > now && paid < order.bill.deposit)
    {
        command('Nhận cọc ' + money(order.bill.deposit - paid), 'deposit');
    }
    if (order.status === 'CONFIRMED' && paid >= order.bill.deposit && order.date === dateKey(now) && end > now)
    {
        const occupied = bookings.some(item => item.fieldId === order.fieldId && item.status === 'IN_USE');
        if (!occupied) command('Nhận sân', 'check-in');
    }
    if (order.status === 'IN_USE')
    {
        if (services.length && (live.services || localDesk()))
        {
            addButton(commands, 'Dịch vụ phát sinh', () => editExtras(order, commands), true);
        }
        command('Trả sân', 'check-out');
    }
    if (order.status === 'PENDING_PAYMENT' && paid < order.bill.total)
    {
        command('Thu nốt ' + money(order.bill.total - paid), 'collect-payment');
    }
}

function editExtras(order, commands)
{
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

    commands.inert = true;
    const message = details.querySelector('#orderMessage');
    message.textContent = 'Đang cập nhật…';
    try
    {
        let updated;
        if (live.orders)
        {
            const path = '/bookings/' + encodeURIComponent(order.code) + '/' + action;
            updated = normalizeOrder(await api(path, body, method));
            if (updated.code !== order.code || !updated.bill) throw new Error('Phản hồi không hợp lệ.');
        }
        else
        {
            if (!isManager || !localDesk()) throw new Error('Chỉ quản lý được ghi sổ tại quầy.');
            updated = recordAtDesk(order, action, body);
            saveBookings(bookings.map(item => item === order ? updated : item));
        }
        Object.assign(order, updated);
        refreshOrders(order);
        onOrderChange?.();
    }
    catch (error)
    {
        commands.inert = false;
        message.textContent = error.status === 404 ? 'Máy chủ chưa hỗ trợ thao tác này.' : error.message;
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
        next.payments.push({ date: dateKey(new Date()), amount });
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
}

export function refreshOrders(order)
{
    showOrders();
    if (details.open && details.dataset.code === order.code) showOrder(order);
}

if (page === 'my-bookings') startPage(setupOrders, refreshOrders);
