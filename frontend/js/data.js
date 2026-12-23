// Dữ liệu minh họa. Khi tích hợp, thay danh sách sân và lịch mẫu ở đây.
const fields = JSON.parse(sessionStorage.getItem('vnuaFields')) || [
    {
        id: 1,
        name: 'Sân cỏ nhân tạo VNUA 1',
        players: 7,
        address: 'Khu liên hợp thể thao VNUA',
        distance: 200,
        rates: [200000, 250000, 300000, 250000, 300000, 400000],
        rating: 4.9,
        reviews: 128
    },
    {
        id: 2,
        name: 'Sân cỏ nhân tạo VNUA 2',
        players: 5,
        address: 'Gần khu ký túc xá sinh viên',
        distance: 350,
        rates: [150000, 180000, 220000, 180000, 220000, 260000],
        rating: 4.8,
        reviews: 96
    },
    {
        id: 3,
        name: 'Sân bóng trung tâm VNUA',
        players: 7,
        address: 'Trâu Quỳ, Gia Lâm, Hà Nội',
        distance: 500,
        rates: [220000, 280000, 350000, 270000, 330000, 420000],
        rating: 4.9,
        reviews: 214
    },
    {
        id: 4,
        name: 'Sân vận động VNUA',
        players: 11,
        address: 'Khu liên hợp thể thao VNUA',
        distance: 600,
        rates: [350000, 400000, 500000, 400000, 500000, 600000],
        rating: 4.8,
        reviews: 82,
        maintenance: true
    }
];

// Ba giá đầu của mỗi sân áp dụng từ thứ Hai đến thứ Sáu, ba giá sau cho cuối tuần.
const openHour = 6;
const closeHour = 22;
const hourStep = 0.5;
const durations = [60, 90, 120];
const states = ['Còn trống', 'Đã đặt', 'Bảo trì', 'Đang sử dụng', 'Đã qua'];
const periods = ['06:00 – 16:00', '16:00 – 18:00', '18:00 – 22:00'];
const dayTypes = ['Thứ 2 – Thứ 6', 'Thứ 7 – CN'];
const services = JSON.parse(sessionStorage.getItem('vnuaServices')) || [
    { name: 'Nước uống', price: 10000 },
    { name: 'Áo tập', price: 5000 },
    { name: 'Thuê bóng', price: 20000 }
];

function rateIndex(date, hour)
{
    const weekend = date.getDay() === 0 || date.getDay() === 6;
    const offset = weekend ? 3 : 0;
    if (hour < 16)
    {
        return offset;
    }
    return hour < 18 ? offset + 1 : offset + 2;
}

