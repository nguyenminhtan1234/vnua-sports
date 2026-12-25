import { api, clearSession } from './common.js';

const account = document.querySelector('#account');
const nameInput = account.querySelector('#name');
const emailInput = account.querySelector('input[type="email"]');
const password = account.querySelector('input[type="password"]');
const message = document.querySelector('[role="status"]');
const query = new URLSearchParams(location.search);

// Phần sau dấu # xác định bước đăng nhập hoặc đăng ký.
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

function showAccount()
{
    const register = showStep(['login', 'register']) === 'register';

    // Bỏ qua kiểm tra họ tên khi đăng nhập và xóa mật khẩu khi đổi chế độ.
    nameInput.disabled = !register;
    password.minLength = register ? 6 : 1;
    password.autocomplete = register ? 'new-password' : 'current-password';
    password.placeholder = register ? 'Tạo mật khẩu' : 'Nhập mật khẩu';
    password.value = '';
    message.hidden = true;
}

function redirectAfterLogin(user)
{
    const next = query.get('next');
    if (['booking', 'payment', 'my-bookings'].includes(next))
    {
        const destination = new URL(next + '.html', location.href);
        destination.search = query.get('query') || '';
        location.replace(destination.href);
        return;
    }
    location.replace(user.role === 'CUSTOMER' ? 'my-bookings.html' : 'admin.html');
}

async function submitAccount(event)
{
    event.preventDefault();
    const register = !nameInput.disabled;
    const endpoint = register ? '/auth/register' : '/auth/login';
    const payload = { email: emailInput.value.trim(), password: password.value };
    if (register) payload.name = nameInput.value.trim();

    message.hidden = false;
    message.textContent = register ? 'Đang tạo tài khoản...' : 'Đang đăng nhập...';

    const buttons = account.querySelectorAll('button');
    for (const button of buttons) button.disabled = true;
    try
    {
        const { accessToken, user } = await api(endpoint, payload);
        if (!accessToken || !user?.role) throw new Error();
        clearSession();
        sessionStorage.setItem('vnuaToken', accessToken);
        redirectAfterLogin(user);
    }
    catch (error)
    {
        message.textContent = error.status ? error.message : 'Không thể kết nối máy chủ. Vui lòng thử lại.';
        password.value = '';
        for (const button of buttons) button.disabled = false;
    }
}

account.onsubmit = submitAccount;
window.addEventListener('hashchange', showAccount);
showAccount();
