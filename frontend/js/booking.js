import { api, currentUser, isStaff, page, readSession, saveSession, safe } from './modules/common.js';
import {
    fields, bookings, live, setupDuration, startPage, duration, playDate, pad, dateKey, makeQuery,
    money, canBook, timeRange, formatDate, loadCalendar, setCalendar, saveBookings, orderStatus,
    isExpired, requestedDuration, params, showConflict
} from './modules/data.js';
import { previewBill, billDetails, setupServices, servicePayload } from './modules/billing.js';

const draftKey = 'vnuaDraft';
let field, hour, query, contact;

function setText(selector, text)
{
    for (const item of document.querySelectorAll(selector))
    {
        item.textContent = text;
    }
}

// Chỉ chuyển sân và thời gian trên URL.
function updateLinks()
{
    const search = makeQuery(field.id, playDate, hour, duration);
    for (const link of document.querySelectorAll('[data-keep]'))
    {
        link.search = search;
    }
}

function showDetail()
{
    setText('h1', field.name);
    setText('.subtitle', 'Sân ' + field.players + ' người');
    setText('#players', field.players);
    setText('#date', playDate.toLocaleDateString('vi-VN', { dateStyle: 'full' }));

    function showRent()
    {
        setText('.time', timeRange(hour, duration));
        updateLinks();
        previewBill({ field, date: playDate, hour, minutes: duration }, bill => {
            setText('.cost', money(bill.total));
            document.querySelector('#rent').innerHTML = bill.lines.map(line =>
                `<p>${safe(line.label)} · ${money(line.cost)}</p>`).join('');
        });
    }

    const select = setupDuration(showRent);
    for (const option of select.options)
    {
        option.disabled = !canBook(field, hour, Number(option.value));
    }
    showRent();
}

// Phiếu giữ lại chi phí dự tính tại thời điểm gửi yêu cầu.
function showSummary(order)
{
    document.querySelector('#summary').innerHTML = `
        <strong class="name">${safe(order.fieldName)}</strong>
        <span>${formatDate(order.date)}</span>
        <strong class="slot">${timeRange(order.hour, order.minutes)} · ${order.minutes} phút</strong>
        ${billDetails(order.bill, order.official ? order.paid : null)}`;
}

function makeOrder()
{
    return {
        fieldId: field.id,
        fieldName: field.name,
        date: dateKey(playDate),
        hour,
        minutes: duration,
        name: contact.name,
        phone: contact.phone,
        email: contact.email
    };
}

function previewOrder(order)
{
    const selection = { field, date: playDate, hour, minutes: duration, extras: contact.extras };
    previewBill(selection, bill => {
        // Khi đã đặt thành công, giữ hóa đơn của đơn vừa tạo.
        if (order.code) return;
        order.bill = bill;
        showSummary(order);
    });
}

// Dùng ô số của trình duyệt để chọn số lượng. Chỉ tính các dịch vụ có số lượng dương.
function setupBooking()
{
    const form = document.querySelector('#contact');
    const extras = document.querySelector('#extras');
    for (const id of ['name', 'phone', 'email'])
    {
        document.getElementById(id).value = contact[id] ?? (isStaff ? '' : currentUser[id] || '');
    }
    if (live.services)
    {
        form.querySelector('h3').textContent = 'Dịch vụ đi kèm';
        form.querySelector('h3 + p').textContent = 'Chọn số lượng để cập nhật tiền cọc dự kiến.';
    }
    setupServices(extras, contact.extras, function (items)
    {
        contact.extras = items;
        previewOrder(makeOrder());
    });

    form.onsubmit = function (event)
    {
        event.preventDefault();
        contact.userId = currentUser.id;
        contact.query = query;
        contact.name = form.querySelector('#name').value.trim();
        contact.phone = form.querySelector('#phone').value;
        contact.email = form.querySelector('#email').value.trim();
        saveSession(draftKey, contact);
        location.href = 'payment.html' + query;
    };
}

function bookingPayload(order, method)
{
    return {
        fieldId: order.fieldId,
        date: order.date,
        hour: order.hour,
        minutes: order.minutes,
        contactName: order.name,
        contactPhone: order.phone,
        contactEmail: order.email || null,
        extras: servicePayload(contact.extras),
        paymentMethod: method
    };
}

function saveReceipt(order, result, message)
{
    // Ưu tiên hóa đơn từ máy chủ khi API hỗ trợ.
    Object.assign(order, {
        code: result.code,
        bill: result.bill || order.bill,
        paid: result.paid ?? 0,
        official: Boolean(result.bill),
        createdAt: result.createdAt || new Date().toISOString(),
        status: result.status,
        method: result.paymentMethod,
        holdExpiresAt: result.holdExpiresAt
    });
    bookings.push(order);
    try
    {
        saveBookings();
        sessionStorage.removeItem(draftKey);
    }
    catch
    {
        message.textContent = 'Đã tạo đơn ' + result.code + '. Hãy lưu mã vì trình duyệt không lưu được phiếu.';
        return;
    }
    location.replace('payment.html?code=' + encodeURIComponent(order.code));
}

