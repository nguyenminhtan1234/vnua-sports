// Mọi trang con đều nằm trong pages/, riêng trang chủ ở thư mục gốc.
export const page = document.body.dataset.page;
export const root = page === 'home' ? '' : '../';
export const pages = root + 'pages/';
export let currentUser = null;
export let isManager = false;

export function byId(id)
{
    return document.getElementById(id);
}

export function addButton(parent, label, action, style = 'outline')
{
    const button = document.createElement('button');
    button.type = 'button';
    button.className = style;
    button.textContent = label;
    button.onclick = action;
    parent.append(button);
    return button;
}

// Dùng mã vai trò từ API, chỉ cho phép hai vai trò của giao diện.
export function getRole(user)
{
    const role = user?.role?.toUpperCase();
    if (role === 'OWNER') return 'manager';
    if (role === 'CUSTOMER') return 'customer';
    return null;
}

// Bỏ trạng thái bản demo cũ. Không dùng vai trò hoặc đơn do trình duyệt tự tạo.
for (const key of ['vnuaRole', 'vnuaUser', 'vnuaFields', 'vnuaServices', 'vnuaBookings', 'vnuaContact'])
{
    sessionStorage.removeItem(key);
}

const sessionKeys = [
    'vnuaToken', 'vnuaDraft', 'vnuaReceipts', 'vnuaReferenceServices',
    'vnuaReferenceRates', 'vnuaMaintenance'
];

function clearSession()
{
    for (const key of sessionKeys) sessionStorage.removeItem(key);
}

export function readSession(key, fallback = null)
{
    try
    {
        return JSON.parse(sessionStorage.getItem(key)) ?? fallback;
    }
    catch
    {
        // Một mục cũ bị lỗi không được làm hỏng cả trang.
        sessionStorage.removeItem(key);
        return fallback;
    }
}

export function saveSession(key, value)
{
    sessionStorage.setItem(key, JSON.stringify(value));
}

function logout()
{
    clearSession();
    location.replace(root + 'index.html');
}

function loginUrl()
{
    const url = new URL(pages + 'auth.html', location.href);
    url.searchParams.set('next', page);
    url.searchParams.set('query', location.search);
    url.hash = 'login';
    return url.href;
}

// Chỉ dùng dữ liệu trong phiên khi API chưa được triển khai (404).
export async function optionalApi(path)
{
    try { return await api(path); }
    catch (error)
    {
        if (error.status === 404) return null;
        throw error;
    }
}

export async function api(path, body, method = body ? 'POST' : 'GET')
{
    const headers = {};
    const token = sessionStorage.getItem('vnuaToken');
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';

    const response = await fetch(apiBase() + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store'
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.success || !result.data)
    {
        const error = new Error(result?.message || 'Không nhận được dữ liệu từ máy chủ.');
        error.status = response.status;
        error.errors = result?.errors;
        if (response.status === 401 && path !== '/auth/login' && path !== '/auth/me')
        {
            clearSession();
            location.replace(loginUrl());
        }
        throw error;
    }
    return result.data;
}

