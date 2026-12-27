import { byId, api, getRole, isManager, readSession, saveSession, safe, addButton } from './common.js';
import {
    fields, services, bookings, live, initPage, loadFields, updateFields, getSchedule,
    vietnamNow, states, slotState, openHour, closeHour, hourStep, money, periods, dayTypes,
    dateKey, orderTime, orderStatus
} from './data.js';
import { initOrders, refreshOrders } from './orders.js';

// Sân bóng và dịch vụ
const rateField = byId('rateField');
const rateForm = byId('rateForm');
const editForm = byId('editForm');
const editor = byId('editor');
const fieldList = byId('fieldList');
const serviceList = byId('serviceList');
const fieldScope = byId('fieldScope');
const serviceStatus = byId('serviceStatus');

// Hai hộp thoại cùng kiểm tra trạng thái gửi, báo lỗi và đóng sau khi lưu.
function openEditor(dialog, form, save)
{
    const message = form.querySelector('[role="status"]');
    const submit = form.querySelector('.button');
    message.textContent = '';
    form.onsubmit = async event => {
        event.preventDefault();
        if (submit.disabled) return;
        submit.disabled = true;
        try
        {
            await save();
            dialog.close();
        }
        catch (error) { message.textContent = error.message; }
        finally { submit.disabled = false; }
    };
    dialog.showModal();
}

async function setMaintenance(field, button)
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
        fieldScope.textContent = maintenance
            ? 'Đang bảo trì ' + field.name + '. Các lịch đặt trước vẫn được giữ.'
            : 'Đã mở lại ' + field.name + '.';
        field.maintenance = maintenance;
        showFields();
    }
    catch (error)
    {
        fieldScope.textContent = error.message;
        button.disabled = false;
    }
}

function editField(field)
{
    if (!isManager || !live.fields || field?.id == null) return;
    const dialog = byId('fieldEditor');
    const form = byId('fieldForm');
    const inputs = form.elements;
    inputs.title.value = field.name || '';
    inputs.address.value = field.address || '';
    inputs.players.value = field.players || 7;

    openEditor(dialog, form, async () => {
        const data = { name: inputs.title.value.trim(), players: Number(inputs.players.value) };
        const result = await api('/fields/' + field.id, data, 'PATCH');
        await loadFields();
        showFields();
        fillFields(rateField);
        fillFields(reportField);
        showRates();
        fieldScope.textContent = result?.message || 'Cập nhật sân thành công.';
    });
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
    const label = field.maintenance ? 'Mở lại' : 'Bảo trì';
    const toggle = addButton(row, label, () => setMaintenance(field, toggle));
    toggle.disabled = !live.fields && field.originalMaintenance;
    if (live.fields) addButton(row, 'Sửa sân', () => editField(field));
    return row;
}

function serviceRow(service)
{
    const row = document.createElement('article');
    row.className = 'entry';
    const active = service.isActive !== false;
    const name = service.name + (active || !live.services ? '' : ' · Tạm ngừng');
    row.innerHTML = `<h3>${safe(name)}</h3><strong>${money(service.price)}</strong>`;
    addButton(row, 'Sửa', () => editService(service));
    if (live.services)
    {
        const label = active ? 'Tạm ngừng' : 'Mở lại';
        addButton(row, label, async () => {
            if (!confirm(label + ' dịch vụ ' + service.name + '?')) return;
            row.inert = true;
            try
            {
                await saveService(service, { isActive: !active });
                serviceStatus.textContent = service.name + (service.isActive ? ' đã mở lại.' : ' đã tạm ngừng.');
            }
            catch (error)
            {
                serviceStatus.textContent = error.status ? error.message : 'Chưa cập nhật được dịch vụ.';
                row.inert = false;
            }
        });
    }
    return row;
}

let statusVersion = 0;

