const VALID_CURRENCIES = ['ARS', 'BRL', 'USD', 'EUR'];
const CACHE_TTL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 4000;

let mepCache = null; // { rate, updatedAt, fetchedAt }
let usdRatesCache = null; // { rates: { USD, ARS, BRL, EUR }, updatedAt, fetchedAt }

function normalizeCurrencyCode(currency) {
    if (!currency) return 'ARS';
    const raw = String(currency).trim();
    if (raw === '$') return 'ARS';
    if (raw === 'R' || raw === 'R$') return 'BRL';
    const upper = raw.toUpperCase();
    return VALID_CURRENCIES.includes(upper) ? upper : 'ARS';
}

function roundRate(value) {
    return Math.round((Number(value) + Number.EPSILON) * 1e6) / 1e6;
}

function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

async function fetchJsonWithTimeout(url) {
    const response = await fetch(url, {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { 'Accept': 'application/json' }
    });
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} al consultar ${url}`);
    }
    return response.json();
}

async function fetchDolarMep() {
    const now = Date.now();
    if (mepCache && (now - mepCache.fetchedAt) < CACHE_TTL_MS) {
        return { rate: mepCache.rate, updatedAt: mepCache.updatedAt, stale: false };
    }

    try {
        const data = await fetchJsonWithTimeout('https://dolarapi.com/v1/dolares/bolsa');
        const rate = Number(data.venta) || Number(data.compra);
        if (!Number.isFinite(rate) || rate <= 0) {
            throw new Error('Cotización MEP inválida recibida de DolarAPI');
        }
        const updatedAt = data.fechaActualizacion || new Date().toISOString();
        mepCache = { rate, updatedAt, fetchedAt: now };
        return { rate, updatedAt, stale: false };
    } catch (error) {
        if (mepCache) {
            console.warn('DolarAPI falló; usando caché previa MEP:', error.message);
            return { rate: mepCache.rate, updatedAt: mepCache.updatedAt, stale: true };
        }
        throw error;
    }
}

async function fetchUsdInternationalRates() {
    const now = Date.now();
    if (usdRatesCache && (now - usdRatesCache.fetchedAt) < CACHE_TTL_MS) {
        return { rates: usdRatesCache.rates, updatedAt: usdRatesCache.updatedAt, stale: false };
    }

    try {
        const data = await fetchJsonWithTimeout('https://open.er-api.com/v6/latest/USD');
        const r = data?.rates || {};
        const rates = {
            USD: 1,
            ARS: Number(r.ARS),
            BRL: Number(r.BRL),
            EUR: Number(r.EUR),
        };
        if (!(rates.BRL > 0) || !(rates.EUR > 0)) {
            throw new Error('Tasas inválidas recibidas de open.er-api.com');
        }
        const updatedAt = data.time_last_update_utc || new Date().toISOString();
        usdRatesCache = { rates, updatedAt, fetchedAt: now };
        return { rates, updatedAt, stale: false };
    } catch (primaryError) {
        try {
            const data = await fetchJsonWithTimeout('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json');
            const r = data?.usd || {};
            const rates = {
                USD: 1,
                ARS: Number(r.ars),
                BRL: Number(r.brl),
                EUR: Number(r.eur),
            };
            if (!(rates.BRL > 0) || !(rates.EUR > 0)) {
                throw new Error('Tasas inválidas recibidas del respaldo currency-api');
            }
            const updatedAt = data.date || new Date().toISOString();
            usdRatesCache = { rates, updatedAt, fetchedAt: now };
            return { rates, updatedAt, stale: false };
        } catch (fallbackError) {
            if (usdRatesCache) {
                console.warn('APIs internacionales fallaron; usando caché previa:', fallbackError.message);
                return { rates: usdRatesCache.rates, updatedAt: usdRatesCache.updatedAt, stale: true };
            }
            throw new Error(`No se pudieron obtener cotizaciones internacionales: ${primaryError.message}; ${fallbackError.message}`);
        }
    }
}

async function getExchangeRate(fromRaw, toRaw) {
    const from = normalizeCurrencyCode(fromRaw);
    const to = normalizeCurrencyCode(toRaw);

    if (from === to) {
        return {
            from,
            to,
            rate: 1,
            sourceLabel: 'Misma moneda',
            updatedAt: new Date().toISOString(),
            stale: false,
        };
    }

    const involvesArs = from === 'ARS' || to === 'ARS';

    if (involvesArs) {
        let mep = null;
        let usdRates = null;
        let stale = false;
        let updatedAt = new Date().toISOString();
        let usedFallbackArs = false;

        try {
            const mepData = await fetchDolarMep();
            mep = mepData.rate;
            updatedAt = mepData.updatedAt;
            stale = stale || mepData.stale;
        } catch (mepError) {
            console.warn('No se pudo obtener Dólar MEP, intentando respaldo internacional:', mepError.message);
            usdRates = await fetchUsdInternationalRates();
            if (!(usdRates.rates.ARS > 0)) {
                throw new Error('No se pudo obtener la cotización de ARS.');
            }
            mep = usdRates.rates.ARS;
            updatedAt = usdRates.updatedAt;
            stale = stale || usdRates.stale;
            usedFallbackArs = true;
        }

        if (from === 'USD' && to === 'ARS') {
            return {
                from,
                to,
                rate: roundRate(mep),
                sourceLabel: usedFallbackArs ? 'Cotización internacional (respaldo)' : 'Dólar MEP · DolarAPI',
                updatedAt,
                stale,
            };
        }

        if (from === 'ARS' && to === 'USD') {
            return {
                from,
                to,
                rate: roundRate(1 / mep),
                sourceLabel: usedFallbackArs ? 'Cotización internacional (respaldo)' : 'Dólar MEP · DolarAPI',
                updatedAt,
                stale,
            };
        }

        if (!usdRates) {
            usdRates = await fetchUsdInternationalRates();
            stale = stale || usdRates.stale;
        }

        let rate;
        if (to === 'ARS') {
            rate = mep / usdRates.rates[from];
        } else {
            rate = usdRates.rates[to] / mep;
        }

        if (!Number.isFinite(rate) || rate <= 0) {
            throw new Error(`No se pudo calcular la tasa ${from} → ${to}.`);
        }

        return {
            from,
            to,
            rate: roundRate(rate),
            sourceLabel: usedFallbackArs ? 'Cotización internacional (respaldo)' : 'Dólar MEP + internacional',
            updatedAt,
            stale,
        };
    }

    // Pares sin ARS (BRL, USD, EUR)
    const intl = await fetchUsdInternationalRates();
    const fromRate = intl.rates[from];
    const toRate = intl.rates[to];
    const rate = toRate / fromRate;

    if (!Number.isFinite(rate) || rate <= 0) {
        throw new Error(`No se pudo calcular la tasa ${from} → ${to}.`);
    }

    return {
        from,
        to,
        rate: roundRate(rate),
        sourceLabel: 'Cotización internacional',
        updatedAt: intl.updatedAt,
        stale: intl.stale,
    };
}

function convertWithSplits(amount, splits, rate) {
    const safeRate = Number(rate) > 0 ? Number(rate) : 1;
    const convertedAmount = roundMoney(Number(amount || 0) * safeRate);

    if (!Array.isArray(splits) || splits.length === 0) {
        return { convertedAmount, convertedSplits: [] };
    }

    const convertedSplits = splits.map(s => ({
        person_id: s.person_id,
        amount: roundMoney(Number(s.amount || 0) * safeRate),
    }));

    const sum = roundMoney(convertedSplits.reduce((acc, s) => acc + s.amount, 0));
    const diff = roundMoney(convertedAmount - sum);
    if (Math.abs(diff) > 0 && convertedSplits.length > 0) {
        convertedSplits[0].amount = roundMoney(convertedSplits[0].amount + diff);
    }

    return { convertedAmount, convertedSplits };
}

module.exports = {
    getExchangeRate,
    convertWithSplits,
    roundRate,
};