function returnToSchedule()
{
    location.replace('schedule.html' + query + '&conflict=1');
}

async function submitBooking(form, order)
{
    const submit = document.querySelector('[form="method"]');
    const message = document.querySelector('#result');
    if (submit.disabled) return;
    if (!canBook(field, hour, duration))
    {
        showConflict();
        location.replace('schedule.html' + query);
        return;
    }
    submit.disabled = true;
    message.textContent = 'Đang gửi yêu cầu đặt sân…';

    try
    {
        // Kiểm tra lần cuối trên lịch. Máy chủ vẫn quyết định nếu hai người đặt cùng lúc.
        setCalendar(await loadCalendar(playDate));
        if (!canBook(field, hour, duration)) return returnToSchedule();

        const payload = bookingPayload(order, form.elements.method.value);
        const result = await api('/bookings', payload);
        if (!result.code || !result.status) throw new Error();
        saveReceipt(order, result, message);
    }
    catch (error)
    {
        if (error.status === 401) return; // api() đã chuyển về đăng nhập.
        if (error.status === 409) return returnToSchedule();
        message.textContent = error.status ? error.message :
            'Chưa nhận được kết quả. Hãy kiểm tra với quầy trước khi thử lại.';
        submit.disabled = false;
    }
}

function setupPayment()
{
    if (!contact.name)
    {
        location.replace('booking.html' + query);
        return;
    }

    const form = document.querySelector('#method');
    const submit = document.querySelector('[form="method"]');
    const order = makeOrder();
    if (live.fields && live.services)
        document.querySelector('aside .muted').textContent = 'Chi phí cuối cùng theo hóa đơn của máy chủ.';
    previewOrder(order);
    submit.disabled = false;
    form.onsubmit = event => {
        event.preventDefault();
        submitBooking(form, order);
    };
}

function showReceipt(order)
{
    document.querySelector('#paymentForm').hidden = true;
    document.querySelector('#receipt').hidden = false;
    setText('h1', orderStatus(order));
    setText('#code', order.code);
    setText('.subtitle', 'Hãy lưu mã đơn để đối chiếu tại quầy.');
    if (isExpired(order))
    {
        setText('#receiptInfo', 'Thời hạn giữ chỗ đã kết thúc. Hãy kiểm tra lịch trước khi đặt lại.');
    }
    else if (order.status === 'TEMP_LOCKED' && order.holdExpiresAt)
    {
        setText('#receiptInfo', 'Hạn giữ chỗ ' + new Date(order.holdExpiresAt).toLocaleString('vi-VN') +
            '. Chưa thu tiền cọc. Vui lòng liên hệ quầy.');
    }
    else if (order.status !== 'PENDING_CONFIRMATION')
    {
        setText('#receiptInfo', orderStatus(order));
    }
    showHoldClock(order);
    if (order.official)
    {
        setText('aside h2', 'Hóa đơn');
        setText('aside .muted', 'Số tiền theo phản hồi của máy chủ.');
    }
    const link = document.querySelector('#orders');
    link.href = isStaff ? 'admin.html#orders' : 'my-bookings.html';
    link.textContent = isStaff ? 'Quản lý lịch đặt' : 'Lịch đặt của tôi';
    showSummary(order);
}

function showHoldClock(order)
{
    const clock = document.querySelector('#holdClock');
    if (order.status === 'TEMP_LOCKED' && order.holdExpiresAt && !isExpired(order))
    {
        const update = () => {
            const seconds = Math.ceil((Date.parse(order.holdExpiresAt) - Date.now()) / 1000);
            clock.textContent = seconds > 0 ? 'Còn ' + pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60) : '';
            if (seconds > 0) setTimeout(update, 1000);
        };
        update();
    }
}

startPage(function setupPage()
{
    if (page === 'payment' && params.has('code'))
    {
        const order = bookings.find(item => item.code === params.get('code'));
        if (order?.code) showReceipt(order);
        else location.replace(isStaff ? 'admin.html' : 'my-bookings.html');
        return;
    }

    field = fields.find(item => item.id === Number(params.get('field')));
    hour = Number(params.get('hour'));
    if (!field || params.get('date') !== dateKey(playDate) || requestedDuration !== duration ||
        !canBook(field, hour, duration))
    {
        location.replace('schedule.html');
        return;
    }
    query = makeQuery(field.id, playDate, hour, duration);
    const draft = readSession(draftKey);
    contact = draft && draft.userId === currentUser?.id && draft.query === query ? draft : { extras: [] };
    updateLinks();
    if (page === 'field-detail') showDetail();
    else if (page === 'booking') setupBooking();
    else setupPayment();
}, function (order)
{
    if (page === 'payment' && params.get('code') === order.code) showReceipt(order);
});
