// Nhân viên và chủ sân cùng quản lý dịch vụ. Chỉ chủ sân được sửa giá thuê sân.
const owner = role === 'owner';
const rateField = document.querySelector('#rateField');
const rateForm = document.querySelector('#rateForm');
const editForm = document.querySelector('#editForm');
const editor = document.querySelector('#editor');
const period = document.querySelector('#period');
const reportDate = document.querySelector('#reportDate');

function showTab()
{
    const tabs = document.querySelectorAll('.tabs a');
    const current = Array.from(tabs).find(tab => tab.hash === location.hash);
    const selected = current && !current.hidden ? current : tabs[0];
    for (const tab of tabs)
    {
        document.querySelector(tab.hash).hidden = tab !== selected;
        tab.classList.toggle('active', tab === selected);
    }
    if (selected.hash === '#reports')
    {
        showReport();
    }
    window.scrollTo(0, 0);
}

// Dùng chung danh sách để thêm hoặc sửa sân và dịch vụ trong tab hiện tại.
function showCatalog()
{
    const fieldList = document.querySelector('#fieldList');
    const serviceList = document.querySelector('#serviceList');
    let summary = '';
    fieldList.innerHTML = '';
    serviceList.innerHTML = '';
    rateField.innerHTML = '';

    for (const field of fields)
    {
        // Sân đã có khách vẫn hoạt động cho đến khi bật bảo trì.
        const status = field.maintenance ? 'Bảo trì' : 'Đang hoạt động';
        summary += `<div><strong>${safe(field.name)}</strong>
            <span class="badge ${field.maintenance ? 'maintenance' : ''}">${status}</span></div>`;

        const row = document.createElement('article');
        row.className = 'entry';
        row.innerHTML = `
            <div>
                <h3>${safe(field.name)}</h3>
                <p>Sân ${field.players} người · ${safe(field.address)}</p>
            </div>
            <span class="badge ${field.maintenance ? 'cancelled' : ''}">
                ${field.maintenance ? 'Bảo trì' : 'Hoạt động'}
            </span>
            <button class="outline">${field.maintenance ? 'Mở lại' : 'Bảo trì'}</button>`;
        row.querySelector('button').onclick = function ()
        {
            field.maintenance = !field.maintenance;
            sessionStorage.setItem('vnuaFields', JSON.stringify(fields));
            showCatalog();
        };
        if (owner)
        {
            addEdit(row, field, true);
        }
        fieldList.append(row);
        rateField.add(new Option(field.name, field.id));
    }

    for (const service of services)
    {
        const row = document.createElement('article');
        row.className = 'entry';
        row.innerHTML = `<h3>${safe(service.name)}</h3><strong>${money(service.price)}</strong>`;
        addEdit(row, service, false);
        serviceList.append(row);
    }
    if (owner)
    {
        showRates();
    }
    document.querySelector('#fieldStatus').innerHTML = summary;
}

function addEdit(row, item, isField)
{
    const button = document.createElement('button');
    button.className = 'outline';
    button.textContent = 'Sửa';
    button.onclick = function ()
    {
        editItem(item, isField);
    };
    row.append(button);
}

function editItem(item, isField)
{
    if (isField && !owner)
    {
        return;
    }
    const inputs = editForm.elements;
    const title = item ? 'Sửa ' : 'Thêm ';
    document.querySelector('#editTitle').textContent = title + (isField ? 'sân bóng' : 'dịch vụ');
    document.querySelector('#newHint').hidden = !isField || Boolean(item);

    // Ẩn và vô hiệu hóa ô không dùng để trình duyệt bỏ qua kiểm tra required.
    for (const key of ['address', 'players', 'price'])
    {
        const input = inputs[key];
        input.disabled = key === 'price' ? isField : !isField;
        input.parentElement.hidden = input.disabled;
    }
    inputs.title.value = item ? item.name : '';
    inputs.address.value = item && isField ? item.address : '';
    inputs.players.value = item && isField ? item.players : 7;
    inputs.price.value = item && !isField ? item.price : '';

    editForm.onsubmit = function (event)
    {
        event.preventDefault();
        const name = inputs.title.value.trim();
        const items = isField ? fields : services;
        if (items.some(other => other !== item && other.name.toLowerCase() === name.toLowerCase()))
        {
            alert('Tên này đã được sử dụng.');
            return;
        }

        if (isField)
        {
            if (!item)
            {
                item = { id: fields.length + 1, rates: [...fields[0].rates], distance: 0, rating: 0, reviews: 0 };
                fields.push(item);
            }
            item.name = name;
            item.address = inputs.address.value.trim();
            item.players = Number(inputs.players.value);
            sessionStorage.setItem('vnuaFields', JSON.stringify(fields));
        }
        else
        {
            if (!item)
            {
                item = {};
                services.push(item);
            }
            item.name = name;
            item.price = Number(inputs.price.value);
            sessionStorage.setItem('vnuaServices', JSON.stringify(services));
        }
        editor.close();
        showCatalog();
    };
    editor.showModal();
}

