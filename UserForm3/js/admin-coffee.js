import { apiFetch } from './api-clients.js';

const PATHS = {
    products: '/api/coffee/admin/products',
    orders:   '/api/coffee/admin/orders'
};

let ctx = null;
let container = null;

export async function render(containerEl, context) {
    container = containerEl;
    ctx = context;

    container.innerHTML = `
        <div class="nav">
            <button id="coffee-tab-products" class="active">Товары</button>
            <button id="coffee-tab-orders">Заказы</button>
        </div>

        <div id="coffee-products-section">
            <div class="form-section">
                <h3>Добавить товар</h3>
                <div class="flex-row">
                    <input type="text" id="coffee-prod-name" placeholder="Название">
                    <input type="text" id="coffee-prod-price" placeholder="Цена">
                    <input type="text" id="coffee-prod-stock" placeholder="Наличие">
                    <button id="coffee-add-btn">Добавить</button>
                </div>
                <div id="coffee-product-msg" class="hidden"></div>
            </div>
            <h3>Список товаров</h3>
            <table id="coffee-products-table">
                <thead><tr><th>ID</th><th>Название</th><th>Цена</th><th>Наличие</th><th>Действия</th></tr></thead>
                <tbody></tbody>
            </table>
        </div>

        <div id="coffee-orders-section" class="hidden">
            <h3>Все заказы</h3>
            <table id="coffee-orders-table">
                <thead><tr><th>ID</th><th>Клиент</th><th>Email</th><th>Товар</th><th>Кол-во</th><th>Статус</th><th>Действия</th></tr></thead>
                <tbody></tbody>
            </table>
        </div>
    `;

    // --- DOM ---
    const tabProducts = document.getElementById('coffee-tab-products');
    const tabOrders = document.getElementById('coffee-tab-orders');
    const sectionProducts = document.getElementById('coffee-products-section');
    const sectionOrders = document.getElementById('coffee-orders-section');
    const addBtn = document.getElementById('coffee-add-btn');

    // --- События ---
    tabProducts.addEventListener('click', () => switchTab('products'));
    tabOrders.addEventListener('click', () => switchTab('orders'));
    addBtn.addEventListener('click', onAddProduct);

    // --- Навигация ---
    function switchTab(tab) {
        if (tab === 'products') {
            tabProducts.classList.add('active');
            tabOrders.classList.remove('active');
            sectionProducts.classList.remove('hidden');
            sectionOrders.classList.add('hidden');
            loadProducts();
        } else {
            tabOrders.classList.add('active');
            tabProducts.classList.remove('active');
            sectionOrders.classList.remove('hidden');
            sectionProducts.classList.add('hidden');
            loadOrders();
        }
    }

    // --- Хелпер: добавить vk_group_id, если superadmin выбрал группу ---
    function withGroup(path) {
        if (ctx.role === 'superadmin' && ctx.vk_group_id) {
            return `${path}?vk_group_id=${ctx.vk_group_id}`;
        }
        return path;
    }

    // --- Товары ---
    async function loadProducts() {
        try {
            const resp = await apiFetch(withGroup(PATHS.products), {
                headers: { 'Authorization': `Bearer ${ctx.token}` }
            });
            if (!resp.ok) throw new Error('Ошибка загрузки');
            const products = await resp.json();
            renderProducts(products);
        } catch (e) {
            console.error(e);
        }
    }

    function renderProducts(products) {
        const tbody = container.querySelector('#coffee-products-table tbody');
        tbody.innerHTML = '';
        products.forEach(p => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${p.id}</td>
                <td><input type="text" value="${escapeHtml(p.name)}" data-id="${p.id}" data-field="name" class="coffee-edit-field"></td>
                <td><input type="text" value="${escapeHtml(p.price)}" data-id="${p.id}" data-field="price" class="coffee-edit-field"></td>
                <td><input type="text" value="${escapeHtml(p.stock)}" data-id="${p.id}" data-field="stock" class="coffee-edit-field"></td>
                <td>
                    <button class="btn-small coffee-save-btn" data-id="${p.id}">Сохранить</button>
                    <button class="btn-small coffee-delete-btn" data-id="${p.id}" style="background:#c62828;">Удалить</button>
                </td>
            `;
            tbody.appendChild(row);
        });

        tbody.querySelectorAll('.coffee-save-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.id;
                const fields = container.querySelectorAll(`.coffee-edit-field[data-id="${id}"]`);
                const data = {};
                fields.forEach(f => { data[f.dataset.field] = f.value; });
                await updateProduct(id, data);
            });
        });

        tbody.querySelectorAll('.coffee-delete-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.id;
                if (confirm('Удалить товар навсегда?')) await deleteProduct(id);
            });
        });
    }

    async function onAddProduct() {
        const name = container.querySelector('#coffee-prod-name').value.trim();
        const price = container.querySelector('#coffee-prod-price').value.trim();
        const stock = container.querySelector('#coffee-prod-stock').value.trim();
        if (!name || !price || !stock) {
            showProductMessage('Заполните все поля', true);
            return;
        }
        try {
            const resp = await apiFetch(withGroup(PATHS.products), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${ctx.token}`
                },
                body: JSON.stringify({ name, price, stock })
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.detail || 'Ошибка');
            }
            showProductMessage('Товар добавлен');
            container.querySelector('#coffee-prod-name').value = '';
            container.querySelector('#coffee-prod-price').value = '';
            container.querySelector('#coffee-prod-stock').value = '';
            loadProducts();
        } catch (e) {
            showProductMessage(e.message, true);
        }
    }

    async function updateProduct(id, data) {
        try {
            const resp = await apiFetch(`${PATHS.products}/${id}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${ctx.token}`
                },
                body: JSON.stringify(data)
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.detail || 'Ошибка');
            }
            showProductMessage('Товар обновлён');
            loadProducts();
        } catch (e) {
            showProductMessage(e.message, true);
        }
    }

    async function deleteProduct(id) {
        try {
            const resp = await apiFetch(`${PATHS.products}/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${ctx.token}` }
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.detail || 'Ошибка');
            }
            showProductMessage('Товар удалён');
            loadProducts();
        } catch (e) {
            showProductMessage(e.message, true);
        }
    }

    function showProductMessage(msg, isError = false) {
        const el = container.querySelector('#coffee-product-msg');
        el.textContent = msg;
        el.className = isError ? 'error' : 'success';
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), 3000);
    }

    // --- Заказы ---
    async function loadOrders() {
        try {
            const resp = await apiFetch(withGroup(PATHS.orders), {
                headers: { 'Authorization': `Bearer ${ctx.token}` }
            });
            if (!resp.ok) throw new Error('Ошибка загрузки');
            const orders = await resp.json();
            renderOrders(orders);
        } catch (e) {
            console.error(e);
        }
    }

    function renderOrders(orders) {
        const tbody = container.querySelector('#coffee-orders-table tbody');
        tbody.innerHTML = '';
        orders.forEach(order => {
            const productName = order.coffee_products
                ? order.coffee_products.name
                : `ID ${order.product_id}`;
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${order.id}</td>
                <td>${escapeHtml(order.customer_name || '—')}</td>
                <td>${escapeHtml(order.customer_email || '—')}</td>
                <td>${escapeHtml(productName)}</td>
                <td>${order.quantity}</td>
                <td>
                    <select data-id="${order.id}" class="coffee-status-select">
                        <option value="new" ${order.status === 'new' ? 'selected' : ''}>Новый</option>
                        <option value="confirmed" ${order.status === 'confirmed' ? 'selected' : ''}>Подтверждён</option>
                        <option value="completed" ${order.status === 'completed' ? 'selected' : ''}>Выполнен</option>
                        <option value="cancelled" ${order.status === 'cancelled' ? 'selected' : ''}>Отменён</option>
                    </select>
                </td>
                <td>
                    <button class="btn-small coffee-update-status-btn" data-id="${order.id}">Обновить</button>
                </td>
            `;
            tbody.appendChild(row);
        });

        tbody.querySelectorAll('.coffee-update-status-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.id;
                const select = tbody.querySelector(`.coffee-status-select[data-id="${id}"]`);
                await updateOrderStatus(id, select.value);
            });
        });
    }

    async function updateOrderStatus(orderId, status) {
        try {
            const resp = await apiFetch(`${PATHS.orders}/${orderId}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${ctx.token}`
                },
                body: JSON.stringify({ status })
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.detail || 'Ошибка');
            }
            loadOrders();
        } catch (e) {
            alert('Ошибка обновления статуса: ' + e.message);
        }
    }

    // --- Старт ---
    switchTab('products');

    return {
        destroy() {
            container.innerHTML = '';
        }
    };
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}