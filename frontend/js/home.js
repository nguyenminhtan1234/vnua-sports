import { byId, pages, safe } from './common.js';
import {
    fields, live, rateIndex, openHour, closeHour, hourStep, durations, duration, today, dateKey, readDate,
    dayLabel, showTime, vietnamNow, initDuration, slotQuery, money, initPage
} from './data.js';

const dateInput = byId('date');
const timeInput = document.querySelector('select[name="hour"]');
const filters = document.querySelectorAll('.filters button');
const cards = byId('cards');
let playerFilter = 0;
const favorites = new Set();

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
            <button
                class="heart"
                data-id="${field.id}"
                aria-label="Yêu thích ${safe(field.name)}"
                aria-pressed="${favorites.has(field.id)}"
            >
                <svg viewBox="0 0 24 24">
                    <path d="M12 21 3 12C-3 5 7-2 12 5c5-7 15 0 9 7Z"/>
                </svg>
            </button>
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

function toggleFavorite(event)
{
    const button = event.target.closest('.heart');
    if (!button) return;
    const id = Number(button.dataset.id);
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
    button.setAttribute('aria-pressed', favorites.has(id));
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
    if (live.fields)
    {
        document.querySelector('#fields .intro p').textContent =
            'Chọn sân theo số người và xem giá áp dụng tại giờ bắt đầu.';
    }
    for (const button of filters) button.onclick = filterFields;
    cards.onclick = toggleFavorite;
    initSearch();
    showFields();
});
