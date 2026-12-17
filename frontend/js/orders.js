// Khách chỉ xem đơn cá nhân. Nhân viên và chủ sân xem tất cả đơn trên trang quản lý.
const managing = page === 'admin' && isStaff;
const filter = document.querySelector('#filter');
const list = document.querySelector('#list');
const details = document.querySelector('#details');
const commands = document.querySelector('#commands');

function orderGroup(order)
{
    if (order.status === 'Đã hủy')
    {
        return 'cancelled';
    }
    if (order.status === 'Đang sử dụng')
    {
        return 'playing';
    }
    if (order.status === 'Chờ thanh toán')
    {
        return 'checkout';
    }
    const end = startTime(order.date, order.hour + order.minutes / 60);
    return order.status === 'Hoàn thành' || end <= new Date() ? 'history' : 'next';
}

function orderTime(order)
{
    return order.date.split('-').reverse().join('/') + ' · ' + timeRange(order.hour, order.minutes);
}

// Danh sách sắp tới xếp theo giờ chơi, lịch sử xếp ngày gần nhất lên trước.
function showOrders()
{
    list.innerHTML = '';
    // Nếu hai đơn có cùng giờ chơi, ưu tiên đơn tạo sau.
    const rows = bookings.filter(order => managing || order.mine).reverse();
    rows.sort(function (a, b)
    {
        const first = startTime(a.date, a.hour);
        const second = startTime(b.date, b.hour);
        return filter.value === 'next' ? first - second : second - first;
    });

    for (const order of rows)
    {
        const group = orderGroup(order);
        if (filter.value !== 'all' && filter.value !== group)
        {
            continue;
        }
        const row = document.createElement('article');
        row.className = 'order';
        row.innerHTML = `
            <div>
                <small>${order.code} ${managing ? '· ' + safe(order.name) : ''}</small>
                <h3>${safe(order.fieldName)}</h3>
                <p>${orderTime(order)}</p>
            </div>
            <div>
                <span class="badge ${group}">${order.status}</span>
                <p>${group === 'cancelled' ? '' : paymentLabel(order)}</p>
            </div>
            <strong>${money(order.bill.total)}</strong>
            <button class="outline">Chi tiết</button>`;
        row.querySelector('button').onclick = function ()
        {
            showOrder(order);
        };
        list.append(row);
    }
    if (!list.children.length)
    {
        list.textContent = 'Chưa có lịch đặt phù hợp.';
    }
}

// Lưu thay đổi rồi làm mới cả danh sách và phiếu đang mở.
function updateOrder(order)
{
    saveBookings();
    showOrders();
    showOrder(order);
}

function addButton(label, onClick)
{
    const button = document.createElement('button');
    button.className = label === 'Hủy lịch' ? 'outline danger' : 'button';
    button.textContent = label;
    button.onclick = onClick;
    commands.append(button);
}

function addAction(label, order, change, question = label + ' cho đơn ' + order.code + '?')
{
    addButton(label, function ()
    {
        if (confirm(question))
        {
            change();
            updateOrder(order);
        }
    });
}

// Chỉ cập nhật phiếu khi bấm Lưu. Đóng cửa sổ sẽ bỏ các thay đổi vừa nhập.
function editServices(order)
{
    const dialog = document.querySelector('#serviceDialog');
    const form = document.querySelector('#serviceForm');
    const bill = order.bill;
    const original = bill.lines.reduce((sum, line) => sum + line.cost, 0);
    let added = [];
    let total = original;

    setupServices(form.querySelector('.services'), bill.added || [], function (items)
    {
        // Tính lại từ chi phí đặt trước để tránh cộng trùng khi sửa. Giữ nguyên cọc đã thu.
        added = items;
        const extra = items.reduce((sum, item) => sum + item.price * item.count, 0);
        total = original + extra;
        form.querySelector('#preview').innerHTML =
            billRow('Dịch vụ phát sinh', extra) +
            billRow('Tổng cộng', total) +
            billRow('Đã đặt cọc', order.paid) +
            billRow('Cần thanh toán tại sân', total - order.paid);
    });

    form.onsubmit = function (event)
    {
        event.preventDefault();
        bill.added = added;
        bill.total = total;
        dialog.close();
        updateOrder(order);
    };
    dialog.showModal();
}

function showOrder(order)
{
    const cancelled = order.status === 'Đã hủy';
    const paid = order.paid === order.bill.total;
    const checkout = order.status === 'Chờ thanh toán' || order.status === 'Hoàn thành';
    const playing = order.status === 'Đang sử dụng';
    const future = startTime(order.date, order.hour) > new Date();
    document.querySelector('#info').innerHTML = `
        <small>${order.code} · ${order.status}</small>
        <h3>${safe(order.fieldName)}</h3>
        <p>${orderTime(order)} · ${order.minutes} phút</p>
        <p>${safe(order.name)} · ${safe(order.phone)}</p>
        <p>${order.method}${cancelled ? '' : ' · ' + paymentLabel(order)}</p>
        ${billDetails(order.bill, order.paid, cancelled)}
        ${cancelled ? '<p>Đơn đã hủy. Liên hệ quầy nếu cần đối chiếu tiền cọc.</p>' : ''}`;

    commands.innerHTML = '';
    if (managing && !cancelled)
    {
        if (playing)
        {
            if (!paid)
            {
                addButton('+ Thêm dịch vụ', () => editServices(order));
            }
            addAction('Trả sân', order, function ()
            {
                order.status = paid ? 'Hoàn thành' : 'Chờ thanh toán';
            }, 'Xác nhận trả sân? Sau bước này bạn sẽ không thể sửa dịch vụ phát sinh.');
        }
        else if (checkout && !paid)
        {
            const balance = money(order.bill.total - order.paid);
            addAction('Thu đủ tiền', order, function ()
            {
                order.paid = order.bill.total;
                order.status = 'Hoàn thành';
            }, 'Đã thu đủ ' + balance + ' còn lại của đơn ' + order.code + '?');
        }
        else if (!checkout)
        {
            if (order.status === 'Chờ xác nhận')
            {
                addAction('Xác nhận lịch', order, () => order.status = 'Đã xác nhận');
            }
            if (!order.paid)
            {
                addAction('Nhận cọc', order, () => order.paid = order.bill.deposit);
            }
            const sameDay = order.date === dateKey(today);
            const inUse = bookings.some(item => item.fieldId === order.fieldId && item.status === 'Đang sử dụng');
            if (order.status === 'Đã xác nhận' && order.paid && sameDay && !inUse && orderGroup(order) !== 'history')
            {
                addAction('Nhận sân', order, () => order.status = 'Đang sử dụng');
            }
        }
    }

    // Khách chỉ hủy trước giờ bắt đầu. Khóa đơn đã nhận sân hoặc đã thu đủ.
    if (!cancelled && !checkout && !playing && !paid && (managing || future))
    {
        addAction('Hủy lịch', order, () => order.status = 'Đã hủy');
    }
    if (!details.open)
    {
        details.showModal();
    }
}

filter.onchange = showOrders;
showOrders();
