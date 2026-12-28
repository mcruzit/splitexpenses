const CURRENCY_SYMBOLS = {
    ARS: 'ARS $',
    BRL: 'R$',
    USD: 'USD',
    EUR: '€',
};

export const CURRENCY_NAMES = {
    ARS: 'Peso argentino',
    BRL: 'Real brasileño',
    USD: 'Dólar estadounidense',
    EUR: 'Euro',
};

const VALID_CURRENCIES = ['ARS', 'BRL', 'USD', 'EUR'];

const MONTHS_SHORT_ES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

/**
 * Formatea un número como una cadena de moneda en formato español.
 * Ej: 1234.56 -> "1.234,56"
 */
export function formatCurrency(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
        return '0,00';
    }
    return new Intl.NumberFormat('es-ES', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(num);
}

/**
 * Normaliza códigos de moneda heredados ('$' -> 'ARS', 'R' -> 'BRL').
 */
export function normalizeCurrency(code) {
    if (!code) return 'ARS';
    const raw = String(code).trim();
    if (raw === '$') return 'ARS';
    if (raw === 'R' || raw === 'R$') return 'BRL';
    const upper = raw.toUpperCase();
    return VALID_CURRENCIES.includes(upper) ? upper : 'ARS';
}

/**
 * Formatea un monto junto con su símbolo editorial.
 * Ej: formatMoney(1850, 'BRL') -> "R$ 1.850,00"
 */
export function formatMoney(amount, currency = 'ARS') {
    const code = normalizeCurrency(currency);
    const symbol = CURRENCY_SYMBOLS[code] || code;
    const num = Number(amount) || 0;
    const sign = num < 0 ? '- ' : '';
    return `${sign}${symbol} ${formatCurrency(Math.abs(num))}`;
}

/**
 * Devuelve la fecha local de hoy en formato YYYY-MM-DD (sin corrimiento UTC).
 */
export function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/**
 * Convierte 'YYYY-MM-DD' (o ISO timestamp) a etiqueta cronológica ('Hoy', 'Ayer', '14 Dic').
 */
export function formatDateGroupLabel(dateStr, referenceDate = new Date()) {
    if (!dateStr) return 'Sin fecha';
    const clean = String(dateStr).slice(0, 10);
    const parts = clean.split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return clean;

    const [y, m, d] = parts;
    const target = new Date(y, m - 1, d);
    const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
    const diffDays = Math.round((today - target) / 86400000);

    if (diffDays === 0) return 'Hoy';
    if (diffDays === 1) return 'Ayer';

    const label = `${d} ${MONTHS_SHORT_ES[m - 1] || ''}`.trim();
    return y !== today.getFullYear() ? `${label} ${y}` : label;
}

/**
 * Inicial (1 letra) para avatares circulares.
 */
export function getInitials(name) {
    if (!name || typeof name !== 'string') return '?';
    const trimmed = name.trim();
    return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

/**
 * Parsea un string decimal ingresado por el usuario aceptando coma o punto.
 * Soporta formatos como "1234,56", "1.234,56" o "1234.56".
 */
export function parseDecimalInput(raw) {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
    if (typeof raw !== 'string') return NaN;
    let s = raw.trim().replace(/\s+/g, '');
    if (!s) return NaN;

    const hasComma = s.includes(',');
    const hasDot = s.includes('.');

    if (hasComma && hasDot) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
            s = s.replace(/\./g, '').replace(',', '.');
        } else {
            s = s.replace(/,/g, '');
        }
    } else if (hasComma) {
        s = s.replace(',', '.');
    }

    const num = Number(s);
    return Number.isFinite(num) ? num : NaN;
}

export function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Formatea una tasa de cambio con precisión legible en formato español.
 */
export function formatRate(rate) {
    const num = Number(rate);
    if (!Number.isFinite(num) || num <= 0) return '';
    if (num >= 1) {
        return new Intl.NumberFormat('es-ES', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 4
        }).format(num);
    }
    return new Intl.NumberFormat('es-ES', {
        minimumFractionDigits: 4,
        maximumFractionDigits: 6
    }).format(num);
}
