import { apiFetch, selectActiveServer } from './api-clients.js';

let authToken = localStorage.getItem('adminToken') || null;
let adminInfo = JSON.parse(localStorage.getItem('adminInfo') || 'null');
let currentModule = null;

// DOM
const loginPanel = document.getElementById('login-panel');
const adminPanel = document.getElementById('admin-panel');
const loginInput = document.getElementById('login-input');
const passwordInput = document.getElementById('password-input');
const loginBtn = document.getElementById('login-btn');
const loginError = document.getElementById('login-error');
const logoutBtn = document.getElementById('logout-btn');
const groupNameEl = document.getElementById('group-name');
const groupSelector = document.getElementById('group-selector');
const moduleContainer = document.getElementById('module-content');

const ADMIN_PATHS = {
    login:       '/api/admin/login',
    me:          '/api/admin/me',
    communities: '/api/admin/communities'
};

// ============================================================
// Инициализация
// ============================================================
if (authToken && adminInfo) {
    checkTokenAndEnter();
} else {
    showLogin();
}

// ============================================================
// Логин
// ============================================================
loginBtn.addEventListener('click', async () => {
    const login = loginInput.value.trim();
    const password = passwordInput.value;
    if (!login || !password) {
        showLoginError('Введите логин и пароль');
        return;
    }
    try {
        const resp = await apiFetch(ADMIN_PATHS.login, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ login, password })
        });
        if (!resp.ok) {
            showLoginError('Неверный логин или пароль');
            return;
        }
        const data = await resp.json();
        authToken = data.token;
        adminInfo = data;
        localStorage.setItem('adminToken', authToken);
        localStorage.setItem('adminInfo', JSON.stringify(adminInfo));
        await enterAdminPanel();
    } catch (e) {
        showLoginError('Ошибка сети или сервер недоступен');
    }
});

logoutBtn.addEventListener('click', () => {
    if (currentModule && currentModule.destroy) currentModule.destroy();
    currentModule = null;
    authToken = null;
    adminInfo = null;
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminInfo');
    moduleContainer.innerHTML = '';
    loginInput.value = '';
    passwordInput.value = '';
    showLogin();
});

// ============================================================
// Проверка токена при загрузке
// ============================================================
async function checkTokenAndEnter() {
    try {
        const resp = await apiFetch(ADMIN_PATHS.me, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        if (resp.ok) {
            await enterAdminPanel();
        } else {
            clearSession();
            showLogin();
        }
    } catch {
        showLogin();
    }
}

function clearSession() {
    authToken = null;
    adminInfo = null;
    localStorage.removeItem('adminToken');
    localStorage.removeItem('adminInfo');
}

// ============================================================
// Вход в панель
// ============================================================
async function enterAdminPanel() {
    loginPanel.classList.add('hidden');
    adminPanel.classList.remove('hidden');

    groupNameEl.textContent = adminInfo.group_name
        || (adminInfo.role === 'superadmin' ? 'Суперадмин' : 'Админ');

    if (adminInfo.role === 'superadmin') {
        // superadmin: даём выбрать группу вручную
        await setupGroupSelector();
        moduleContainer.innerHTML = '<p>Выберите группу для управления.</p>';
    } else {
        // owner: селектор не нужен, грузим свой домен
        groupSelector.classList.add('hidden');
        await loadModule(adminInfo.domain_type, adminInfo.vk_group_id);
    }
}

// ============================================================
// Селектор групп (только для superadmin)
// ============================================================
async function setupGroupSelector() {
    try {
        const resp = await apiFetch(ADMIN_PATHS.communities, {
            headers: { 'Authorization': `Bearer ${authToken}` }
        });
        if (!resp.ok) throw new Error('Ошибка загрузки групп');
        const communities = await resp.json();

        groupSelector.innerHTML = '<option value="">— Выберите группу —</option>';
        communities.forEach(c => {
            const opt = document.createElement('option');
            opt.value = `${c.domain_type}:${c.vk_group_id}`;
            opt.textContent = `${c.name} (${c.domain_type})`;
            groupSelector.appendChild(opt);
        });
        groupSelector.classList.remove('hidden');
    } catch (e) {
        console.error(e);
        groupSelector.classList.add('hidden');
    }
}

groupSelector.addEventListener('change', async () => {
    const value = groupSelector.value;
    if (!value) {
        if (currentModule && currentModule.destroy) currentModule.destroy();
        currentModule = null;
        moduleContainer.innerHTML = '<p>Выберите группу для управления.</p>';
        return;
    }
    const [domain, groupId] = value.split(':');
    await loadModule(domain, parseInt(groupId));
});

// ============================================================
// Динамическая загрузка модуля
// ============================================================
async function loadModule(domainType, vkGroupId) {
    if (currentModule && currentModule.destroy) currentModule.destroy();
    moduleContainer.innerHTML = '';

    try {
        const module = await import(`./admin-${domainType}.js`);
        currentModule = module;
        await module.render(moduleContainer, {
            token: authToken,
            vk_group_id: vkGroupId,
            role: adminInfo.role
        });
    } catch (e) {
        console.error(`Не удалось загрузить модуль admin-${domainType}.js`, e);
        moduleContainer.innerHTML = `<p class="error">Модуль «${domainType}» не найден.</p>`;
    }
}

// ============================================================
// Утилиты
// ============================================================
function showLogin() {
    loginPanel.classList.remove('hidden');
    adminPanel.classList.add('hidden');
    groupSelector.classList.add('hidden');
}

function showLoginError(msg) {
    loginError.textContent = msg;
    loginError.classList.remove('hidden');
    setTimeout(() => loginError.classList.add('hidden'), 3000);
}