// Mỗi sân có hai nhóm ngày, mỗi nhóm có ba đơn giá theo giờ.
function showRates()
{
    const field = fields.find(item => item.id === Number(rateField.value));
    let html = '';
    for (let day = 0; day < dayTypes.length; day++)
    {
        html += '<h3>' + dayTypes[day] + '</h3><div class="rates">';
        for (let i = 0; i < periods.length; i++)
        {
            const rate = field.rates[day * periods.length + i];
            // Trình duyệt kiểm tra giá thuê sân theo bước 1.000 đồng trước khi lưu.
            html += `<label><span>${periods[i]}</span>
                <input type="number" min="1000" step="1000" max="100000000" value="${rate}" required></label>`;
        }
        html += '</div>';
    }
    document.querySelector('#priceInputs').innerHTML = html;
    document.querySelector('#saved').textContent = '';
}

rateForm.onsubmit = function (event)
{
    event.preventDefault();
    if (!owner)
    {
        return;
    }
    const field = fields.find(item => item.id === Number(rateField.value));
    field.rates = Array.from(rateForm.querySelectorAll('input'), input => Number(input.value));
    sessionStorage.setItem('vnuaFields', JSON.stringify(fields));
    document.querySelector('#saved').textContent = 'Đã lưu giá mẫu.';
};

// Lọc lịch theo ngày hoặc tháng chơi, bỏ qua đơn đã hủy.
function showReport()
{
    const key = reportDate.value;
    const rows = bookings.filter(order => key && order.date.startsWith(key) && order.status !== 'Đã hủy');
    const playing = bookings.filter(order => order.status === 'Đang sử dụng').length;
    document.querySelector('#metrics').innerHTML = `
        <div>Lượt đặt trong kỳ<strong>${rows.length}</strong></div>
        <div>Đang sử dụng hiện tại<strong>${playing} / ${fields.length}</strong></div>`;

    let recent = '';
    for (const order of rows.slice(-5).reverse())
    {
        recent += `<div class="entry">
            <div><b>${safe(order.fieldName)}</b><p>${orderTime(order)}</p></div>
            <span>${order.status}</span>
        </div>`;
    }
    document.querySelector('#recent').innerHTML = recent || 'Kỳ này chưa có lịch đặt.';
}

function changePeriod()
{
    const value = reportDate.value || dateKey(today);
    reportDate.type = period.value;
    reportDate.value = period.value === 'month' ? value.slice(0, 7) : value.slice(0, 7) + '-01';
    showReport();
}

if (!managing)
{
    location.replace('auth.html#login');
}
else
{
    document.querySelector('#roleName').textContent = owner ? 'Chủ sân' : 'Nhân viên';
    for (const item of document.querySelectorAll('[data-owner]'))
    {
        item.hidden = !owner;
    }
    document.querySelector('#addField').onclick = () => editItem(null, true);
    document.querySelector('#addService').onclick = () => editItem(null, false);
    document.querySelector('#dismiss').onclick = () => editor.close();
    if (owner)
    {
        rateField.onchange = showRates;
    }
    else
    {
        document.querySelector('.tabs a[href="#rates"]').textContent = 'Dịch vụ';
    }
    period.onchange = changePeriod;
    reportDate.value = dateKey(today);
    reportDate.onchange = showReport;
    window.addEventListener('hashchange', showTab);
    showCatalog();
    showTab();
}
