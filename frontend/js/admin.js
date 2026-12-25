import { role, api, readSession, saveSession, safe } from './common.js';
import {
    bookings, fields, services, live, startPage, refreshFields, dateKey, isExpired, openHour, closeHour,
    referenceRates, money, periods, dayTypes
} from './data.js';
import { setupOrders, refreshOrders } from './orders.js';
import { setupReports, showReport, populateFieldOptions } from './reports.js';

// Nhân viên và chủ sân cùng quản lý dịch vụ. Chỉ chủ sân được sửa giá thuê sân.
let owner;
const rateField = document.querySelector('#rateField');
const rateForm = document.querySelector('#rateForm');
const editForm = document.querySelector('#editForm');
const editor = document.querySelector('#editor');
const fieldList = document.querySelector('#fieldList');
const serviceList = document.querySelector('#serviceList');
const tabs = Array.from(document.querySelectorAll('.tabs a'));

function showTab()
{
    const current = tabs.find(tab => tab.hash === location.hash);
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

function activeOrdersToday()
{
    const key = dateKey(new Date());
    const excluded = ['CANCELLED', 'COMPLETED', 'PENDING_PAYMENT'];
    const byField = new Map();
    for (const order of bookings)
    {
        if (order.date !== key || isExpired(order) || excluded.includes(order.status)) continue;
        if (!byField.has(order.fieldId)) byField.set(order.fieldId, []);
        byField.get(order.fieldId).push(order);
    }
    return byField;
}

function currentState(field, active, hour)
{
    if (active.some(b => b.status === 'IN_USE')) return 'Đang sử dụng';
    if (field.maintenance) return 'Bảo trì';
    const slot = active.find(b => b.hour <= hour && b.hour + b.minutes / 60 > hour);
    if (slot) return slot.status === 'TEMP_LOCKED' ? 'Tạm giữ' : 'Đã đặt';
    if (hour < openHour || hour >= closeHour) return 'Ngoài giờ';
    return live.orders ? 'Trống' : 'Chưa có phiếu trong phiên';
}

async function toggleMaintenance(field, button)
{
    const maintenance = !field.maintenance;
    const label = maintenance ? 'Bật bảo trì' : 'Mở lại';
    if (!confirm(label + ' · ' + field.name + '?' + (live.fields ? '' : '\nChỉ áp dụng cho tab này.'))) return;
    button.disabled = true;
    try
    {
        if (live.fields)
        {
            const result = await api('/fields/' + field.id + '/maintenance', { maintenance }, 'PATCH');
            if (result.maintenance !== maintenance) throw new Error('Chưa xác nhận trạng thái sân.');
        }
        else
        {
            const holds = readSession('vnuaMaintenance', {});
            holds[field.id] = maintenance;
            saveSession('vnuaMaintenance', holds);
        }
        field.maintenance = maintenance;
        showFields();
    }
    catch (error)
    {
        document.querySelector('#fieldScope').textContent = error.message;
        button.disabled = false;
    }
}

function editField(field)
{
    if (!owner) return;
    const dialog = document.querySelector('#fieldEditor');
    const form = document.querySelector('#fieldForm');
    const inputs = form.elements;
    const message = form.querySelector('[role="status"]');
    document.querySelector('#fieldTitle').textContent = field ? 'Sửa thông tin sân' : 'Thêm sân bóng';
    inputs.title.value = field?.name || '';
    inputs.address.value = field?.address || '';
    inputs.players.value = field?.players || 7;
    const submit = form.querySelector('.button');
    submit.disabled = !live.fields;
    message.textContent = live.fields ? '' : 'Chưa có API quản lý sân. Chỉ có thể xem thông tin từ bản xuất.';
    form.onsubmit = async event => {
        event.preventDefault();
        if (!live.fields || submit.disabled) return;
        submit.disabled = true;
        try
        {
            const payload = {
                name: inputs.title.value.trim(), address: inputs.address.value.trim(),
                players: Number(inputs.players.value), rates: field?.rates || [...referenceRates]
            };
            const result = await api(field ? '/fields/' + field.id : '/fields', payload, field ? 'PATCH' : 'POST');
            await refreshFields();
            showFields();
            if (rateField)
            {
                rateField.innerHTML = '';
                for (const item of fields) rateField.add(new Option(item.name, item.id));
            }
            populateFieldOptions();
            document.querySelector('#fieldScope').textContent =
                result?.message || (field ? 'Cập nhật sân thành công.' : 'Thêm sân thành công.');
            submit.disabled = false;
            dialog.close();
        }
        catch (error)
        {
            message.textContent = error.message;
            submit.disabled = false;
        }
    };
    dialog.showModal();
}

function fieldRow(field)
{
    const row = document.createElement('article');
    row.className = 'entry';
    row.innerHTML = `
        <div>
            <h3>${safe(field.name)}</h3>
            <p>Sân ${field.players} người</p>
        </div>
        <span class="badge ${field.maintenance ? 'cancelled' : ''}">
            ${field.maintenance ? 'Bảo trì' : 'Hoạt động'}
        </span>`;
    const toggle = document.createElement('button');
    toggle.className = 'outline';
    toggle.textContent = field.maintenance ? 'Mở lại' : 'Bảo trì';
    toggle.disabled = !live.fields && field.originalMaintenance;
    toggle.onclick = () => toggleMaintenance(field, toggle);
    row.append(toggle);
    if (owner && live.fields)
    {
        const edit = document.createElement('button');
        edit.className = 'outline';
        edit.textContent = 'Sửa sân';
        edit.onclick = () => editField(field);
        row.append(edit);
    }
    return row;
}

function serviceRow(service)
{
    const row = document.createElement('article');
    row.className = 'entry';
    row.innerHTML = `<h3>${safe(service.name)}</h3><strong>${money(service.price)}</strong>`;
    const button = document.createElement('button');
    button.className = 'outline';
    button.textContent = 'Sửa';
    button.onclick = () => editService(service);
    row.append(button);
    return row;
}

function showFieldStatus()
{
    const active = activeOrdersToday();
    const now = new Date();
    const hour = now.getHours() + now.getMinutes() / 60;
    let summary = '';
    for (const field of fields)
    {
        const status = currentState(field, active.get(field.id) || [], hour);
        summary += `<div><strong>${safe(field.name)}</strong>
            <span class="badge ${field.maintenance ? 'maintenance' : ''}">${status}</span></div>`;
    }
    document.querySelector('#fieldStatus').innerHTML = summary;
}

function showFields()
{
    showFieldStatus();
    fieldList.replaceChildren(...fields.map(fieldRow));
    if (!fields.length) fieldList.textContent = 'Chưa có sân nào.';
}

function showServices()
{
    serviceList.replaceChildren(...services.map(serviceRow));
}

function setupCatalog()
{
    document.querySelector('#fieldScope').textContent = live.fields
        ? 'Thay đổi trạng thái sân được gửi đến máy chủ.'
        : 'Sân theo bản xuất. Bảo trì chỉ áp dụng trong tab này và không khóa lịch trên máy chủ.';
    document.querySelector('#newField').disabled = !live.fields;
    if (owner && !live.fields) document.querySelector('#fieldScope').textContent += ' Thêm và sửa sân cần API quản lý sân.';
    if (live.fields) document.querySelector('#rateScope').textContent = 'Đơn giá mỗi giờ theo ngày và khung giờ.';
    if (live.services) document.querySelector('#serviceTitle').textContent = 'Danh mục dịch vụ';

    showFields();
    showServices();
    if (owner && fields.length)
    {
        for (const field of fields) rateField.add(new Option(field.name, field.id));
        showRates();
    }
}

async function saveService(item, service)
{
    if (live.services)
    {
        const path = item ? '/services/' + item.id : '/services';
        service = await api(path, service, item ? 'PATCH' : 'POST');
    }
    else
    {
        const rows = item ? services.map(row => row === item ? service : row) : [...services, service];
        saveSession('vnuaReferenceServices', rows);
    }
    if (item) Object.assign(item, service);
    else services.push(service);
}

function editService(item)
{
    const inputs = editForm.elements;
    document.querySelector('#editTitle').textContent = item ? 'Sửa dịch vụ' : 'Thêm dịch vụ';
    inputs.title.value = item ? item.name : '';
    inputs.price.value = item ? item.price : '';
    const message = editForm.querySelector('[role="status"]');
    message.textContent = '';
    editForm.onsubmit = async function (event)
    {
        event.preventDefault();
        const name = inputs.title.value.trim();
        if (services.some(other => other !== item && other.name.toLowerCase() === name.toLowerCase()))
        {
            alert('Tên này đã được sử dụng.');
            return;
        }
        const service = { name, price: Number(inputs.price.value) };
        const submit = editForm.querySelector('.button');
        if (submit.disabled) return;
        submit.disabled = true;
        try
        {
            await saveService(item, service);
        }
        catch (error)
        {
            message.textContent = error.message;
            return;
        }
        finally
        {
            submit.disabled = false;
        }
        editor.close();
        showServices();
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
                <input type="number" min="1000" step="1000" max="100000000" value="${Number(rate)}" required></label>`;
        }
        html += '</div>';
    }
    document.querySelector('#priceInputs').innerHTML = html;
    document.querySelector('#saved').textContent = '';
}

async function saveRates(event)
{
    event.preventDefault();
    if (!owner || !fields.length) return;
    const field = fields.find(item => item.id === Number(rateField.value));
    const rates = Array.from(rateForm.querySelectorAll('input'), input => Number(input.value));
    const saved = document.querySelector('#saved');
    const submit = rateForm.querySelector('button');
    submit.disabled = rateField.disabled = true;
    try
    {
        if (live.fields)
        {
            await api('/fields/' + field.id + '/rates', { rates }, 'PUT');
        }
        else
        {
            const all = readSession('vnuaReferenceRates', {});
            all[field.id] = rates;
            saveSession('vnuaReferenceRates', all);
        }
        field.rates = rates;
        saved.textContent = live.fields ? 'Đã lưu bảng giá.' : 'Đã lưu trong phiên này.';
    }
    catch (error) { saved.textContent = error.message; }
    finally { submit.disabled = rateField.disabled = false; }
}

startPage(function setupAdmin()
{
    owner = role === 'owner';
    setupOrders(showFieldStatus);
    document.querySelector('#roleName').textContent = owner ? 'Chủ sân' : 'Nhân viên';
    for (const item of document.querySelectorAll('[data-owner]'))
    {
        item.hidden = !owner;
    }
    document.querySelector('#addService').onclick = () => editService();
    document.querySelector('#dismiss').onclick = () => editor.close();
    if (owner)
    {
        rateForm.hidden = !fields.length;
        rateField.onchange = showRates;
        rateForm.onsubmit = saveRates;
        document.querySelector('#newField').onclick = () => editField();
        document.querySelector('#closeField').onclick = () => document.querySelector('#fieldEditor').close();
        setupReports();
    }
    else
    {
        document.querySelector('.tabs a[href="#rates"]').textContent = 'Dịch vụ';
    }
    window.addEventListener('hashchange', showTab);
    setupCatalog();
    showTab();
}, function (order)
{
    refreshOrders(order);
    showFieldStatus();
    if (owner && location.hash === '#reports') showReport();
});
