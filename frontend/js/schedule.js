import { api, safe } from './common.js';
import {
    fields, states, live, slotState, playDate, hourStep, openHour, closeHour, duration,
    validDuration, dateKey, readDate, today, dayLabel, timeRange, showTime, money, params,
    periods, dayTypes, getState, canBook, makeQuery, startPage, showConflict,
    loadCalendar, setCalendar
} from './data.js';
import { previewBill } from './billing.js';

const dateInput = document.querySelector('#date');
const grid = document.querySelector('#grid');
const clearButton = document.querySelector('#clear');
const nextButton = document.querySelector('#continue');
const notice = document.querySelector('#notice');

// Một lượt đặt chỉ cần lưu sân, giờ bắt đầu và giờ kết thúc.
let selectedDate = playDate;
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
    const stateName = states[state];
    const label = safe(field.name) + ', ' + timeRange(hour, 30) + ', ' + stateName;
    if (state !== slotState.free)
    {
        return `<span class="state${state}" title="${label}" role="img" aria-label="${label}"></span>`;
    }

    return `<button class="state0" data-field="${field.id}" data-hour="${hour}"
        title="${label}" aria-label="${label}" aria-pressed="false"></button>`;
}

function showTable(date)
{
    selectedDate = date;
    dateInput.value = dateKey(selectedDate);

    // Nếu tìm từ trang chủ, đánh dấu các sân còn trống đủ thời lượng.
    const searchHour = dateInput.value === params.get('date') ? Number(params.get('hour')) : 0;
    let firstHour = closeHour;
    let html = '';
    for (const field of fields)
    {
        html += '<tr>' + fieldName(field);
        for (let hour = openHour; hour < closeHour; hour += hourStep)
        {
            const match = hour === searchHour && canBook(field, hour, duration);
            const state = getState(field, hour);
            if (state === slotState.free && hour < firstHour)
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
        : 'Không có sân phù hợp trong khoảng ' + timeRange(searchHour, duration) + '. Hãy chọn giờ khác.';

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
        const sameField = selected && selected.id === Number(button.dataset.field);
        const pressed = Boolean(sameField && hour >= start && hour < end);
        if (button.getAttribute('aria-pressed') !== String(pressed))
        {
            button.setAttribute('aria-pressed', pressed);
        }
    }

    document.querySelector('#chosen').textContent = selected ? selected.name : 'Chưa chọn sân';
    document.querySelector('#time').textContent = selected
        ? dayLabel(selectedDate) + ' · ' + timeRange(start, minutes) + ' · ' + minutes + ' phút'
        : 'Chọn giờ trên bảng lịch';
    previewBill({ field: selected, date: selectedDate, hour: start, minutes }, (bill, error) => {
        if (error) notice.textContent = 'Giá tạm tính. ' + error;
        document.querySelector('#total').textContent = money(bill.total);
    });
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
    if (event.target.closest('.state1, .state3, .state5'))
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
        if (!canBook(field, from, (to - from) * 60))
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

function setupTables()
{
    // Ưu tiên sân đã bấm trên trang chủ, vẫn cho phép chọn sân khác.
    const index = fields.findIndex(field => field.id === Number(params.get('field')));
    if (index > 0)
    {
        const [preferred] = fields.splice(index, 1);
        fields.unshift(preferred);
    }

    const headerRow = grid.querySelector('thead tr');
    let hours = '';
    for (let hour = openHour; hour < closeHour; hour++)
    {
        hours += `<th colspan="2">${showTime(hour)}<small>:30</small></th>`;
    }

    headerRow.insertAdjacentHTML('beforeend', hours);
    const prices = document.querySelector('#prices');
    for (const period of periods)
    {
        prices.querySelector('tr').insertAdjacentHTML('beforeend', '<th>' + period + '</th>');
    }
    showPrices();
    document.querySelector('#openPrices').onclick = () => prices.showModal();
}

function showPrices()
{
    const body = document.querySelector('#prices tbody');
    body.replaceChildren();
    for (const field of fields)
    {
        for (let day = 0; day < dayTypes.length; day++)
        {
            const row = body.insertRow();
            row.innerHTML = fieldName(field);
            row.insertCell().textContent = dayTypes[day];
            for (let i = 0; i < periods.length; i++)
            {
                row.insertCell().textContent = money(field.rates[day * periods.length + i]);
            }
        }
    }
}

function moveDay(offset)
{
    const date = readDate(dateInput.value);
    date.setDate(date.getDate() + offset);
    dateInput.value = dateKey(date);
    refreshCalendar();
}

function setupSchedule()
{
    setupTables();
    nextButton.onclick = function ()
    {
        const minutes = (end - start) * 60;
        location.href = 'field-detail.html' + makeQuery(selected.id, selectedDate, start, minutes);
    };

    grid.onclick = selectSlot;
    clearButton.onclick = clearSelection;
    dateInput.min = dateKey(today);
    dateInput.value = dateKey(selectedDate);
    dateInput.onchange = () => refreshCalendar();
    document.querySelector('#refreshGrid').onclick = () => refreshCalendar(true);
    document.querySelector('#prevDay').onclick = () => moveDay(-1);
    document.querySelector('#nextDay').onclick = () => moveDay(1);
    if (live.fields)
    {
        document.querySelector('#openPrices').textContent = 'Bảng giá';
        document.querySelector('#priceTitle').textContent = 'Bảng giá theo giờ';
    }
    refreshCalendar();
    setInterval(() => {
        if (!document.hidden && !grid.inert) refreshCalendar(true);
    }, 30000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) refreshCalendar(true);
    });
}

