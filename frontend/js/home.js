import { byId, pages, safe } from './common.js';
import {
    fields, previewOnly, rateIndex, openHour, closeHour, hourStep, durations, duration, today, dateKey, readDate,
    dayLabel, showTime, vietnamNow, initDuration, slotQuery, money, initPage
} from './data.js';

const dateInput = byId('date');
const timeInput = document.querySelector('select[name="hour"]');
const filters = document.querySelectorAll('.filters button');
const cards = byId('cards');
let playerFilter = 0;

function initSearch()
{
    dateInput.min = dateKey(today);
    dateInput.value = dateInput.min;

    const lastStart = closeHour - durations[0] / 60;
    for (let hour = openHour; hour <= lastStart; hour += hourStep)
    {
        timeInput.add(new Option(showTime(hour), hour));
    }

    timeInput.value = 18;
    dateInput.onchange = showFields;
    timeInput.onchange = showFields;
    initDuration(showFields);
}

// Giờ tìm kiếm là gợi ý. Người dùng xác nhận khung giờ trên lịch trước khi xem chi tiết.
function fieldCard(field, date, hour)
{
    const url = pages + 'schedule.html' + slotQuery(field.id, date, hour, duration);

    return `
        <article class="card">
            <a href="${url}">
                <div class="photo">
                    <span class="count">${field.maintenance ? 'Bảo trì' : 'Xem lịch sân'}</span>
                </div>
                <div class="info">
                    <h3>${safe(field.name)}</h3>
                    <div class="row price">
                        <b>Sân ${field.players} người</b>
                        <span>Tạm tính <strong>${money(field.rates[rateIndex(date, hour)])}</strong>/giờ</span>
                    </div>
                </div>
            </a>
        </article>`;
}

function showFields()
{
    if (!dateInput.value || !dateInput.validity.valid) dateInput.value = dateInput.min;

    // Không gợi ý khoảng chơi kéo dài quá giờ đóng cửa.
    const latest = closeHour - duration / 60;
    const now = vietnamNow();
    const first = Math.max(openHour, Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) / 2);
    const isToday = dateInput.value === dateKey(now);
    if (isToday && first > latest)
    {
        now.setDate(now.getDate() + 1);
        dateInput.value = dateKey(now);
    }
    const earliest = isToday && first <= latest ? first : openHour;
    for (const option of timeInput.options)
    {
        const hour = Number(option.value);
        option.disabled = hour < earliest || hour > latest;
    }
    timeInput.value = Math.min(latest, Math.max(earliest, Number(timeInput.value)));

    const date = readDate(dateInput.value);
    const hour = Number(timeInput.value);
    byId('dateLabel').textContent = dayLabel(date);

    const visible = fields.filter(field => !playerFilter || field.players === playerFilter);
    cards.innerHTML = visible.map(field => fieldCard(field, date, hour)).join('') ||
        '<p>Chưa có sân phù hợp với bộ lọc này.</p>';
}

function filterFields(event)
{
    playerFilter = Number(event.currentTarget.dataset.size);
    for (const button of filters)
        button.setAttribute('aria-pressed', button === event.currentTarget);
    showFields();
}

initPage(function initHome()
{
    if (!previewOnly)
    {
        document.querySelector('#fields .intro p').textContent =
            'Chọn sân theo số người và xem giá áp dụng tại giờ bắt đầu.';
    }
    for (const button of filters) button.onclick = filterFields;
    initSearch();
    showFields();
});
