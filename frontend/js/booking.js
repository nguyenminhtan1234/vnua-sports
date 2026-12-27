import { byId, api, currentUser, isManager, page, readSession, saveSession, safe } from './common.js';
import {
    fields, live, initDuration, initPage, duration, playDate, pad, dateKey, slotQuery,
    money, canBook, timeRange, formatDate, getSchedule, setSchedule, orderStatus,
    isExpired, requestedDuration, params, showConflict, orderApi, startTime,
    services, bookings, saveBookings, readOrder
} from './data.js';
import { previewBill, billDetails, initServices, serviceItems, orderInfo } from './billing.js';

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
function setLinks()
{
    const search = slotQuery(field.id, playDate, hour, duration);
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
        setLinks();
        previewBill({ field, date: playDate, hour, minutes: duration }, (bill, error) => {
            byId('quoteInfo').hidden = !error;
            setText('#quoteInfo', error || '');
            setText('.cost', money(bill.total));
            byId('rent').innerHTML = bill.lines.map(line =>
                `<p>${safe(line.label)} · ${money(line.cost)}</p>`).join('');
        });
    }

    const select = initDuration(showRent);
    for (const option of select.options)
    {
        option.disabled = !canBook(field, hour, Number(option.value));
    }
    showRent();
}

function showSummary(order)
{
    byId('summary').innerHTML = `
        <strong class="name">${safe(order.fieldName)}</strong>
        <span>${safe(formatDate(order.date))}</span>
        <strong class="slot">${timeRange(order.hour, order.minutes)} · ${order.minutes} phút</strong>
        ${billDetails(order.bill, order.code ? order : null)}`;
}

function previewOrder(order)
{
    const selection = { field, date: playDate, hour, minutes: duration, extras: contact.extras };
    return previewBill(selection, (bill, error, pending) => {
        const note = document.querySelector('#quoteInfo, aside .muted');
        if (pending) note.textContent = 'Đang cập nhật báo giá…';
        else if (error) note.textContent = 'Giá tạm tính. ' + error;
        else note.textContent = 'Máy chủ đã báo giá. Tiền cọc bằng 30% chi phí đặt trước.';
        order.bill = bill;
        showSummary(order);
    });
}

