const dateInput = document.querySelector('#date');
const timeInput = document.querySelector('select[name="hour"]');
const filters = document.querySelectorAll('.filters button');
const cards = document.querySelector('#cards');
const favorites = new Set();
let size = 0;

// Dùng chung biểu tượng vị trí cho địa chỉ và khoảng cách.
const pin = `
    <svg viewBox="0 0 24 24">
        <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/>
        <circle cx="12" cy="10" r="3"/>
    </svg>`;

function setupSearch()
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
    setupDuration(showFields);
}

// Nếu giờ đã chọn bị bận, mở lịch để người dùng chọn lại.
function makeCard(field, date, hour)
{
    const hours = getHours(field.id, date, duration);
    const target = hours.includes(hour) ? 'field-detail' : 'schedule';
    const url = pages + target + '.html' + makeQuery(field.id, date, hour, duration);

    return `
        <article class="card">
            <a href="${url}">
                <div class="photo">
                    <span class="count">Còn ${hours.length} khung giờ</span>
                    <span class="distance">${pin} ${field.distance} m</span>
                </div>
                <div class="info">
                    <div class="row">
                            <h3>${safe(field.name)}</h3>
                        <span class="rating">
                            <i>★</i> ${field.rating} <small>(${field.reviews})</small>
                        </span>
                    </div>
                    <p>${pin} ${safe(field.address)}</p>
                    <div class="row price">
                        <b>Sân ${field.players} người</b>
                        <span><strong>${money(field.rates[rateIndex(date, hour)])}</strong>/giờ</span>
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
    if (!dateInput.validity.valid)
    {
        dateInput.value = dateInput.min;
    }

    const date = readDate(dateInput.value);
    const hour = Number(timeInput.value);
    document.querySelector('#dateLabel').textContent = dayLabel(date);

    // Giá trị 0 tương ứng với bộ lọc tất cả sân.
    let html = '';
    for (const field of fields)
    {
        if (size === 0 || field.players === size)
        {
            html += makeCard(field, date, hour);
        }
    }
    cards.innerHTML = html;
}

// Giữ sân yêu thích khi người dùng đổi bộ lọc trên trang.
function toggleFavorite(event)
{
    const button = event.target.closest('.heart');
    if (!button)
    {
        return;
    }

    const id = Number(button.dataset.id);
    if (favorites.has(id))
    {
        favorites.delete(id);
    }
    else
    {
        favorites.add(id);
    }
    button.setAttribute('aria-pressed', favorites.has(id));
}

function filterFields(event)
{
    const selected = event.currentTarget;
    size = Number(selected.dataset.size);

    for (const button of filters)
    {
        button.setAttribute('aria-pressed', button === selected);
    }
    showFields();
}

for (const button of filters)
{
    button.onclick = filterFields;
}

cards.onclick = toggleFavorite;
setupSearch();
showFields();