// Dùng chung khi khách đặt trước và khi nhân viên nhập món mua tại sân.
function setupServices(container, selected, onChange)
{
    container.innerHTML = '';
    const items = [];
    for (const [index, service] of services.entries())
    {
        // Danh mục chỉ thêm vào cuối. Giữ tên và giá đã ghi trên phiếu khi sửa số lượng.
        const saved = selected.find(item => item.index === index ||
            (item.index === undefined && item.name === service.name));
        const item = saved || service;
        items.push({ index, name: item.name, price: item.price });
        container.innerHTML += `
            <label>
                <span>${safe(item.name)}<small>${money(item.price)} / đơn vị</small></span>
                <input type="number" min="0" max="99" value="${item.count || 0}">
            </label>`;
    }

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

function serviceLine(item)
{
    return { label: item.name + ' × ' + item.count, cost: item.price * item.count };
}

// Tính từng nửa giờ để một lượt chơi có thể đi qua nhiều mức giá.
function makeBill(field, date, start, minutes, extras = [])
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

function paymentLabel(order)
{
    if (order.paid === order.bill.total)
    {
        return 'Đã thanh toán';
    }
    return order.paid > 0 ? 'Đã đặt cọc' : 'Chờ đặt cọc';
}

function billRow(label, amount)
{
    return `<div><span>${safe(label)}</span><b>${money(amount)}</b></div>`;
}

// Một mẫu chi tiết dùng cho trang đặt sân, phiếu, lịch cá nhân và quản lý.
function billDetails(bill, paid = 0, cancelled = false)
{
    const added = bill.added || [];
    let html = added.length ? '<strong>Chi phí đặt trước</strong>' : '';
    for (const line of bill.lines)
    {
        html += billRow(line.label, line.cost);
    }
    if (added.length)
    {
        html += '<strong>Dịch vụ phát sinh</strong>';
        for (const item of added)
        {
            const line = serviceLine(item);
            html += billRow(line.label, line.cost);
        }
    }

    html += `<div class="sum">Tổng cộng <b>${money(bill.total)}</b></div>`;
    if (paid > 0)
    {
        html += billRow('Đã đặt cọc', bill.deposit);
    }
    if (paid === bill.total)
    {
        html += billRow('Thanh toán tại sân', paid - bill.deposit);
        html += billRow('Đã thanh toán', paid);
    }
    else if (!cancelled)
    {
        html += paid ? billRow('Cần thanh toán tại sân', bill.total - paid)
                     : billRow('Cần đặt cọc (30%)', bill.deposit);
    }
    return `<div class="bill">${html}</div>`;
}

function startTime(date, hour)
{
    const time = new Date(date + 'T00:00:00');
    time.setMinutes(hour * 60);
    return time;
}

// Dùng cùng danh sách đặt sân cho lịch, quản lý và báo cáo.
function getState(id, date, hour)
{
    const key = dateKey(date);
    const order = bookings.find(item => item.fieldId === id && item.date === key &&
        item.status !== 'Đã hủy' && hour >= item.hour && hour < item.hour + item.minutes / 60);
    if (order && order.status === 'Đang sử dụng')
    {
        return 3;
    }
    if (startTime(key, hour).getTime() < Math.floor(Date.now() / 60000) * 60000)
    {
        return 4;
    }
    if (order)
    {
        return 1;
    }
    const field = fields.find(item => item.id === id);
    return field.maintenance ? 2 : 0;
}

// Khi có API, gọi thông báo này nếu máy chủ từ chối vì trùng lịch.
function showConflict()
{
    alert('Khung giờ này đã có người đặt hoặc không còn trống. Vui lòng chọn giờ khác.');
}

// Trang chủ gợi ý ba thời lượng. Trên lịch có thể chọn thêm từng 30 phút.
function validDuration(minutes)
{
    return minutes >= durations[0] && minutes <= (closeHour - openHour) * 60 && minutes % 30 === 0;
}

// Kiểm tra từng nửa giờ trong khoảng chơi.
function canBook(id, date, hour, minutes)
{
    const end = hour + minutes / 60;
    if (!validDuration(minutes) || hour % hourStep !== 0 || hour < openHour || end > closeHour)
    {
        return false;
    }

    for (let time = hour; time < end; time += hourStep)
    {
        if (getState(id, date, time) !== 0)
        {
            return false;
        }
    }
    return true;
}

function getHours(id, date, minutes)
{
    const hours = [];
    for (let hour = openHour; hour < closeHour; hour += hourStep)
    {
        if (canBook(id, date, hour, minutes))
        {
            hours.push(hour);
        }
    }
    return hours;
}

function pad(number)
{
    return String(number).padStart(2, '0');
}

// Ngày theo giờ địa phương để không bị lệch ngày khi chuyển trang.
function dateKey(date)
{
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function formatDate(dateString)
{
    return String(dateString).split('-').reverse().join('/');
}

function dayLabel(date)
{
    return date.getDate() + ' tháng ' + (date.getMonth() + 1);
}

function showTime(hour)
{
    return pad(Math.floor(hour)) + ':' + pad((hour % 1) * 60);
}

function timeRange(hour, minutes)
{
    return showTime(hour) + ' – ' + showTime(hour + minutes / 60);
}

function money(price)
{
    return price.toLocaleString('vi-VN') + 'đ';
}

// Truyền lựa chọn trên URL, không đưa dữ liệu cá nhân vào đây.
function makeQuery(id, date, hour, minutes)
{
    return `?field=${id}&date=${dateKey(date)}&hour=${hour}&duration=${minutes}`;
}

const params = new URLSearchParams(location.search);
const today = new Date();
today.setHours(0, 0, 0, 0);

function readDate(value)
{
    const date = new Date(value + 'T00:00:00');
    return date >= today ? date : new Date(today);
}

let playDate = readDate(params.get('date'));
const requestedDuration = Number(params.get('duration'));
let duration = validDuration(requestedDuration) ? requestedDuration : durations[0];

// Giữ cả khoảng chơi dài hơn 2 giờ khi đi từ lịch sang chi tiết sân.
function setupDuration(onChange)
{
    const select = document.querySelector('#duration');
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

// Chỉ lưu dữ liệu minh họa trong tab hiện tại. Không gửi thông tin lên máy chủ.
function saveBookings()
{
    sessionStorage.setItem('vnuaBookings', JSON.stringify(bookings));
}

// Mỗi sân có một đơn mẫu. Lịch hôm trước và hôm sau không chiếm giờ chơi hôm nay.
function sampleBookings()
{
    const samples = [];
    function add(days, field, hour, minutes, status, mine)
    {
        const date = new Date(today);
        date.setDate(date.getDate() + days);
        const bill = makeBill(field, date, hour, minutes);
        let paid = bill.deposit;
        if (status === 'Hoàn thành')
        {
            paid = bill.total;
        }
        if (status === 'Chờ xác nhận')
        {
            paid = 0;
        }
        samples.push({
            code: 'VNUA-' + (1001 + samples.length),
            fieldId: field.id,
            fieldName: field.name,
            date: dateKey(date),
            hour, minutes, bill, paid, status, mine,
            name: mine ? 'Nguyễn Minh Anh' : 'Trần Tuấn Anh',
            phone: '0900000000',
            method: 'Tại sân'
        });
    }

    const hour = Math.max(openHour, Math.min(new Date().getHours(), closeHour - 1));
    add(1, fields[0], 17, 90, 'Chờ xác nhận', true);
    add(0, fields[1], 20, 120, 'Đã xác nhận', true);
    add(0, fields[2], hour, 60, 'Đang sử dụng', false);
    add(-1, fields[3], 7, 60, 'Hoàn thành', true);
    return samples;
}

const bookings = JSON.parse(sessionStorage.getItem('vnuaBookings')) || sampleBookings();
saveBookings();
