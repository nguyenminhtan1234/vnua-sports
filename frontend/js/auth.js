const account = document.querySelector('#account');
const nameInput = account.querySelector('#name');
const emailInput = account.querySelector('input[type="email"]');
const password = account.querySelector('input[type="password"]');
const message = document.querySelector('[role="status"]');
const API_BASE = window.VNUA_API_BASE || 'http://localhost:3000/api';

function showAccount()
{
    const register = showStep(['login', 'register']) === 'register';

    // Bỏ qua kiểm tra họ tên khi đăng nhập và xóa mật khẩu khi đổi chế độ.
    account.querySelector('#name').disabled = !register;
    password.autocomplete = register ? 'new-password' : 'current-password';
    password.placeholder = register ? 'Tạo mật khẩu' : 'Nhập mật khẩu';
    password.value = '';
    message.hidden = true;
}

account.onsubmit = async function (event)
{
    event.preventDefault();
    const register = showStep(['login', 'register']) === 'register';
    const endpoint = register ? '/auth/register' : '/auth/login';
    const payload = register
        ? {
              name: nameInput.value.trim(),
              email: emailInput.value.trim(),
              password: password.value,
          }
        : {
              email: emailInput.value.trim(),
              password: password.value,
          };

    message.hidden = false;
    message.textContent = register ? 'Đang tạo tài khoản...' : 'Đang đăng nhập...';

    try
    {
        const response = await fetch(`${API_BASE}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const result = await response.json().catch(() => ({}));

        if (!response.ok || !result?.data?.accessToken)
        {
            message.textContent = result?.message || 'Đăng nhập hoặc đăng ký thất bại.';
            password.value = '';
            return;
        }

        const { accessToken, user } = result.data;
        const normalizedRole = String(user.role || 'CUSTOMER').toLowerCase();
        sessionStorage.setItem('vnuaToken', accessToken);
        sessionStorage.setItem('vnuaUser', JSON.stringify(user));
        sessionStorage.setItem('vnuaRole', normalizedRole);

        location.href = normalizedRole === 'customer' ? 'my-bookings.html' : 'admin.html';
    }
    catch
    {
        message.textContent = 'Không thể kết nối máy chủ. Vui lòng thử lại.';
        password.value = '';
    }
};

// Các nút xem thử tách biệt với biểu mẫu đăng nhập thật.
for (const button of document.querySelectorAll('[data-role]'))
{
    button.onclick = function ()
    {
        const choice = button.dataset.role;
        sessionStorage.setItem('vnuaRole', choice);
        location.href = choice === 'customer' ? 'my-bookings.html' : 'admin.html';
    };
}

window.addEventListener('hashchange', showAccount);
showAccount();
