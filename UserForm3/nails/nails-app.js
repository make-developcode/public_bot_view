import { apiFetch, selectActiveServer, activeApiBase } from '../js/api-clients.js';

const API_PATHS = {
    userConnect: '/api/user',
    domainType: '/api/domain-type',
    services: '/api/nails/services',
    bookings: '/api/nails/bookings'
};

let vkGroupId = null;
// Для локальной отладки — временно захардкодить:
vkGroupId = 222222;

// ---------- Утилита: таймаут ----------
function withTimeout(promise, ms = 2500) {
    return Promise.race([
        promise,
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), ms)
        )
    ]);
}

// ---------- VK Bridge ----------
async function initVkApp() {
    if (!window.vkBridge || typeof window.vkBridge.send !== 'function') {
        console.warn('VK Bridge not available — offline-режим');
        return false;
    }
    try {
        await withTimeout(vkBridge.send('VKWebAppInit', {}));
        console.log('✅ VK App initialized');
        return true;
    } catch (err) {
        console.warn('⚠️ VK init timeout/ошибка:', err.message);
        return false;
    }
}

async function getLaunchParams() {
    if (!window.vkBridge) return null;
    try {
        const params = await withTimeout(vkBridge.send('VKWebAppGetLaunchParams'));
        if (params.vk_group_id) {
            vkGroupId = params.vk_group_id;
            console.log('✅ vk_group_id из VK:', vkGroupId);
        }
        return params;
    } catch (e) {
        console.warn('Не удалось получить launch params:', e.message);
        return null;
    }
}

async function getUserInfo() {
    try {
        const data = await withTimeout(vkBridge.send('VKWebAppGetUserInfo'));
        const firstName = data.first_name || 'Гость';
        document.getElementById('mainTitle').textContent = `Привет, ${firstName}!`;
        const nameInput = document.getElementById('name');
        if (nameInput) {
            nameInput.value = data.first_name + (data.last_name ? ' ' + data.last_name : '');
        }
        window.vkUser = data;
        return data;
    } catch (e) {
        console.warn('Не удалось получить данные пользователя:', e.message);
        document.getElementById('mainTitle').textContent = 'Запись на маникюр';
        return null;
    }
}

// ---------- Загрузка услуг ----------
async function loadServices() {
    try {
        let path = API_PATHS.services;
        if (vkGroupId) {
            path += `?vk_group_id=${vkGroupId}`;
        } else {
            console.warn('⚠️ vk_group_id не определён, услуги не загружены');
            return;
        }

        console.log('Запрос услуг:', `${activeApiBase}${path}`);
        const response = await apiFetch(path);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const services = await response.json();
        console.log('Услуги:', services);

        renderServicesTable(services);
        fillServicesSelect(services);
    } catch (err) {
        console.error('Ошибка загрузки услуг:', err);
    }
}

function renderServicesTable(services) {
    const tbody = document.getElementById('table-body');
    if (!tbody) return;
    tbody.innerHTML = '';
    services.forEach(s => {
        const row = `<tr>
            <td>${s.name}</td>
            <td>${s.price}</td>
            <td>${s.duration_minutes} мин</td>
        </tr>`;
        tbody.insertAdjacentHTML('beforeend', row);
    });
}

function fillServicesSelect(services) {
    const select = document.getElementById('service-select');
    if (!select) return;
    select.innerHTML = '<option value="">Выберите услугу</option>';
    services.forEach(s => {
        const option = document.createElement('option');
        option.value = s.id;
        option.textContent = `${s.name} — ${s.price}`;
        select.appendChild(option);
    });
}

// ---------- Отправка записи ----------
async function submitBooking(serviceId, userName, userPhone, bookingDatetime) {
    if (!vkGroupId) {
        throw new Error('Не удалось определить группу ВК.');
    }
    const response = await apiFetch(API_PATHS.bookings, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            service_id: serviceId,
            customer_name: userName,
            customer_phone: userPhone,
            booking_datetime: bookingDatetime,
            vk_group_id: vkGroupId
        })
    });
    if (!response.ok) {
        const error = await response.json();
        throw new Error(error.detail || 'Ошибка отправки');
    }
    return await response.json();
}

// ---------- Инициализация ----------
document.addEventListener('DOMContentLoaded', async () => {
    console.log('DOM готов, стартуем...');

    const initialized = await initVkApp();

    if (initialized) {
        await getLaunchParams();
        const userInfo = await getUserInfo();

        if (userInfo && vkGroupId) {
            const userData = {
                id: userInfo.id,
                first_name: userInfo.first_name,
                last_name: userInfo.last_name || "",
                photo_200: userInfo.photo_200 || "",
                photo_max_orig: userInfo.photo_max_orig || "",
                platform: 'vk',
                vk_group_id: vkGroupId
            };
            try {
                const response = await apiFetch(API_PATHS.userConnect, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(userData)
                });
                if (!response.ok) console.warn('Не удалось сохранить пользователя');
            } catch (e) {
                console.warn('Ошибка регистрации пользователя:', e.message);
            }
        }
    }

    await selectActiveServer();
    await loadServices();

    // ---------- Форма ----------
    const form = document.getElementById('bookingForm');
    const loader = document.getElementById('loader');
    const btn = form.querySelector('button[type="submit"]');

    const showLoader = () => {
        loader.classList.remove('hidden');
        btn.disabled = true;
        btn.textContent = 'Отправка...';
    };
    const hideLoader = () => {
        loader.classList.add('hidden');
        btn.disabled = false;
        btn.textContent = 'Записаться';
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = form.elements.name.value.trim();
        const phone = form.elements.phone.value.trim();
        const serviceSelect = document.getElementById('service-select');
        const serviceId = serviceSelect ? parseInt(serviceSelect.value) : null;
        const datetime = document.getElementById('booking-datetime').value;

        if (!serviceId) { alert('Выберите услугу'); return; }
        if (!name || !phone) { alert('Заполните имя и телефон'); return; }
        if (!datetime) { alert('Выберите дату и время'); return; }

        showLoader();
        try {
            await submitBooking(serviceId, name, phone, datetime);
            alert('Вы записаны! Мы свяжемся с вами для подтверждения.');
            form.reset();
        } catch (err) {
            alert('Ошибка: ' + err.message);
        } finally {
            hideLoader();
        }
    });
});