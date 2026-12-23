// Mọi trang con đều nằm trong pages/, riêng trang chủ ở thư mục gốc.
const page = document.body.dataset.page;
const root = page === 'home' ? '' : '../';
const pages = root + 'pages/';
// Vai trò mẫu chỉ điều khiển giao diện. Quyền thực tế do máy chủ kiểm tra.
const role = sessionStorage.getItem('vnuaRole') || 'customer';
const isStaff = role === 'staff' || role === 'owner';

// Hiển thị tên và thông tin do người dùng nhập dưới dạng văn bản.
function safe(value)
{
    return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

// Dùng chung logo, đầu trang và chân trang để chỉ cần sửa ở một nơi.
function getApiBase()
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

window.VNUA_GET_API_BASE = getApiBase;

function showLayout()
{
    const logo = `
        <a class="logo" href="${root}index.html" aria-label="VNUA Sports - Trang chủ">
            <span class="mark"></span>
            <span>VNUA <b>SPORTS</b></span>
        </a>`;

    document.querySelector('header').innerHTML = `
        <div class="wrap top">
            ${logo}
            <nav id="menu" aria-label="Điều hướng chính">
                <a data-link="home" href="${root}index.html#fields">Khám phá sân</a>
                <a data-link="schedule" href="${pages}schedule.html">Lịch sân</a>
                ${isStaff
                    ? `<a data-link="admin" href="${pages}admin.html">Quản lý sân</a>`
                    : `<a data-link="my-bookings" href="${pages}my-bookings.html">Lịch đặt của tôi</a>`}
                <a data-link="rules" href="${pages}rules.html">Quy định sử dụng</a>
                <a data-link="support" href="${pages}support.html">Hỗ trợ</a>
            </nav>
            <div class="actions">
                ${sessionStorage.getItem('vnuaRole')
                    ? `<a class="account" href="${pages}auth.html#login">Đổi vai trò</a>`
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
            <a href="${pages}auth.html#login">Giao diện nhân viên và chủ sân</a>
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

/*
 * Trang tài khoản và thanh toán dùng phần sau dấu # để chọn màn hình.
 * Một khối có thể dùng chung cho nhiều bước, ví dụ data-step="cash success".
 */
function showStep(steps)
{
    const hash = location.hash.slice(1);
    const step = steps.includes(hash) ? hash : steps[0];
    for (const item of document.querySelectorAll('[data-step]'))
    {
        item.hidden = !item.dataset.step.split(' ').includes(step);
    }
    document.title = document.querySelector('h1:not([hidden])').textContent + ' | VNUA Sports';
    window.scrollTo(0, 0);
    return step;
}

showLayout();
setupMenu();

// Đọc lại dữ liệu khi quay về trang cũ bằng nút Back của trình duyệt.
window.addEventListener('pageshow', function (event)
{
    if (event.persisted)
    {
        location.reload();
    }
});