// Hiển thị tên và thông tin do người dùng nhập dưới dạng văn bản.
export function safe(value)
{
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function apiBase()
{
    if (window.VNUA_API_BASE) return String(window.VNUA_API_BASE).replace(/\/+$/, '');
    if (['5500', '64444'].includes(location.port)) return location.protocol + '//' + location.hostname + ':3000/api';
    return location.protocol.startsWith('http') ? '/api' : 'http://localhost:3000/api';
}

function showLayout()
{
    const logo = `
        <a class="logo" href="${root}index.html" aria-label="VNUA Sports - Trang chủ">
            <span class="mark"></span>
            <span>VNUA <b>SPORTS</b></span>
        </a>`;

    const accountLink = isManager
        ? `<a data-link="admin" href="${pages}admin.html">Quản lý sân</a>`
        : `<a data-link="my-bookings" href="${pages}my-bookings.html">Lịch đặt của tôi</a>`;

    document.querySelector('header').innerHTML = `
        <div class="wrap top">
            ${logo}
            <nav id="menu" aria-label="Điều hướng chính">
                <a data-link="home" href="${root}index.html#fields">Khám phá sân</a>
                <a data-link="schedule" href="${pages}schedule.html">Lịch sân</a>
                ${accountLink}
                <a data-link="rules" href="${pages}rules.html">Quy định sử dụng</a>
                <a data-link="support" href="${pages}support.html">Hỗ trợ</a>
            </nav>
            <div class="actions">
                ${currentUser
                    ? `<button type="button" class="account" data-logout>Đăng xuất</button>`
                    : `<a class="account" href="${pages}auth.html#register">Đăng ký</a>
                       <a class="account" href="${pages}auth.html#login">Đăng nhập</a>`}
                <a class="button dark" href="${pages}schedule.html">Đặt sân</a>
                <button id="toggle" aria-expanded="false" aria-controls="menu" aria-label="Menu">
                    ☰
                </button>
            </div>
        </div>`;

    document.querySelector('footer').innerHTML = `
        <div class="wrap bottom">
            <div>
                ${logo}
                <p>
                    Nền tảng đặt sân bóng dành cho sinh viên, giảng viên
                    và cộng đồng Học viện Nông nghiệp Việt Nam.
                </p>
            </div>
            <a href="${pages}auth.html#login">Giao diện quản lý</a>
            <small>© VNUA Sports. Học viện Nông nghiệp Việt Nam.</small>
        </div>`;

    document.querySelector('[data-link="' + page + '"]')?.setAttribute('aria-current', 'page');
}

function initMenu()
{
    // Trên màn hình nhỏ, đưa các liên kết tài khoản vào menu thu gọn.
    const menu = byId('menu');
    const toggle = byId('toggle');

    for (const link of document.querySelectorAll('.account'))
    {
        menu.append(link.cloneNode(true));
    }

    toggle.onclick = function ()
    {
        const open = menu.classList.toggle('open');
        toggle.setAttribute('aria-expanded', open);
        toggle.textContent = open ? '✕' : '☰';
    };

    menu.onclick = () => {
        if (menu.classList.contains('open')) toggle.click();
    };
}

export function showError()
{
    document.querySelector('main').innerHTML = `
        <section class="content stack">
            <h1>Không tải được dữ liệu</h1>
            <p role="alert">Vui lòng kiểm tra kết nối và thử lại.</p>
            <a class="link" href="">Tải lại trang</a>
        </section>`;
}

async function loadUser()
{
    const protectedPage = ['admin', 'my-bookings', 'booking', 'payment'].includes(page);
    const main = document.querySelector('main');
    if (protectedPage) main.hidden = true;

    if (sessionStorage.getItem('vnuaToken'))
    {
        try
        {
            const user = await api('/auth/me');
            const role = getRole(user);
            if (role)
            {
                currentUser = user;
                isManager = role === 'manager';
            }
            else
            {
                clearSession();
            }
        }
        catch (error)
        {
            if (error.status === 401) clearSession();
            else if (protectedPage)
            {
                showError();
                main.hidden = false;
                return false;
            }
        }
    }
    if (protectedPage && !currentUser)
    {
        location.replace(loginUrl());
        return false;
    }
    if (page === 'admin' && !isManager)
    {
        location.replace('my-bookings.html');
        return false;
    }

    showLayout();
    initMenu();
    for (const button of document.querySelectorAll('[data-logout]')) button.onclick = logout;
    main.hidden = false;
    return true;
}

// Đăng ký và đăng nhập dùng cùng một biểu mẫu.
function initAuth()
{
    const form = byId('account');
    const password = form.querySelector('[type="password"]');
    const message = document.querySelector('[role="status"]');
    let register;

    function showForm()
    {
        register = location.hash === '#register';
        const step = register ? 'register' : 'login';
        for (const item of document.querySelectorAll('[data-step]'))
        {
            item.hidden = item.dataset.step !== step;
        }
        document.title = (register ? 'Đăng ký' : 'Đăng nhập') + ' | VNUA Sports';
        byId('name').disabled = byId('phone').disabled = !register;
        password.minLength = register ? 6 : 1;
        password.autocomplete = register ? 'new-password' : 'current-password';
        password.placeholder = register ? 'Tạo mật khẩu' : 'Nhập mật khẩu';
        password.value = '';
        message.hidden = true;
        window.scrollTo(0, 0);
    }

    form.onsubmit = async event => {
        event.preventDefault();
        const email = form.querySelector('[type="email"]').value.trim();
        const body = { email, password: password.value };
        if (register)
        {
            body.name = byId('name').value.trim();
            body.phone = byId('phone').value.trim();
        }
        message.hidden = false;
        message.textContent = register ? 'Đang tạo tài khoản...' : 'Đang đăng nhập...';
        const buttons = form.querySelectorAll('button');
        for (const button of buttons) button.disabled = true;
        try
        {
            const { accessToken, user } = await api(register ? '/auth/register' : '/auth/login', body);
            const role = getRole(user);
            if (!accessToken || !role) throw new Error('Tài khoản này không được hỗ trợ.');
            clearSession();
            sessionStorage.setItem('vnuaToken', accessToken);
            afterLogin(role);
        }
        catch (error)
        {
            message.textContent = error instanceof TypeError ? 'Không thể kết nối máy chủ. Vui lòng thử lại.' : error.message;
            password.value = '';
        }
        finally
        {
            for (const button of buttons) button.disabled = false;
        }
    };
    window.addEventListener('hashchange', showForm);
    showForm();
}

function afterLogin(role)
{
    const query = new URLSearchParams(location.search);
    const next = query.get('next');
    if (['booking', 'payment', 'my-bookings'].includes(next))
    {
        const url = new URL(next + '.html', location.href);
        url.search = query.get('query') || '';
        location.replace(url.href);
        return;
    }
    location.replace(role === 'manager' ? 'admin.html' : 'my-bookings.html');
}

export const sessionReady = loadUser();
if (page === 'auth') initAuth();

// Đọc lại dữ liệu khi quay về trang cũ bằng nút Back.
window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload();
});
