const account = document.querySelector('#account');
const password = account.querySelector('input[type="password"]');
const message = document.querySelector('[role="status"]');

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

// Chỉ kiểm tra trên giao diện, không gửi hay lưu mật khẩu.
account.onsubmit = function (event)
{
    event.preventDefault();
    message.hidden = false;
    message.textContent = 'Biểu mẫu hợp lệ. Bản demo chưa kết nối hệ thống tài khoản.';
    password.value = '';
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