function restoreSelection(previous)
{
    for (let h = previous.start; h < previous.end; h += hourStep)
    {
        if (getState(previous.selected, h) !== slotState.free)
        {
            notice.textContent = 'Khung giờ đã thay đổi. Vui lòng chọn lại.';
            return;
        }
    }
    selected = previous.selected;
    start = previous.start;
    end = previous.end;
    showSelection();
}

// Chỉ áp dụng phản hồi mới nhất khi người dùng đổi ngày liên tục.
let version = 0;
async function refreshCalendar(keep = false)
{
    const turn = ++version;
    const date = readDate(dateInput.value);
    const previous = keep && selected && dateKey(selectedDate) === dateKey(date)
        ? { selected, start, end } : null;
    const scroll = grid.parentElement.scrollLeft;
    const source = document.querySelector('#calendarSource');
    grid.inert = true;
    nextButton.disabled = true;
    clearButton.disabled = true;
    document.querySelector('#prevDay').disabled = date <= today;
    try
    {
        const [result, latest] = await Promise.all([
            loadCalendar(date),
            live.fields && keep ? api('/fields') : null
        ]);
        if (turn !== version) return;
        if (latest)
        {
            for (const field of fields)
            {
                const row = latest.find(item => item.id === field.id);
                if (row) Object.assign(field, row);
            }
            showPrices();
        }
        setCalendar(result);
        source.textContent = 'Đã cập nhật lúc ' + new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' · Tự làm mới sau 30 giây.';
        const late = fields.filter(field => result.overdue.has(field.id)).map(field => field.name);
        if (late.length) source.textContent += ' Chưa trả sân đúng giờ tại ' + late.join(', ') + '.';
        grid.inert = false;
        showTable(date);
        if (keep) grid.parentElement.scrollLeft = scroll;
        if (previous) restoreSelection(previous);
        if (location.search.includes('conflict=1') && !keep)
        {
            notice.textContent = 'Máy chủ đã từ chối khung giờ trước. Hãy chọn giờ khác.';
            history.replaceState(null, '', 'schedule.html?date=' + dateKey(date));
        }
    }
    catch
    {
        if (turn !== version) return;
        clearSelection();
        grid.querySelector('tbody').replaceChildren();
        source.textContent = 'Chưa tải được lịch. Hãy bấm Làm mới để thử lại.';
    }
}

startPage(setupSchedule, () => refreshCalendar(true));
