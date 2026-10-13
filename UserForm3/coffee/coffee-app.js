/*
GET /api/products – возвращает _products_cache_sb (обновляя кэш).
POST /api/orders – принимает {product_id, user_name, user_email} и сохраняет в orders.
GET /api/admin/orders – требует админ-токен, возвращает список заказов.
PATCH /api/admin/orders/{id} – меняет статус.
POST /api/admin/products – добавление товара.
PUT /api/admin/products/{id} – обновление.
DELETE /api/admin/products/{id} – удаление.
*/
import { apiFetch, selectActiveServer, activeApiBase } from '../js/api-clients.js';

const API_PATHS = {
    userConnect: '/api/user',
    products:    '/api/coffee/products',
    orders:      '/api/coffee/orders'
};

// Объявляем переменную
let vkGroupId = null;
// Для локальной отладки — временно захардкодить:
vkGroupId = 111111;

// ---------- Утилита: таймаут для промисов ----------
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
        console.warn('VK Bridge not available — работаем в offline-режиме');
        return false;
    }
    try {
        await withTimeout(vkBridge.send('VKWebAppInit', {}));
        console.log('✅ VK App initialized');
        return true;
    } catch (err) {
        console.warn('⚠️ VK init timeout/ошибка (вне ВК это нормально):', err.message);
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
        if (nameInput && data.first_name) {
            nameInput.value = data.first_name + (data.last_name ? ' ' + data.last_name : '');
        }
        window.vkUser = data;
        return data;
    } catch (e) {
        console.warn('Не удалось получить данные пользователя:', e.message);
        document.getElementById('mainTitle').textContent = 'Добро пожаловать!';
        return null;
    }
}

// ---------- Загрузка товаров ----------
async function loadTableData() {
    try {
        let path = API_PATHS.products;
        if (vkGroupId) {
            path += `?vk_group_id=${vkGroupId}`;
        } else {
            console.warn('⚠️ vk_group_id не определён, товары не загрузятся');
            return;
        }
        console.log('Запрос к API:', `${activeApiBase}${path}`);
        const response = await apiFetch(path);
        console.log('Статус ответа:', response.status);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const products = await response.json();
        console.log('Данные от API:', products);

        const tbody = document.getElementById('table-body');
        if (!tbody) return;
        tbody.innerHTML = '';
        products.forEach(product => {
            const row = `<tr>
                <td>${product.name}</td>
                <td>${product.price}</td>
                <td>${product.stock}</td>
            </tr>`;
            tbody.insertAdjacentHTML('beforeend', row);
        });

        const productSelect = document.getElementById('product-select');
        if (productSelect) {
            productSelect.innerHTML = '<option value="">Выберите товар</option>';
            products.forEach(p => {
                const option = document.createElement('option');
                option.value = p.id;
                option.textContent = `${p.name} - ${p.price}`;
                productSelect.appendChild(option);
            });
        }
    } catch (err) {
        console.error('Ошибка загрузки товаров:', err);
    }
}

// ---------- Отправка заказа ----------
async function submitOrder(productId, userName, userEmail, quantity = 1) {
    if (!vkGroupId) {
        throw new Error('Не удалось определить группу ВК. Откройте приложение из сообщества.');
    }
    const response = await apiFetch(API_PATHS.orders, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            product_id: productId,
            user_name: userName,
            user_email: userEmail,
            quantity: quantity,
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
                if (!response.ok) {
                    console.warn('Не удалось сохранить пользователя');
                }
            } catch (e) {
                console.warn('Ошибка регистрации пользователя:', e.message);
            }
        }
    } else {
        document.getElementById('mainTitle').textContent = 'Добро пожаловать!';
    }

    await selectActiveServer();
    await loadTableData();

    // ---------- Форма ----------
    const form = document.getElementById('contactForm');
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
        btn.textContent = 'Отправить';
    };

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = form.elements.name.value.trim();
        const email = form.elements.email.value.trim();
        const productSelect = document.getElementById('product-select');
        const productId = productSelect ? parseInt(productSelect.value) : null;

        if (!productId) { alert('Выберите товар'); return; }
        if (!name || !email) { alert('Заполните имя и email'); return; }

        showLoader();
        try {
            await submitOrder(productId, name, email, 1);
            alert('Заказ успешно отправлен!');
            form.reset();
        } catch (err) {
            alert('Ошибка: ' + err.message);
        } finally {
            hideLoader();
        }
    });
});