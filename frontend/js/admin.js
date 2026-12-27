import { isManager, api, readSession, saveSession, safe } from './common.js';
import {
    fields, services, live, startPage, refreshFields, loadCalendar, vietnamNow, states, slotState, openHour, closeHour,
    money, periods, dayTypes
} from './data.js';
import { setupOrders, refreshOrders } from './orders.js';
import { setupReports, showReport, populateFieldOptions } from './reports.js';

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
    const selected = current || tabs[0];
    for (const tab of tabs)
    {
        document.querySelector(tab.hash).hidden = tab !== selected;
        tab.classList.toggle('active', tab === selected);
    }
    if (selected.hash === '#orders') showFieldStatus();
    if (selected.hash === '#reports')
    {
        showReport();
    }
    window.scrollTo(0, 0);
}

async function toggleMaintenance(field, button)
{
    const maintenance = !field.maintenance;
    const label = maintenance ? 'Bật bảo trì' : 'Mở lại';
    const warning = maintenance ? '\nLịch đã đặt vẫn được giữ. Cần mở lại sân trước khi nhận khách.' : '';
    if (!confirm(label + ' · ' + field.name + '?' + warning + (live.fields ? '' : '\nChỉ áp dụng cho tab này.'))) return;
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
        document.querySelector('#fieldScope').textContent = maintenance
            ? 'Đang bảo trì ' + field.name + '. Các lịch đặt trước vẫn được giữ.'
            : 'Đã mở lại ' + field.name + '.';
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
    if (!isManager || !live.fields || field?.id == null) return;
    const dialog = document.querySelector('#fieldEditor');
    const form = document.querySelector('#fieldForm');
    const inputs = form.elements;
    const message = form.querySelector('[role="status"]');
    inputs.title.value = field.name || '';
    inputs.address.value = field.address || '';
    inputs.players.value = field.players || 7;
    const submit = form.querySelector('.button');
    submit.disabled = false;
    message.textContent = '';
    form.onsubmit = async event => {
        event.preventDefault();
        if (!live.fields || submit.disabled) return;
        submit.disabled = true;
        try
        {
            const payload = {
                name: inputs.title.value.trim(), players: Number(inputs.players.value)
            };
            const result = await api('/fields/' + field.id, payload, 'PATCH');
            await refreshFields();
            showFields();
            if (rateField)
            {
                const selectedId = rateField.value;
                rateField.innerHTML = '';
                for (const item of fields) rateField.add(new Option(item.name, item.id));
                rateField.value = selectedId;
            }
            populateFieldOptions();
            document.querySelector('#fieldScope').textContent =
                result?.message || 'Cập nhật sân thành công.';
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
    if (live.fields)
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
    if (live.services)
    {
        const active = service.isActive !== false;
        const toggle = document.createElement('button');
        toggle.className = 'outline';
        toggle.textContent = active ? 'Tạm ngừng' : 'Mở lại';
        if (!active) row.querySelector('h3').textContent += ' · Tạm ngừng';
        toggle.onclick = async () => {
            if (!confirm(toggle.textContent + ' dịch vụ ' + service.name + '?')) return;
            row.inert = true;
            const status = document.querySelector('#serviceStatus');
            try
            {
                await saveService(service, { isActive: !active });
                showServices();
                status.textContent = service.name + (service.isActive ? ' đã mở lại.' : ' đã tạm ngừng.');
            }
            catch (error)
            {
                status.textContent = error.status ? error.message : 'Chưa cập nhật được dịch vụ.';
                row.inert = false;
            }
        };
        row.append(toggle);
    }
    return row;
}

let statusVersion = 0;

async function showFieldStatus()
{
    if (document.querySelector('#orders').hidden) return;
    const version = ++statusVersion;
    const container = document.querySelector('#fieldStatus');
    try
    {
        const now = vietnamNow();
        const hour = now.getHours() + (now.getMinutes() >= 30 ? 0.5 : 0);
        const { slots, overdue } = await loadCalendar(now);
        if (version !== statusVersion) return;
        container.innerHTML = fields.map(field => {
            const state = slots.get(field.id)?.get(hour) ?? slotState.unknown;
            // Ô hiện tại đã qua giờ bắt đầu vẫn có thể trống tại quầy.
            const status = overdue.has(field.id) ? 'Quá giờ · Chưa trả sân'
                : hour < openHour || hour >= closeHour ? 'Ngoài giờ'
                : states[state === slotState.past ? slotState.free : state];
            return `<div><strong>${safe(field.name)}</strong>
                <span class="badge ${overdue.has(field.id) ? 'cancelled' : state === slotState.maintenance ? 'maintenance' : ''}">${status}</span></div>`;
        }).join('');
    }
    catch
    {
        if (version === statusVersion) container.textContent = 'Chưa tải được trạng thái sân. Hệ thống sẽ tự thử lại.';
    }
}

function showFields()
{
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
    if (live.fields) document.querySelector('#rateScope').textContent = 'Đơn giá mỗi giờ theo ngày và khung giờ.';
    if (live.services) document.querySelector('#serviceTitle').textContent = 'Danh mục dịch vụ';

    showFields();
    showServices();
    if (fields.length)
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
    if (!isManager || !fields.length) return;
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
    setupOrders(() => {
        showFieldStatus();
        if (location.hash === '#reports') showReport();
    });
    // Đồng bộ bảo trì và dịch vụ khi quay lại từ tab quản lý khác.
    document.addEventListener('visibilitychange', async () => {
        if (document.hidden || editor.open || document.querySelector('dialog[open]')) return;
        try
        {
            const [rows, catalog] = await Promise.all([api('/fields'), api('/services?includeInactive=true')]);
            if (document.querySelector('dialog[open]')) return;
            for (const field of fields)
            {
                const row = rows.find(item => item.id === field.id);
                if (row) Object.assign(field, row);
            }
            services.splice(0, services.length, ...catalog);
            showFields();
            showServices();
            if (location.hash === '#reports') showReport();
        }
        catch
        {
            document.querySelector('#fieldScope').textContent = 'Chưa làm mới được dữ liệu sân và dịch vụ.';
        }
    });
    document.querySelector('#addService').onclick = () => editService();
    document.querySelector('#dismiss').onclick = () => editor.close();
    rateForm.hidden = !fields.length;
    rateField.onchange = showRates;
    rateForm.onsubmit = saveRates;
    document.querySelector('#closeField').onclick = () => document.querySelector('#fieldEditor').close();
    setupReports();
    window.addEventListener('hashchange', showTab);
    setupCatalog();
    showTab();
}, function (order)
{
    refreshOrders(order);
    showFieldStatus();
    if (location.hash === '#reports') showReport();
});