async function showStatus()
{
    if (byId('orders').hidden) return;
    const version = ++statusVersion;
    const container = byId('fieldStatus');
    try
    {
        const now = vietnamNow();
        const hour = now.getHours() + (now.getMinutes() >= 30 ? 0.5 : 0);
        const { slots, overdue } = await getSchedule(now);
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

function initCatalog()
{
    fieldScope.textContent = live.fields
        ? 'Thay đổi trạng thái sân được gửi đến máy chủ.'
        : 'Sân theo bản xuất. Bảo trì chỉ áp dụng trong tab này và không khóa lịch trên máy chủ.';
    if (live.fields) byId('rateScope').textContent = 'Đơn giá mỗi giờ theo ngày và khung giờ.';
    if (live.services) byId('serviceTitle').textContent = 'Danh mục dịch vụ';

    showFields();
    showServices();
    fillFields(rateField);
    if (fields.length) showRates();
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
    showServices();
}

function editService(item)
{
    const inputs = editForm.elements;
    byId('editTitle').textContent = item ? 'Sửa dịch vụ' : 'Thêm dịch vụ';
    inputs.title.value = item ? item.name : '';
    inputs.price.value = item ? item.price : '';
    openEditor(editor, editForm, async () => {
        const name = inputs.title.value.trim();
        if (services.some(other => other !== item && other.name.toLowerCase() === name.toLowerCase()))
            throw new Error('Tên này đã được sử dụng.');
        await saveService(item, { name, price: Number(inputs.price.value) });
    });
}

// Bộ chọn sân dùng chung cho bảng giá và thống kê.
const reportField = byId('reportField');

function fillFields(select, rows = fields)
{
    const value = select.value;
    select.replaceChildren();
    if (select === reportField) select.add(new Option('Tất cả sân', ''));
    for (const row of rows)
        select.add(new Option(row.name ?? row.fieldName, row.id ?? row.fieldId));
    if (value && Array.from(select.options).some(option => option.value === value)) select.value = value;
}

// Mỗi sân có hai nhóm ngày, mỗi nhóm có ba đơn giá theo giờ.
function showRates()
{
    const field = fields.find(item => item.id === Number(rateField.value));
    if (!field) return;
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
    byId('priceInputs').innerHTML = html;
    byId('saved').textContent = '';
}

async function saveRates(event)
{
    event.preventDefault();
    if (!isManager || !fields.length) return;
    const field = fields.find(item => item.id === Number(rateField.value));
    const rates = Array.from(rateForm.querySelectorAll('input'), input => Number(input.value));
    const saved = byId('saved');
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

// Báo cáo doanh thu và công suất
const fromInput = byId('reportFrom');
const toInput = byId('reportTo');
const monthInput = byId('reportMonth');
const measure = byId('measure');
const reportSource = byId('reportSource');
let reportVersion = 0;
let lastReport;

function percent(used, capacity)
{
    if (!capacity) return '—';
    return (used / capacity).toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
}

function showTotals(summary)
{
    const cards = [
        ['Tổng lượt đặt', summary.totalBookings],
        ['Lượt tính vào công suất', summary.confirmedBookings],
        ['Đang tạm khóa', summary.tempLockedBookings],
        ['Đã hủy / Hết hạn', summary.cancelledBookings],
    ];
    const projected = summary.projectedRevenue ?? summary.totalRevenue;
    if (projected !== undefined) cards.unshift(['Doanh thu dự kiến', money(projected)]);
    if (summary.collectedRevenue !== undefined)
        cards.unshift(['Doanh thu thực thu', money(summary.collectedRevenue)]);

    byId('metrics').innerHTML = cards.map(([label, value]) =>
        `<div>${label}<strong>${safe(value)}</strong></div>`).join('');

    const used = summary.totalSlotsBooked;
    const capacity = summary.totalCapacitySlots;
    const fill = capacity ? Math.min(100, used * 100 / capacity) : 0;
    byId('ring').style.setProperty('--fill', fill + '%');
    byId('ring').querySelector('strong').textContent = percent(used, capacity);
    let note = capacity
        ? `${used / 2} / ${capacity / 2} giờ sân đã đặt (${used} / ${capacity} slot 30 phút)`
        : 'Không có giờ sân khả dụng.';
    if (summary.beforeOpeningSlots) note += ' Chỉ tính giờ hoạt động từ khi từng sân được tạo.';
    if (summary.maintenanceSlots) note += ' Đã trừ ' + summary.maintenanceSlots / 2 + ' giờ bảo trì.';
    byId('capacity').textContent = note;
}

function showBars()
{
    if (!lastReport) return;
    const { byField, range } = lastReport;
    const byAmount = measure.value !== 'usage';
    const revenue = field => measure.value === 'collectedRevenue'
        ? field.collectedRevenue
        : field.projectedRevenue ?? field.revenue;
    // Thực thu có thể âm nếu trong kỳ chỉ có giao dịch hoàn tiền.
    const maxRevenue = Math.max(1, ...byField.map(field => Math.abs(revenue(field) ?? 0)));
    const fullCapacity = range.days * (closeHour - openHour) / hourStep;
    byId('breakdown').innerHTML = byField.map((f) => {
        const perFieldCapacity = f.capacitySlots ?? fullCapacity;
        const used = Number(f.slotsBooked || 0);
        const pending = f.pendingBookings ? ` · ${f.pendingBookings} chờ xác nhận` : '';
        const rev = revenue(f);
        const usage = perFieldCapacity ? used / perFieldCapacity : 0;
        const ratio = byAmount ? Math.abs(rev ?? 0) / maxRevenue : usage;
        const value = byAmount ? (rev == null ? '—' : money(rev)) : percent(used, perFieldCapacity);
        return `
            <div class="bar-label">
                <strong>${safe(f.fieldName)}</strong>
                <b>${safe(value)}</b>
            </div>
            <div class="track${byAmount && rev < 0 ? ' negative' : ''}"><i style="width:${Math.min(100, Math.max(0, ratio * 100))}%"></i></div>
            <small>${used / 2} / ${perFieldCapacity / 2} giờ sân · ${f.confirmedBookings}/${f.totalBookings} lượt tính công suất${pending}</small>`;
    }).join('') || '<p>Chưa có dữ liệu sân trong khoảng thời gian đã chọn.</p>';
}

function showRecent(range, fieldId)
{
    const recent = byId('recent');
    if (!live.orders)
    {
        recent.innerHTML = '<p>Chưa tải được lịch đặt gần nhất. Hãy làm mới trang để thử lại.</p>';
        return;
    }
    const rows = bookings
        .filter((order) => {
            const inDate = order.date >= range.from && order.date <= range.to;
            const inField = !fieldId || Number(order.fieldId) === Number(fieldId);
            return inDate && inField;
        })
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
        .slice(0, 5);

    recent.innerHTML = rows.map((order) => `
        <div class="entry">
            <div>
                <strong>${safe(order.fieldName)}</strong>
                <p>${safe(orderTime(order))}</p>
            </div>
            <span class="badge">${safe(orderStatus(order))}</span>
            <b>${money(order.bill?.total || 0)}</b>
        </div>`).join('') || '<p>Chưa có đơn trong khoảng thời gian này.</p>';
}

function reportNote({ range, summary })
{
    const period = `Từ ${range.from} đến ${range.to} (giờ Việt Nam).`;
    const collected = summary.collectedRevenue === undefined
        ? 'Chưa có dữ liệu thực thu.'
        : `Thực thu theo ngày giao dịch gồm ${money(summary.deposits)} tiền cọc và ${money(summary.balances)} thu thêm, trừ ${money(summary.refunds)} đã hoàn.`;
    let projected = 'Dự kiến theo ngày chơi, gồm cả đơn chờ thanh toán.';
    if (summary.pendingBookings)
        projected += ` Đã tính ${summary.pendingBookings} đơn chờ xác nhận vào dự kiến, chưa tính vào công suất.`;
    const outstanding = summary.outstandingAmount === undefined ? '' : ` Còn phải thu ${money(summary.outstandingAmount)}.`;
    return `${period} ${collected}\n${projected}${outstanding}`;
}

async function showReport()
{
    const version = ++reportVersion;
    const from = fromInput.value;
    const to = toInput.value;
    const fieldId = reportField.value;
    byId('reports').classList.add('waiting');
    lastReport = null;
    if (!from || !to || from > to)
    {
        reportSource.textContent = !from || !to
            ? 'Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.'
            : 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.';
        return;
    }

    reportSource.textContent = 'Đang tải dữ liệu thống kê...';
    const params = new URLSearchParams({ from, to });
    if (fieldId) params.set('fieldId', fieldId);
    try
    {
        const data = await api('/owner/stats?' + params);
        if (version !== reportVersion) return;
        if (getRole(data) !== 'manager')
        {
            reportSource.textContent = 'Bạn không có quyền xem thống kê.';
            return;
        }
        lastReport = data;
        if (!fieldId && data.byField.length) fillFields(reportField, data.byField);
        reportSource.textContent = reportNote(data);
        showTotals(data.summary);
        showBars();
        showRecent(data.range, fieldId);
        byId('reports').classList.remove('waiting');
    }
    catch (error)
    {
        if (version !== reportVersion) return;
        reportSource.textContent = [401, 403].includes(error.status)
            ? 'Bạn không có quyền xem thống kê (401/403).'
            : error.message || 'Không thể kết nối máy chủ để tải thống kê.';
    }
}

function setRange(days)
{
    const end = vietnamNow();
    const start = new Date(end);
    start.setDate(end.getDate() - days + 1);
    monthInput.value = '';
    fromInput.value = dateKey(start);
    toInput.value = dateKey(end);
}

function initReports()
{
    setRange(7);
    fillFields(reportField);
    monthInput.onchange = () => {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(monthInput.value) || !monthInput.validity.valid) return;
        const [year, month] = monthInput.value.split('-').map(Number);
        fromInput.value = monthInput.value + '-01';
        toInput.value = dateKey(new Date(year, month, 0));
        showReport();
    };
    fromInput.onchange = toInput.onchange = () => {
        monthInput.value = '';
        showReport();
    };
    reportField.onchange = showReport;
    measure.onchange = showBars;
    for (const button of document.querySelectorAll('[data-range]'))
    {
        button.onclick = () => {
            setRange(Number(button.dataset.range));
            showReport();
        };
    }
}

// Đồng bộ danh mục khi trở về từ tab khác, giữ nguyên biểu mẫu đang nhập.
async function reloadCatalog()
{
    if (document.hidden || document.querySelector('dialog[open]')) return;
    try
    {
        const [rows, catalog] = await Promise.all([api('/fields'), api('/services?includeInactive=true')]);
        if (document.querySelector('dialog[open]')) return;
        updateFields(rows);
        services.splice(0, services.length, ...catalog);
        showFields();
        showServices();
        fillFields(rateField);
        fillFields(reportField);
    }
    catch { fieldScope.textContent = 'Chưa làm mới được dữ liệu sân và dịch vụ.'; }
}

function updateTab()
{
    if (location.hash === '#reports') showReport();
    else showStatus();
}

function initTabs(reloadOrders)
{
    const tabs = Array.from(document.querySelectorAll('.tabs a'));
    let timer;
    function openTab()
    {
        const selected = tabs.find(tab => tab.hash === location.hash) || tabs[0];
        for (const tab of tabs)
        {
            document.querySelector(tab.hash).hidden = tab !== selected;
            tab.classList.toggle('active', tab === selected);
        }
        const ordersOpen = selected.hash === '#orders';
        if (timer && ordersOpen && live.orders) reloadOrders();
        else updateTab();
        clearInterval(timer);
        timer = setInterval(reloadOrders, ordersOpen ? 5000 : 30000);
        window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', openTab);
    openTab();
}

initPage(function initAdmin()
{
    byId('addService').onclick = () => editService();
    byId('dismiss').onclick = () => editor.close();
    byId('closeField').onclick = () => byId('fieldEditor').close();
    rateForm.hidden = !fields.length;
    rateField.onchange = showRates;
    rateForm.onsubmit = saveRates;
    document.addEventListener('visibilitychange', reloadCatalog);

    initCatalog();
    initReports();
    const reloadOrders = initOrders(updateTab);
    initTabs(reloadOrders);
}, refreshOrders);
