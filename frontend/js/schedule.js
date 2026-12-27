import { byId, api, safe } from './common.js';
import {
    fields, states, live, slotState, playDate, hourStep, openHour, closeHour, duration,
    isDuration, dateKey, readDate, today, dayLabel, timeRange, showTime, money, params,
    periods, dayTypes, getState, canBook, slotQuery, initPage, showConflict,
    getSchedule, setSchedule, updateFields, isFree
} from './data.js';
import { previewBill } from './billing.js';

const dateInput = byId('date');
const grid = byId('grid');
const clearButton = byId('clear');
const nextButton = byId('continue');
const notice = byId('notice');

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
            if (state === slotState.free) firstHour = Math.min(firstHour, hour);
            html += `<td class="${match ? 'match' : ''}">${makeSlot(field, hour, state)}</td>`;
        }
        html += '</tr>';
    }
    grid.querySelector('tbody').innerHTML = html;

    const range = timeRange(searchHour, duration);
    const info = byId('searchInfo');
    info.hidden = !searchHour;
    info.textContent = grid.querySelector('.match')
        ? 'Chọn dấu + viền xanh để đặt nhanh ' + range + '.'
        : 'Không có sân phù hợp trong khoảng ' + range + '. Hãy chọn giờ khác.';

    // Mỗi giờ có hai cột. Cột đầu tiên của bảng là tên sân.
    const hour = searchHour || firstHour;
    const row = grid.rows[1];
    const cell = row.cells[1 + (hour - openHour) / hourStep];
    grid.parentElement.scrollLeft = cell ? cell.offsetLeft - row.cells[0].offsetWidth : 0;
}

// Tô màu các ô đã chọn và cập nhật tổng tiền.
function showSelection()
{
    const minutes = (end - start) * 60;
    for (const button of grid.querySelectorAll('[aria-pressed="true"]'))
        button.setAttribute('aria-pressed', 'false');
    for (let hour = start; hour < end; hour += hourStep)
    {
        const button = grid.querySelector(`[data-field="${selected.id}"][data-hour="${hour}"]`);
        button?.setAttribute('aria-pressed', 'true');
    }

    byId('chosen').textContent = selected ? selected.name : 'Chưa chọn sân';
    byId('time').textContent = selected
        ? dayLabel(selectedDate) + ' · ' + timeRange(start, minutes) + ' · ' + minutes + ' phút'
        : 'Chọn giờ trên bảng lịch';
    previewBill({ field: selected, date: selectedDate, hour: start, minutes }, (bill, error) => {
        if (error) notice.textContent = 'Giá tạm tính. ' + error;
        byId('total').textContent = money(bill.total);
    });
    notice.textContent = minutes === 30 ? 'Chọn thêm ít nhất một ô liền kề để đủ 60 phút.' : '';
    clearButton.disabled = !selected;
    nextButton.disabled = !isDuration(minutes);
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
    if (!button) return;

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

    if (start === end) return clearSelection();
    showSelection();
    document.querySelector('.checkout').scrollIntoView({ block: 'nearest' });
}

function initTables()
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
    const prices = byId('prices');
    for (const period of periods)
    {
        prices.querySelector('tr').insertAdjacentHTML('beforeend', '<th>' + period + '</th>');
    }
    showPrices();
    byId('openPrices').onclick = () => prices.showModal();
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
    loadSchedule();
}

function initSchedule()
{
    initTables();
    nextButton.onclick = function ()
    {
        const minutes = (end - start) * 60;
        location.href = 'field-detail.html' + slotQuery(selected.id, selectedDate, start, minutes);
    };

    grid.onclick = selectSlot;
    clearButton.onclick = clearSelection;
    dateInput.min = dateKey(today);
    dateInput.value = dateKey(selectedDate);
    dateInput.onchange = () => loadSchedule();
    byId('refreshGrid').onclick = () => loadSchedule(true);
    byId('prevDay').onclick = () => moveDay(-1);
    byId('nextDay').onclick = () => moveDay(1);
    if (live.fields)
    {
        byId('openPrices').textContent = 'Bảng giá';
        byId('priceTitle').textContent = 'Bảng giá theo giờ';
    }
    loadSchedule();
    setInterval(() => {
        if (!document.hidden && !grid.inert) loadSchedule(true);
    }, 30000);
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) loadSchedule(true);
    });
}

// Chỉ áp dụng phản hồi mới nhất khi người dùng đổi ngày liên tục.
let version = 0;
async function loadSchedule(keep = false)
{
    const turn = ++version;
    const date = readDate(dateInput.value);
    const keepSelection = keep && selected && dateKey(selectedDate) === dateKey(date);
    const scroll = grid.parentElement.scrollLeft;
    const source = byId('calendarSource');
    grid.inert = true;
    nextButton.disabled = true;
    clearButton.disabled = true;
    byId('prevDay').disabled = date <= today;
    try
    {
        const [result, latest] = await Promise.all([
            getSchedule(date),
            live.fields && keep ? api('/fields') : null
        ]);
        if (turn !== version) return;
        if (latest)
        {
            updateFields(latest);
            showPrices();
        }
        setSchedule(result);
        source.textContent = 'Đã cập nhật lúc ' + new Date().toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) + ' · Tự làm mới sau 30 giây.';
        const late = fields.filter(field => result.overdue.has(field.id)).map(field => field.name);
        if (late.length) source.textContent += ' Chưa trả sân đúng giờ tại ' + late.join(', ') + '.';
        grid.inert = false;
        showTable(date);
        if (keep) grid.parentElement.scrollLeft = scroll;
        if (keepSelection && isFree(selected, start, end)) showSelection();
        else
        {
            clearSelection();
            if (keepSelection) notice.textContent = 'Khung giờ đã thay đổi. Vui lòng chọn lại.';
        }
        if (params.get('conflict') === '1' && !keep)
        {
            notice.textContent = 'Máy chủ đã từ chối khung giờ trước. Hãy chọn giờ khác.';
            params.delete('conflict');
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

initPage(initSchedule, () => loadSchedule(true));