// Dùng ô số của trình duyệt để chọn số lượng. Chỉ tính các dịch vụ có số lượng dương.
function initContact(order)
{
    const form = byId('contact');
    const extras = byId('extras');
    for (const id of ['name', 'phone', 'email'])
    {
        // Khi lịch tải chậm, giữ nội dung khách đã nhập hoặc trình duyệt đã tự điền.
        const input = byId(id);
        if (!input.value) input.value = contact[id] ?? (isManager ? '' : currentUser[id] || '');
    }
    if (live.services)
    {
        form.querySelector('h3').textContent = 'Dịch vụ đi kèm';
        form.querySelector('h3 + p').textContent = 'Chọn số lượng để cập nhật tiền cọc dự kiến.';
        const removed = contact.extras.some(item => !services.some(service => service.id === item.serviceId));
        if (removed) form.querySelector('h3 + p').textContent =
            'Một số dịch vụ đã ngừng cung cấp và được bỏ khỏi đơn. Vui lòng kiểm tra lại.';
    }
    initServices(extras, contact.extras, function (items)
    {
        contact.extras = items;
        previewOrder(order);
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
    document.querySelector('[form="contact"]').disabled = false;
}

function orderData(order, method)
{
    const { fieldId, date, hour, minutes, bill } = order;
    return {
        fieldId, date, hour, minutes,
        contactName: contact.name,
        contactPhone: contact.phone,
        contactEmail: contact.email || null,
        extras: serviceItems(contact.extras),
        expectedBill: { total: bill.total, deposit: bill.deposit },
        paymentMethod: method
    };
}

function saveReceipt(result)
{
    // Bản sao chỉ dùng cho danh sách dự phòng khi máy chủ chưa có API danh sách.
    try
    {
        sessionStorage.removeItem(draftKey);
        saveBookings([...bookings, readOrder(result)]);
    }
    catch { /* Đơn đã được tạo. Vẫn mở phiếu nếu trình duyệt đã đầy bộ nhớ. */ }
    location.replace('payment.html?code=' + encodeURIComponent(result.code));
}

function backToSchedule()
{
    location.replace('schedule.html' + query + '&conflict=1');
}

async function placeOrder(form, order)
{
    const submit = document.querySelector('[form="method"]');
    const message = byId('result');
    if (submit.disabled) return;
    if (!canBook(field, hour, duration))
    {
        showConflict();
        location.replace('schedule.html' + query);
        return;
    }
    submit.disabled = true;
    message.textContent = 'Đang gửi yêu cầu đặt sân…';

    function showNewPrice(bill)
    {
        order.bill = bill;
        showSummary(order);
        message.textContent = 'Giá đã thay đổi. Hãy kiểm tra hóa đơn rồi xác nhận lại.';
        submit.disabled = false;
    }

    try
    {
        // Kiểm tra lần cuối trên lịch. Máy chủ vẫn quyết định nếu hai người đặt cùng lúc.
        setSchedule(await getSchedule(playDate));
        if (!canBook(field, hour, duration)) return backToSchedule();

        const payload = orderData(order, form.elements.method.value);
        // Giá có thể đã đổi từ khi khách mở trang xác nhận.
        const { fieldId, date, hour: start, minutes, extras } = payload;
        if (extras.length !== contact.extras.length)
        {
            message.textContent = 'Hãy sửa thông tin đặt sân và chọn lại dịch vụ trước khi gửi.';
            return;
        }
        const quote = await api('/bookings/quote', { fieldId, date, hour: start, minutes, extras });
        if (quote.bill.total !== order.bill.total || quote.bill.deposit !== order.bill.deposit)
        {
            return showNewPrice(quote.bill);
        }
        const result = await api('/bookings', payload);
        if (!result.code || !result.status) throw new Error();
        saveReceipt(result);
    }
    catch (error)
    {
        if (error.status === 401) return; // api() đã chuyển về đăng nhập.
        // Giá có thể đổi giữa lúc báo giá và lúc máy chủ khóa sân để tạo đơn.
        if (error.status === 409 && error.errors?.code === 'PRICE_CHANGED')
        {
            return showNewPrice(error.errors.bill);
        }
        if ((error.status === 409 && /khung giờ|trùng lịch/i.test(error.message)) ||
            (error.status === 400 && /giờ đã qua/i.test(error.message)))
            return backToSchedule();
        if (/dịch vụ/i.test(error.message))
        {
            message.textContent = error.message + ' Hãy chọn “Sửa thông tin đặt sân” để cập nhật dịch vụ.';
            return;
        }
        if (error.status === 409 && /bảo trì/i.test(error.message))
        {
            message.textContent = error.message;
            const link = document.createElement('a');
            link.className = 'link';
            link.href = 'schedule.html' + query;
            link.textContent = ' Chọn sân khác';
            message.append(link);
            return;
        }
        message.textContent = error.status ? error.message :
            'Chưa nhận được kết quả. Hãy kiểm tra với quầy trước khi thử lại.';
        submit.disabled = false;
    }
}

function initPayment(order)
{
    if (!contact.name)
    {
        location.replace('booking.html' + query);
        return;
    }

    const form = byId('method');
    const submit = document.querySelector('[form="method"]');
    previewOrder(order).then(() => { submit.disabled = false; });
    form.onsubmit = event => {
        event.preventDefault();
        placeOrder(form, order);
    };
}

// Phiếu luôn đọc từ máy chủ, kể cả khi mở liên kết ở một tab khác.
function initReceipt(code)
{
    const demo = byId('qrDemo');
    const simulate = byId('simulate');
    const cancel = byId('cancelHold');
    const refresh = byId('refreshOrder');
    const message = byId('receiptMessage');
    const link = byId('orders');
    let current;
    let busy = false;
    let timer;

    byId('paymentForm').hidden = true;
    byId('receipt').hidden = false;
    document.querySelector('aside').hidden = true;
    setText('h1', 'Phiếu đặt sân');
    setText('.subtitle', 'Lưu mã đơn để đối chiếu tại quầy.');
    setText('#code', code);
    setText('#receiptInfo', '');
    link.href = isManager ? 'admin.html#orders' : 'my-bookings.html';
    link.textContent = isManager ? 'Quản lý lịch đặt' : 'Lịch đặt của tôi';

    function showReceipt(order)
    {
        current = order;
        const saved = bookings.find(item => item.code === order.code);
        if (saved)
        {
            Object.assign(saved, order);
            try { saveBookings(); } catch { /* Phiếu máy chủ vẫn hiển thị bình thường. */ }
        }
        const expired = isExpired(order);
        const held = order.status === 'TEMP_LOCKED' && !expired;
        const closed = expired || order.status === 'CANCELLED';
        setText('h1', orderStatus(order));
        let note = '';
        if (expired) note = 'Đã hết thời gian giữ chỗ. Vui lòng chọn lại lịch.';
        else if (order.status === 'PENDING_CONFIRMATION')
        {
            note = 'Xuất trình mã đặt sân để quản lý xác nhận tại quầy.';
            if (!order.paid) note += ' Nếu chưa xác nhận và chưa cọc, đơn tự hết hạn khi kết thúc giờ thuê.';
        }
        setText('#receiptInfo', note);
        demo.hidden = !held;
        cancel.hidden = !isManager && startTime(order.date, order.hour) <= new Date();
        byId('rebook').hidden = !closed;
        byId('paymentInfo').innerHTML = orderInfo(order);
        document.querySelector('aside').hidden = false;
        setText('aside h2', 'Hóa đơn');
        setText('aside .muted', closed ? 'Đơn đã đóng.' : 'Số tiền theo hóa đơn của máy chủ.');
        showSummary(order);
        clearInterval(timer);
        if (held)
        {
            setText('#qrAmount', money(order.bill.deposit));
            timer = setInterval(tick, 1000);
            tick();
        }
    }

    function tick()
    {
        const seconds = Math.ceil((Date.parse(current.holdExpiresAt) - Date.now()) / 1000);
        if (!(seconds > 0))
        {
            clearInterval(timer);
            demo.hidden = true;
            showReceipt({ ...current, status: 'EXPIRED' });
            if (!busy) sync();
            return;
        }
        setText('#holdClock', 'Còn ' + pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60));
    }

    async function sync(action, body)
    {
        if (busy || (action && (!current || isExpired(current)))) return;
        busy = true;
        refresh.disabled = simulate.disabled = cancel.disabled = true;
        message.textContent = action ? 'Đang cập nhật…' : '';
        try
        {
            const order = await orderApi(code, action, body, action ? 'POST' : 'GET');
            showReceipt(order);
            if (action === 'simulate-qr') message.textContent = 'Đã mô phỏng đặt cọc. Không có giao dịch thật.';
            if (action) refresh.focus();
        }
        catch (error)
        {
            message.textContent = error.status ? error.message : 'Chưa cập nhật được phiếu. Hãy kiểm tra lại trạng thái.';
            if (action && [403, 409].includes(error.status))
            {
                try { showReceipt(await orderApi(code)); }
                catch { demo.hidden = true; }
            }
            else if (error.status === 403 || error.status === 404)
            {
                current = null;
                demo.hidden = true;
                clearInterval(timer);
                document.querySelector('aside').hidden = true;
                setText('#paymentInfo', '');
                setText('#receiptInfo', '');
                setText('h1', 'Không mở được phiếu');
            }
        }
        finally
        {
            busy = false;
            refresh.disabled = simulate.disabled = cancel.disabled = false;
        }
    }

    simulate.onclick = () => sync('simulate-qr');
    cancel.onclick = () => {
        const reason = prompt('Hủy giữ chỗ? Có thể nhập lý do hủy (tối đa 500 ký tự).');
        if (reason === null) return;
        if (reason.trim().length > 500)
        {
            message.textContent = 'Lý do hủy không được vượt quá 500 ký tự.';
            return;
        }
        sync('cancel', { reason: reason.trim() });
    };
    refresh.onclick = () => sync();
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) sync();
    });
    setInterval(() => {
        if (!document.hidden && ['TEMP_LOCKED', 'PENDING_CONFIRMATION'].includes(current?.status)) sync();
    }, 10000);
    sync();
}

initPage(function initBooking()
{
    if (page === 'payment' && params.has('code'))
    {
        initReceipt(params.get('code'));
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
    if (page === 'field-detail') return showDetail();

    const order = { fieldId: field.id, fieldName: field.name, date: dateKey(playDate), hour, minutes: duration };
    query = slotQuery(field.id, playDate, hour, duration);
    const draft = readSession(draftKey);
    contact = draft && draft.userId === currentUser?.id && draft.query === query ? draft : { extras: [] };
    setLinks();
    if (page === 'booking') initContact(order);
    else initPayment(order);
});
