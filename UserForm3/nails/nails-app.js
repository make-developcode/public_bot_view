import {
    apiFetch,
    selectActiveServer,
    activeApiBase,
    showMessage,
    showError,
    showSuccess,
    isValidPhone,
    formatPhoneInput
} from '../js/api-clients.js';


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

/**
 * Настраивает ограничения на поле выбора даты и времени.
 * - min: ближайший допустимый слот (сейчас + 1 час, округлённый вверх до 15 минут)
 * - max: 30 дней вперёд (горизонт записи)
 * Значения ставятся в атрибуты HTML, поэтому браузер сам блокирует недопустимый ввод.
 */
function setupDatetimeConstraints() {
    const input = document.getElementById('booking-datetime');
    if (!input) return;

    // Вспомогательная функция: формат "YYYY-MM-DDTHH:MM" из объекта Date
    const toLocalISO = (date) => {
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
             + `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };

    // Минимум — через час от текущего момента, округлено вверх до 15 минут
    const min = new Date(Date.now() + 60 * 60 * 1000);
    min.setMinutes(Math.ceil(min.getMinutes() / 15) * 15, 0, 0);
    input.min = toLocalISO(min);

    // Максимум — 30 дней вперёд
    const max = new Date();
    max.setDate(max.getDate() + 30);
    max.setHours(19, 0, 0, 0);   // до конца рабочего дня
    input.max = toLocalISO(max);
}

/**
 * Проверяет, попадает ли выбранное время в рабочие часы.
 * Возвращает null, если всё в порядке, иначе — текст ошибки.
 */
function validateBookingTime(value) {
    if (!value) return 'Выберите дату и время';

    const dt = new Date(value);
    if (isNaN(dt.getTime())) return 'Некорректная дата';

    const hour = dt.getHours();
    if (hour < 10 || hour >= 19) {
        return 'Запись возможна только с 10:00 до 19:00';
    }

    if (dt.getTime() < Date.now() + 60 * 60 * 1000) {
        return 'Запись возможна не раньше, чем за час';
    }

    return null;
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
    setupDatetimeConstraints();

    // ---------- Форма ----------
    const form = document.getElementById('bookingForm');
    const loader = document.getElementById('loader');
    const btn = form.querySelector('button[type="submit"]');

    const phoneInput = document.getElementById('phone');
    if (phoneInput) {
        phoneInput.addEventListener('input', () => formatPhoneInput(phoneInput));
        // При фокусе, если поле пустое — сразу подставляем "+7 ("
        phoneInput.addEventListener('focus', () => {
            if (!phoneInput.value) phoneInput.value = '+7 (';
        });
    }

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

        if (!serviceId) { await showError('Выберите услугу'); return; }
        if (!name) { await showError('Укажите имя'); return; }
        if (!phone) { await showError('Укажите телефон'); return; }

        // Проверка формата телефона
        if (!isValidPhone(phone)) {
            await showError('Введите телефон полностью: +7 (999) 123-45-67');
            return;
        }

        // Проверка даты (по времени суток и в прошлом/будущем)
        const timeError = validateBookingTime(datetime);
        if (timeError) { await showError(timeError); return; }

        showLoader();
        try {
            await submitBooking(serviceId, name, phone, datetime);
            await showSuccess('Вы записаны! Мы свяжемся с вами для подтверждения.');
            form.reset();
        } catch (err) {
            await showError('Ошибка: ' + err.message);
        } finally {
            hideLoader();
        }
    });
});