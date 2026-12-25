// Mọi trang con đều nằm trong pages/, riêng trang chủ ở thư mục gốc.
export const page = document.body.dataset.page;
export const root = page === 'home' ? '' : '../';
export const pages = root + 'pages/';
export let currentUser = null;
export let isManager = false;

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

export function clearSession()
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

    const response = await fetch(getApiBase() + path, {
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

export function getApiBase()
{
    if (window.VNUA_API_BASE)
    {
        return String(window.VNUA_API_BASE).replace(/\/+$/, '');
    }

    if (location.port === '5500' || location.port === '64444')
    {
        return `${location.protocol}//${location.hostname}:3000/api`;
    }

    if (location.protocol === 'http:' || location.protocol === 'https:')
    {
        return '/api';
    }

    return 'http://localhost:3000/api';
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

    const active = document.querySelector('[data-link="' + page + '"]');
    if (active)
    {
        active.setAttribute('aria-current', 'page');
    }
}

function setupMenu()
{
    // Trên màn hình nhỏ, đưa các liên kết tài khoản vào menu thu gọn.
    const menu = document.querySelector('#menu');
    const toggle = document.querySelector('#toggle');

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

    menu.onclick = function ()
    {
        if (menu.classList.contains('open'))
        {
            toggle.click();
        }
    };
}

export function showLoadError()
{
    document.querySelector('main').innerHTML = `
        <section class="content stack">
            <h1>Không tải được dữ liệu</h1>
            <p role="alert">Vui lòng kiểm tra kết nối và thử lại.</p>
            <a class="link" href="">Tải lại trang</a>
        </section>`;
}

async function restoreSession()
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
                showLoadError();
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
    setupMenu();
    for (const button of document.querySelectorAll('[data-logout]')) button.onclick = logout;
    main.hidden = false;
    return true;
}

export const sessionReady = restoreSession();

// Đọc lại dữ liệu khi quay về trang cũ bằng nút Back của trình duyệt.
window.addEventListener('pageshow', function (event)
{
    if (event.persisted)
    {
        location.reload();
    }
});
