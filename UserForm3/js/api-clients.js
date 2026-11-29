// ============================================================
// Клиент API с автовыбором активного сервера
// ============================================================

const API_SERVERS = [
    'http://localhost:8001',
    'https://weak-cobras-drop.loca.lt',
    'https://botmvp-andreymakedeveloper.amvera.io',
    'https://bot-step2.onrender.com'
];

// Публичный эндпоинт для проверки доступности сервера (без обязательных параметров)
const API_HEALTH_PATH = '/';

let activeApiBase = null;

/**
 * Проверяет, отвечает ли сервер по указанному базовому URL.
 * Возвращает true, если GET / отдал 2xx за отведённое время.
 */
async function checkServerAvailability(baseUrl) {
    try {
        const response = await fetch(`${baseUrl}${API_HEALTH_PATH}`, {
            method: 'GET',
            signal: AbortSignal.timeout(2500)
        });
        return response.ok;
    } catch {
        return false;
    }
}

/**
 * Перебирает список серверов и выбирает первый доступный.
 * Результат сохраняется в activeApiBase. Если ни один не ответил,
 * использует первый как fallback (пользователь увидит ошибку сети).
 */
async function selectActiveServer() {
    for (const server of API_SERVERS) {
        console.log(`Проверяем сервер: ${server}`);
        const available = await checkServerAvailability(server);
        if (available) {
            activeApiBase = server;
            console.log(`✅ Активный сервер: ${activeApiBase}`);
            return;
        }
    }
    activeApiBase = API_SERVERS[0];
    console.warn(`⚠️ Ни один сервер не доступен, используем: ${activeApiBase}`);
}

/**
 * Обёртка над fetch: автоматически подставляет активный сервер.
 * При первом вызове инициирует выбор сервера.
 */
async function apiFetch(path, options = {}) {
    if (!activeApiBase) {
        await selectActiveServer();
    }
    const url = `${activeApiBase}${path}`;
    return fetch(url, options);
}

// ============================================================
// Утилиты для UI
// ============================================================

/**
 * Определяет, запущено ли приложение внутри VK Mini App.
 * Проверяет наличие vkBridge, который подключается скриптом VK.
 */
function isVKApp() {
    return !!(window.vkBridge && typeof window.vkBridge.send === 'function');
}

/**
 * Показывает пользователю сообщение.
 * В ВК использует нативное окно VKWebAppShowAlert, иначе — браузерный alert.
 *
 * @param {string} text     — основной текст сообщения
 * @param {string} title    — заголовок окна (в браузере игнорируется)
 */
async function showMessage(text, title = 'Сообщение', type = 'info') {
    console.log(`[UI] Уведомление (${type}): ${text}`);

    // Если мы в ВК — используем нативное окно
    if (isVKApp()) {
        try {
            await Promise.race([
                window.vkBridge.send('VKWebAppShowAlert', { title: title, message: String(text) }),
                new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 1000))
            ]);
            return; 
        } catch (e) {
            console.warn('VK Bridge не ответил, используем CSS-модалку');
        }
    }

    // --- КРАСИВАЯ CSS МОДАЛКА ДЛЯ БРАУЗЕРА ---
    // Удаляем старую модалку, если она висит на экране
    const existingToast = document.querySelector('.toast-container');
    if (existingToast) existingToast.remove();

    // Создаем элемент
    const toast = document.createElement('div');
    toast.className = `toast-container toast-${type}`;
    
    // Добавляем иконки для красоты
    let icon = 'ℹ️';
    if (type === 'success') icon = '✅';
    if (type === 'error') icon = '❌';
    
    toast.innerHTML = `<span style="font-size:1.2rem">${icon}</span> <span>${text}</span>`;
    document.body.appendChild(toast);

    // Запускаем анимацию появления (через малый таймаут, чтобы DOM успел отрисоваться)
    setTimeout(() => toast.classList.add('show'), 10);

    // Прячем через 3 секунды
    setTimeout(() => {
        toast.classList.remove('show');
        // Удаляем из DOM после завершения анимации
        setTimeout(() => toast.remove(), 300); 
    }, 3000);
}

/** Показать сообщение об ошибке. */
async function showError(text) { 
    return showMessage(text, 'Ошибка', 'error'); 
}

/** Показать сообщение об успехе. */
async function showSuccess(text) { 
    return showMessage(text, 'Готово', 'success'); 
}

// ============================================================
// Валидация полей ввода
// ============================================================

/**
 * Проверяет формат email.
 * Требования: одна @, непустые local/domain, точка в домене, минимум 2 символа после точки.
 * Возвращает true, если email похож на валидный.
 */
function isValidEmail(email) {
    if (!email || typeof email !== 'string') return false;
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    return re.test(email.trim());
}

/**
 * Извлекает только цифры из строки.
 * Используется для телефона: "8 (999) 123-45-67" → "89991234567".
 */
function digitsOnly(str) {
    return (str || '').replace(/\D+/g, '');
}

/**
 * Проверяет российский номер телефона.
 * Допускает форматы: +7XXXXXXXXXX, 8XXXXXXXXXX, 7XXXXXXXXXX.
 * Возвращает true, если после нормализации получилось 11 цифр.
 */
function isValidPhone(phone) {
    const digits = digitsOnly(phone);
    if (digits.length !== 11) return false;
    // Должен начинаться с 7 или 8
    const first = digits[0];
    return first === '7' || first === '8';
}

/**
 * Приводит телефон к виду "+7 (999) 123-45-67" по мере ввода.
 * Вызывается из обработчика события input на поле телефона.
 * Логика: считаем цифры, первые 1 (или ни одной) воспринимаем как код страны.
 */
function formatPhoneInput(input) {
    let digits = digitsOnly(input.value);

    // Если пользователь начал с 8 — заменяем на 7 для единообразия
    if (digits.startsWith('8')) digits = '7' + digits.slice(1);
    // Если не начинается с 7 — считаем, что код страны подразумевается
    if (!digits.startsWith('7')) digits = '7' + digits;

    // Ограничиваем до 11 цифр
    digits = digits.slice(0, 11);

    // Формируем маску "+7 (XXX) XXX-XX-XX" по мере заполнения
    let result = '+7';
    const rest = digits.slice(1);
    if (rest.length > 0) result += ' (' + rest.slice(0, 3);
    if (rest.length >= 3) result += ')';
    if (rest.length > 3) result += ' ' + rest.slice(3, 6);
    if (rest.length > 6) result += '-' + rest.slice(6, 8);
    if (rest.length > 8) result += '-' + rest.slice(8, 10);

    input.value = result;
}

export {
    apiFetch,
    selectActiveServer,
    activeApiBase,
    isVKApp,
    showMessage,
    showError,
    showSuccess,
    isValidEmail,
    isValidPhone,
    formatPhoneInput
};
