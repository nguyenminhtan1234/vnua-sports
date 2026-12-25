const dateInput = document.querySelector('#date');
const grid = document.querySelector('#grid');
const clearButton = document.querySelector('#clear');
const nextButton = document.querySelector('#continue');
const notice = document.querySelector('#notice');

// Một lượt đặt chỉ cần lưu sân, giờ bắt đầu và giờ kết thúc.
let selected = null;
let start = 0;
let end = 0;

// Lịch và bảng giá dùng chung cột tên sân.
function fieldName(field)
{
    return `<th scope="row">${safe(field.name)}<small>Sân ${field.players} người</small></th>`;
}

// Mỗi ô là 30 phút. Chỉ ô trống mới có nút để chọn.
function makeSlot(field, hour, state)
{
    const label = safe(field.name) + ', ' + timeRange(hour, 30) + ', ' + states[state];
    if (state !== 0)
    {
        return `<span class="state${state}" title="${label}" role="img" aria-label="${label}"></span>`;
    }

    return `<button class="state0" data-field="${field.id}" data-hour="${hour}"
        title="${label}" aria-label="${label}" aria-pressed="false"></button>`;
}

function showTable()
{
    playDate = readDate(dateInput.value);
    dateInput.value = dateKey(playDate);

    // Nếu tìm từ trang chủ, đánh dấu các sân còn trống đủ thời lượng.
    const searchHour = dateInput.value === params.get('date') ? Number(params.get('hour')) : 0;
    let firstHour = closeHour;
    let html = '';
    for (const field of fields)
    {
        html += '<tr>' + fieldName(field);
        for (let hour = openHour; hour < closeHour; hour += hourStep)
        {
            const match = hour === searchHour && canBook(field.id, playDate, hour, duration);
            const state = getState(field.id, playDate, hour);
            if (state === 0 && hour < firstHour)
            {
                firstHour = hour;
            }
            html += `<td class="${match ? 'match' : ''}">${makeSlot(field, hour, state)}</td>`;
        }
        html += '</tr>';
    }
    grid.querySelector('tbody').innerHTML = html;

    const info = document.querySelector('#searchInfo');
    info.hidden = !searchHour;
    info.textContent = grid.querySelector('.match')
        ? 'Chọn dấu + viền xanh để đặt nhanh ' + timeRange(searchHour, duration) + '.'
        : 'Không có sân trống suốt ' + timeRange(searchHour, duration) + '. Hãy chọn giờ khác.';

    // Mỗi giờ có hai cột. Cột đầu tiên của bảng là tên sân.
    const hourToShow = searchHour || firstHour;
    const column = 1 + (hourToShow - openHour) / hourStep;
    const row = grid.rows[1];
    const cell = row.cells[column];
    grid.parentElement.scrollLeft = cell ? cell.offsetLeft - row.cells[0].offsetWidth : 0;
    clearSelection();
}

// Tô màu các ô đã chọn và cập nhật tổng tiền.
function showSelection()
{
    const minutes = (end - start) * 60;
    for (const button of grid.querySelectorAll('button'))
    {
        const hour = Number(button.dataset.hour);
        const sameField = selected !== null && Number(button.dataset.field) === selected.id;
        button.setAttribute('aria-pressed', sameField && hour >= start && hour < end);
    }

    document.querySelector('#chosen').textContent = selected ? selected.name : 'Chưa chọn sân';
    document.querySelector('#time').textContent = selected
        ? dayLabel(playDate) + ' · ' + timeRange(start, minutes) + ' · ' + minutes + ' phút'
        : 'Chọn giờ trên bảng lịch';
    const totalEl = document.querySelector('#total');
    const fallbackTotal = selected ? makeBill(selected, playDate, start, minutes).total : 0;
    totalEl.textContent = money(fallbackTotal);

    if (selected && validDuration(minutes))
    {
        const apiBase = window.VNUA_API_BASE || 'http://localhost:3000/api';
        fetch(`${apiBase}/bookings/quote`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                fieldId: selected.id,
                date: dateKey(playDate),
                hour: start,
                minutes,
            }),
        })
            .then((res) => (res.ok ? res.json() : null))
            .then((body) => {
                if (body?.data?.total !== undefined)
                {
                    totalEl.textContent = money(body.data.total);
                }
            })
            .catch(() => {});
    }
    notice.textContent = minutes === 30 ? 'Chọn thêm ít nhất một ô liền kề để đủ 60 phút.' : '';
    clearButton.disabled = !selected;
    nextButton.disabled = !validDuration(minutes);
}

function clearSelection()
{
    selected = null;
    start = 0;
    end = 0;
    showSelection();
}

function selectSlot(event)
{
    if (event.target.closest('.state1, .state3'))
    {
        showConflict();
        return;
    }
    const button = event.target.closest('button');
    if (!button)
    {
        return;
    }

    const field = fields.find(item => item.id === Number(button.dataset.field));
    const hour = Number(button.dataset.hour);

    // Đổi sân thì bắt đầu lại. Ô viền xanh lấy sẵn thời lượng từ trang chủ.
    if (field !== selected)
    {
        selected = field;
        start = hour;
        end = hour + (button.closest('.match') ? duration / 60 : hourStep);
    }
    // Bấm lại ô đã chọn để thu ngắn khoảng chơi.
    else if (hour === start)
    {
        start += hourStep;
    }
    else if (hour > start && hour < end)
    {
        end = hour;
    }
    // Chỉ mở rộng khi toàn bộ khoảng giờ mới còn trống.
    else
    {
        const from = Math.min(start, hour);
        const to = Math.max(end, hour + hourStep);
        if (!canBook(field.id, playDate, from, (to - from) * 60))
        {
            showConflict();
            return;
        }
        start = from;
        end = to;
    }

    if (start === end)
    {
        clearSelection();
        return;
    }
    showSelection();
    document.querySelector('.checkout').scrollIntoView({ block: 'nearest' });
}

// Tiêu đề giờ và bảng giá không thay đổi khi chọn ngày.
const headerRow = grid.querySelector('thead tr');
for (let hour = openHour; hour < closeHour; hour++)
{
    headerRow.insertAdjacentHTML('beforeend', `<th colspan="2">${showTime(hour)}<small>:30</small></th>`);
}

const prices = document.querySelector('#prices');
for (const period of periods)
{
    prices.querySelector('tr').insertAdjacentHTML('beforeend', '<th>' + period + '</th>');
}
for (const field of fields)
{
    for (let day = 0; day < dayTypes.length; day++)
    {
        const row = prices.querySelector('tbody').insertRow();
        row.innerHTML = fieldName(field);
        row.insertCell().textContent = dayTypes[day];
        for (let i = 0; i < periods.length; i++)
        {
            row.insertCell().textContent = money(field.rates[day * periods.length + i]);
        }
    }
}

document.querySelector('#openPrices').onclick = function ()
{
    prices.showModal();
};

nextButton.onclick = function ()
{
    const minutes = (end - start) * 60;
    location.href = 'field-detail.html' + makeQuery(selected.id, playDate, start, minutes);
};

grid.onclick = selectSlot;
clearButton.onclick = clearSelection;
dateInput.min = dateKey(today);
dateInput.value = dateKey(playDate);
dateInput.onchange = showTable;
showTable();
