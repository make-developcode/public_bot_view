import { apiFetch } from './api-clients.js';

const PATHS = {
    services: '/api/nails/admin/services',
    bookings: '/api/nails/admin/bookings'
};

let ctx = null;
let container = null;

export async function render(containerEl, context) {
    container = containerEl;
    ctx = context;

    container.innerHTML = `
        <div class="nav">
            <button id="nails-tab-services" class="active">Услуги</button>
            <button id="nails-tab-bookings">Записи</button>
        </div>

        <div id="nails-services-section">
            <div class="form-section">
                <h3>Добавить услугу</h3>
                <div class="flex-row">
                    <input type="text" id="nails-srv-name" placeholder="Название">
                    <input type="text" id="nails-srv-price" placeholder="Цена">
                    <input type="number" id="nails-srv-duration" placeholder="Минут" value="60">
                    <button id="nails-add-btn">Добавить</button>
                </div>
                <div id="nails-service-msg" class="hidden"></div>
            </div>
            <h3>Список услуг</h3>
            <table id="nails-services-table">
                <thead><tr><th>ID</th><th>Название</th><th>Цена</th><th>Длительность</th><th>Действия</th></tr></thead>
                <tbody></tbody>
            </table>
        </div>

        <div id="nails-bookings-section" class="hidden">
            <h3>Все записи</h3>
            <table id="nails-bookings-table">
                <thead><tr><th>ID</th><th>Клиент</th><th>Телефон</th><th>Услуга</th><th>Дата</th><th>Статус</th><th>Действия</th></tr></thead>
                <tbody></tbody>
            </table>
        </div>
    `;

    const tabServices = document.getElementById('nails-tab-services');
    const tabBookings = document.getElementById('nails-tab-bookings');
    const sectionServices = document.getElementById('nails-services-section');
    const sectionBookings = document.getElementById('nails-bookings-section');
    const addBtn = document.getElementById('nails-add-btn');

    tabServices.addEventListener('click', () => switchTab('services'));
    tabBookings.addEventListener('click', () => switchTab('bookings'));
    addBtn.addEventListener('click', onAddService);

    function switchTab(tab) {
        if (tab === 'services') {
            tabServices.classList.add('active');
            tabBookings.classList.remove('active');
            sectionServices.classList.remove('hidden');
            sectionBookings.classList.add('hidden');
            loadServices();
        } else {
            tabBookings.classList.add('active');
            tabServices.classList.remove('active');
            sectionBookings.classList.remove('hidden');
            sectionServices.classList.add('hidden');
            loadBookings();
        }
    }

    function withGroup(path) {
        if (ctx.role === 'superadmin' && ctx.vk_group_id) {
            return `${path}?vk_group_id=${ctx.vk_group_id}`;
        }
        return path;
    }

    // --- Услуги ---
    async function loadServices() {
        try {
            const resp = await apiFetch(withGroup(PATHS.services), {
                headers: { 'Authorization': `Bearer ${ctx.token}` }
            });
            if (!resp.ok) throw new Error('Ошибка загрузки');
            const services = await resp.json();
            renderServices(services);
        } catch (e) {
            console.error(e);
        }
    }

    function renderServices(services) {
        const tbody = container.querySelector('#nails-services-table tbody');
        tbody.innerHTML = '';
        services.forEach(s => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${s.id}</td>
                <td><input type="text" value="${escapeHtml(s.name)}" data-id="${s.id}" data-field="name" class="nails-srv-edit-field"></td>
                <td><input type="text" value="${escapeHtml(s.price)}" data-id="${s.id}" data-field="price" class="nails-srv-edit-field"></td>
                <td><input type="number" value="${s.duration_minutes}" data-id="${s.id}" data-field="duration_minutes" class="nails-srv-edit-field"></td>
                <td>
                    <button class="btn-small nails-save-btn" data-id="${s.id}">Сохранить</button>
                    <button class="btn-small nails-delete-btn" data-id="${s.id}" style="background:#c62828;">Удалить</button>
                </td>
            `;
            tbody.appendChild(row);
        });

        tbody.querySelectorAll('.nails-save-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.id;
                const fields = container.querySelectorAll(`.nails-srv-edit-field[data-id="${id}"]`);
                const data = {};
                fields.forEach(f => {
                    data[f.dataset.field] = f.dataset.field === 'duration_minutes'
                        ? parseInt(f.value)
                        : f.value;
                });
                await updateService(id, data);
            });
        });

        tbody.querySelectorAll('.nails-delete-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.id;
                if (confirm('Удалить услугу?')) await deleteService(id);
            });
        });
    }

    async function onAddService() {
        const name = container.querySelector('#nails-srv-name').value.trim();
        const price = container.querySelector('#nails-srv-price').value.trim();
        const duration = parseInt(container.querySelector('#nails-srv-duration').value) || 60;
        if (!name || !price) {
            showServiceMessage('Заполните название и цену', true);
            return;
        }
        try {
            const resp = await apiFetch(withGroup(PATHS.services), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${ctx.token}`
                },
                body: JSON.stringify({ name, price, duration_minutes: duration })
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.detail || 'Ошибка');
            }
            showServiceMessage('Услуга добавлена');
            container.querySelector('#nails-srv-name').value = '';
            container.querySelector('#nails-srv-price').value = '';
            container.querySelector('#nails-srv-duration').value = '60';
            loadServices();
        } catch (e) {
            showServiceMessage(e.message, true);
        }
    }

    async function updateService(id, data) {
        try {
            const resp = await apiFetch(`${PATHS.services}/${id}`, {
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
            showServiceMessage('Услуга обновлена');
            loadServices();
        } catch (e) {
            showServiceMessage(e.message, true);
        }
    }

    async function deleteService(id) {
        try {
            const resp = await apiFetch(`${PATHS.services}/${id}`, {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${ctx.token}` }
            });
            if (!resp.ok) {
                const err = await resp.json();
                throw new Error(err.detail || 'Ошибка');
            }
            showServiceMessage('Услуга удалена');
            loadServices();
        } catch (e) {
            showServiceMessage(e.message, true);
        }
    }

    function showServiceMessage(msg, isError = false) {
        const el = container.querySelector('#nails-service-msg');
        el.textContent = msg;
        el.className = isError ? 'error' : 'success';
        el.classList.remove('hidden');
        setTimeout(() => el.classList.add('hidden'), 3000);
    }

    // --- Записи ---
    async function loadBookings() {
        try {
            const resp = await apiFetch(withGroup(PATHS.bookings), {
                headers: { 'Authorization': `Bearer ${ctx.token}` }
            });
            if (!resp.ok) throw new Error('Ошибка загрузки');
            const bookings = await resp.json();
            renderBookings(bookings);
        } catch (e) {
            console.error(e);
        }
    }

    function renderBookings(bookings) {
        const tbody = container.querySelector('#nails-bookings-table tbody');
        tbody.innerHTML = '';
        bookings.forEach(b => {
            const serviceName = b.nails_services ? b.nails_services.name : `ID ${b.service_id}`;
            const dateStr = b.booking_datetime
                ? new Date(b.booking_datetime).toLocaleString('ru-RU')
                : '—';
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${b.id}</td>
                <td>${escapeHtml(b.customer_name || '—')}</td>
                <td>${escapeHtml(b.customer_phone || '—')}</td>
                <td>${escapeHtml(serviceName)}</td>
                <td>${escapeHtml(dateStr)}</td>
                <td>
                    <select data-id="${b.id}" class="nails-status-select">
                        <option value="new" ${b.status === 'new' ? 'selected' : ''}>Новая</option>
                        <option value="confirmed" ${b.status === 'confirmed' ? 'selected' : ''}>Подтверждена</option>
                        <option value="completed" ${b.status === 'completed' ? 'selected' : ''}>Выполнена</option>
                        <option value="cancelled" ${b.status === 'cancelled' ? 'selected' : ''}>Отменена</option>
                    </select>
                </td>
                <td>
                    <button class="btn-small nails-update-status-btn" data-id="${b.id}">Обновить</button>
                </td>
            `;
            tbody.appendChild(row);
        });

        tbody.querySelectorAll('.nails-update-status-btn').forEach(btn => {
            btn.addEventListener('click', async (e) => {
                const id = e.target.dataset.id;
                const select = tbody.querySelector(`.nails-status-select[data-id="${id}"]`);
                await updateBookingStatus(id, select.value);
            });
        });
    }

    async function updateBookingStatus(bookingId, status) {
        try {
            const resp = await apiFetch(`${PATHS.bookings}/${bookingId}`, {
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
            loadBookings();
        } catch (e) {
            alert('Ошибка обновления статуса: ' + e.message);
        }
    }

    switchTab('services');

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