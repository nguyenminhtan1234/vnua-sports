// Dữ liệu của lượt đặt hiện tại. Bản nháp giúp quay lại sửa thông tin trong cùng tab.
const draftKey = 'vnuaContact';
const field = fields.find(item => item.id === Number(params.get('field'))) || fields[0];
let hour = Number(params.get('hour'));
if (!params.has('hour'))
{
    hour = getHours(field.id, playDate, duration)[0];
    if (hour === undefined)
    {
        playDate.setDate(playDate.getDate() + 1);
        hour = getHours(field.id, playDate, duration)[0];
    }
}

const query = makeQuery(field.id, playDate, hour, duration);
const draft = JSON.parse(sessionStorage.getItem(draftKey));
const contact = draft && draft.query === query ? draft : { extras: [] };

function setText(selector, text)
{
    for (const item of document.querySelectorAll(selector))
    {
        item.textContent = text;
    }
}

// Ngày và thời lượng được truyền qua URL. Thông tin cá nhân chỉ nằm trong bản nháp và đơn mẫu.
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
    setText('.subtitle', field.address);
    setText('#players', field.players);
    setText('#date', playDate.toLocaleDateString('vi-VN', { dateStyle: 'full' }));

    async function showRent()
    {
        let bill = makeBill(field, playDate, hour, duration);
        try
        {
            const apiBase = window.VNUA_API_BASE || 'http://localhost:3000/api';
            const res = await fetch(`${apiBase}/bookings/quote`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    fieldId: field.id,
                    date: dateKey(playDate),
                    hour,
                    minutes: duration,
                }),
            });
            if (res.ok)
            {
                const body = await res.json();
                if (body?.data?.total !== undefined) bill = body.data;
            }
        }
        catch {}

        setText('.time', timeRange(hour, duration));
        setText('.cost', money(bill.total));
        const rent = document.querySelector('#rent');
        rent.innerHTML = '';
        for (const line of bill.lines || [])
        {
            rent.innerHTML += `<p>${line.label} · ${money(line.cost)}</p>`;
        }
        updateLinks();
    }

    const select = setupDuration(showRent);
    for (const option of select.options)
    {
        option.disabled = !canBook(field.id, playDate, hour, Number(option.value));
    }
    showRent();
}

// Phiếu đã tạo dùng giá tại thời điểm đặt, kể cả khi chủ sân sửa bảng giá sau đó.
function showSummary(target, order)
{
    document.querySelector(target).innerHTML = `
        <strong class="name">${safe(order.fieldName)}</strong>
        <span>${formatDate(order.date)}</span>
        <strong class="slot">${timeRange(order.hour, order.minutes)} · ${order.minutes} phút</strong>
        ${billDetails(order.bill, order.paid, order.status === 'Đã hủy')}`;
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
        email: contact.email,
        mine: !isStaff,
        bill: makeBill(field, playDate, hour, duration, contact.extras),
        paid: 0
    };
}

// Dùng ô số của trình duyệt để chọn số lượng. Chỉ tính các dịch vụ có số lượng dương.
function setupBooking()
{
    const form = document.querySelector('#contact');
    const extras = document.querySelector('#extras');
    for (const id of ['name', 'phone', 'email'])
    {
        document.getElementById(id).value = contact[id] || '';
    }
    setupServices(extras, contact.extras, function (items)
    {
        contact.extras = items;
        showSummary('#summary', makeOrder());
    });

    form.onsubmit = function (event)
    {
        event.preventDefault();
        contact.query = query;
        contact.name = form.querySelector('#name').value.trim();
        contact.phone = form.querySelector('#phone').value;
        contact.email = form.querySelector('#email').value.trim();
        sessionStorage.setItem(draftKey, JSON.stringify(contact));
        location.href = 'payment.html' + query;
    };
}

// Chỉ thêm đơn khi xác nhận tại quầy hoặc bấm mô phỏng cọc QR.
function finishOrder(order, qr)
{
    if (!canBook(field.id, playDate, hour, duration))
    {
        showConflict();
        location.replace('schedule.html' + query);
        return;
    }
    order.code = 'VNUA-' + (1001 + bookings.length);
    order.method = qr ? 'QR' : 'Tại sân';
    order.status = qr ? 'Đã xác nhận' : 'Chờ xác nhận';
    order.paid = qr ? order.bill.deposit : 0;
    bookings.push(order);
    saveBookings();
    sessionStorage.removeItem(draftKey);
    location.replace('payment.html?code=' + order.code);
}

function setupPayment()
{
    if (!contact.name)
    {
        location.replace('booking.html' + query);
        return;
    }
    const order = makeOrder();
    const form = document.querySelector('#method');
    const method = form.elements.method;
    showSummary('#summary', order);
    setText('.cost', money(order.bill.deposit));
    setText('.code', 'VNUA-' + (1001 + bookings.length));

    form.onchange = function ()
    {
        document.querySelector('#cashGuide').hidden = method.value === 'qr';
        document.querySelector('#qrGuide').hidden = method.value !== 'qr';
    };
    form.onsubmit = function (event)
    {
        event.preventDefault();
        if (method.value === 'qr')
        {
            location.hash = 'qr';
            return;
        }
        finishOrder(order, false);
    };
    document.querySelector('#pay').onclick = function ()
    {
        finishOrder(order, true);
    };
    form.onchange();
    showStep(['method', 'qr']);
}

// Mở lại phiếu bằng mã đơn để tải lại trang không tạo thêm đơn.
function showReceipt(order)
{
    let result = order.method === 'QR' ? 'success' : 'cash';
    if (order.status === 'Đã hủy' || order.paid === order.bill.total || (order.paid && order.method !== 'QR'))
    {
        result = 'confirmation';
    }
    const step = showStep([result, 'confirmation']);
    setText('.code', order.code);
    setText('.cost', money(order.bill.deposit));
    const payment = order.status === 'Đã hủy' ? '' : ' · ' + paymentLabel(order);
    setText('#receiptInfo', order.method + ' · ' + order.status + payment);
    if (order.status === 'Đã hủy')
    {
        setText('h1[data-step="confirmation"]', 'Lịch đặt đã hủy');
        setText('p[data-step="confirmation"]', 'Liên hệ quầy nếu cần đối chiếu tiền cọc.');
    }
    const link = document.querySelector('#orders');
    link.href = isStaff ? 'admin.html#orders' : 'my-bookings.html';
    link.textContent = isStaff ? 'Quản lý lịch đặt' : 'Lịch đặt của tôi';
    showSummary(step === 'confirmation' ? '#ticketSummary' : '#summary', order);
}

function setupPage()
{
    if (page === 'payment' && params.has('code'))
    {
        const order = bookings.find(item => item.code === params.get('code'));
        if (order && (isStaff || order.mine))
        {
            showReceipt(order);
        }
        else
        {
            location.replace('my-bookings.html');
        }
        return;
    }

    if (!canBook(field.id, playDate, hour, duration))
    {
        showConflict();
        location.replace('schedule.html' + location.search);
        return;
    }
    updateLinks();
    if (page === 'field-detail')
    {
        showDetail();
    }
    else if (page === 'booking')
    {
        setupBooking();
    }
    else
    {
        setupPayment();
    }
}

window.addEventListener('hashchange', setupPage);
setupPage();
