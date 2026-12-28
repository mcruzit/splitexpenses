const db = require('../db');
const { broadcastToGroup, sendPushNotificationToGroup } = require('../services/notificationService');
const { recalculateAndSaveDebts, normalizeCurrency, VALID_CURRENCIES } = require('./debtController');
const { getExchangeRate, roundRate } = require('../services/exchangeRateService');

const VALID_CATEGORIES = ['comida', 'transporte', 'alojamiento', 'compras', 'salidas', 'otros'];

function normalizeCategory(category) {
    if (!category) return 'otros';
    const lower = String(category).trim().toLowerCase();
    return VALID_CATEGORIES.includes(lower) ? lower : 'otros';
}

function normalizeDate(dateStr) {
    if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
        return dateStr.trim();
    }
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function buildValidatedSplits({ amount, split_type, splits, groupPersonIds }) {
    const amountNum = Math.round(Number(amount) * 100) / 100;
    if (!(amountNum > 0)) {
        const err = new Error('El monto debe ser mayor a cero.');
        err.status = 400;
        throw err;
    }

    const validPersonIdSet = new Set(groupPersonIds.map(id => Number(id)));
    if (validPersonIdSet.size === 0) {
        const err = new Error('El grupo no tiene personas registradas.');
        err.status = 400;
        throw err;
    }

    const splitType = split_type === 'exact' ? 'exact' : 'equal';

    if (splitType === 'equal') {
        let participantIds = [];
        if (Array.isArray(splits) && splits.length > 0) {
            const seen = new Set();
            for (const item of splits) {
                const pid = Number(typeof item === 'object' && item !== null ? item.person_id : item);
                if (validPersonIdSet.has(pid) && !seen.has(pid)) {
                    seen.add(pid);
                    participantIds.push(pid);
                }
            }
        } else {
            participantIds = Array.from(validPersonIdSet);
        }

        if (participantIds.length === 0) {
            const err = new Error('Selecciona al menos una persona para dividir el gasto.');
            err.status = 400;
            throw err;
        }

        const totalCents = Math.round(amountNum * 100);
        const baseCents = Math.floor(totalCents / participantIds.length);
        const remainderCents = totalCents - baseCents * participantIds.length;

        const normalizedSplits = participantIds.map((pid, idx) => ({
            person_id: pid,
            amount: (baseCents + (idx < remainderCents ? 1 : 0)) / 100
        }));

        return { splitType: 'equal', normalizedSplits };
    }

    // Modo montos desiguales ('exact')
    if (!Array.isArray(splits) || splits.length === 0) {
        const err = new Error('Debes indicar los montos individuales para una división desigual.');
        err.status = 400;
        throw err;
    }

    const aggregated = new Map();
    for (const item of splits) {
        const pid = Number(item?.person_id);
        const rawAmount = Number(item?.amount);
        if (!validPersonIdSet.has(pid)) {
            const err = new Error('Uno de los participantes no pertenece al grupo.');
            err.status = 400;
            throw err;
        }
        if (Number.isNaN(rawAmount) || rawAmount < 0) {
            const err = new Error('Los montos individuales no pueden ser negativos.');
            err.status = 400;
            throw err;
        }
        const rounded = Math.round(rawAmount * 100) / 100;
        if (rounded > 0) {
            aggregated.set(pid, Math.round(((aggregated.get(pid) || 0) + rounded) * 100) / 100);
        }
    }

    if (aggregated.size === 0) {
        const err = new Error('Al menos una persona debe tener un monto mayor a cero.');
        err.status = 400;
        throw err;
    }

    let sum = 0;
    const normalizedSplits = [];
    for (const [person_id, splitAmount] of aggregated.entries()) {
        sum += splitAmount;
        normalizedSplits.push({ person_id, amount: splitAmount });
    }
    sum = Math.round(sum * 100) / 100;

    if (Math.abs(sum - amountNum) > 0.02) {
        const err = new Error(`La suma de los montos individuales (${sum.toFixed(2)}) debe coincidir con el total del gasto (${amountNum.toFixed(2)}).`);
        err.status = 400;
        throw err;
    }

    return { splitType: 'exact', normalizedSplits };
}

exports.VALID_CURRENCIES = VALID_CURRENCIES;
exports.VALID_CATEGORIES = VALID_CATEGORIES;
exports.normalizeCategory = normalizeCategory;
exports.normalizeDate = normalizeDate;
exports.buildValidatedSplits = buildValidatedSplits;

async function resolveExpenseExchangeRate({ currency, defaultCurrency, settlementMode, exchangeRate, rateSource }) {
    if (currency === defaultCurrency) {
        return { exchange_rate: 1, rate_source: null };
    }

    if (exchangeRate !== undefined && exchangeRate !== null && exchangeRate !== '') {
        const parsed = Number(exchangeRate);
        if (!Number.isFinite(parsed) || parsed <= 0) {
            const err = new Error('La tasa de cambio debe ser un número mayor a cero.');
            err.status = 400;
            throw err;
        }
        return {
            exchange_rate: roundRate(parsed),
            rate_source: rateSource === 'manual' ? 'manual' : 'auto'
        };
    }

    try {
        const data = await getExchangeRate(currency, defaultCurrency);
        return { exchange_rate: data.rate, rate_source: 'auto' };
    } catch (err) {
        if (settlementMode === 'consolidated') {
            const error = new Error(`No se pudo obtener la cotización automática de ${currency} a ${defaultCurrency}. Ingresala manualmente.`);
            error.status = 400;
            throw error;
        }
        return { exchange_rate: null, rate_source: null };
    }
}

exports.addExpenseToGroup = async (req, res) => {
    const { groupUuid } = req.params;
    const { description, amount, currency, person_id, date, category, split_type, splits, exchange_rate, rate_source } = req.body;
    const cleanDescription = typeof description === 'string' ? description.trim() : '';

    if (!cleanDescription || !(Number(amount) > 0) || !person_id) {
        return res.status(400).json({ error: 'Descripción, monto válido y pagador son requeridos.' });
    }

    const client = await db.pool.connect();
    try {
        const groupResult = await client.query('SELECT id, default_currency, settlement_mode FROM groups WHERE uuid = $1', [groupUuid]);
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }
        const { id: groupId, default_currency: rawDefaultCurrency, settlement_mode: settlementMode } = groupResult.rows[0];
        const defaultCurrency = normalizeCurrency(rawDefaultCurrency || 'ARS');

        const peopleResult = await client.query('SELECT id, name FROM persons WHERE group_id = $1 ORDER BY id', [groupId]);
        const groupPersonIds = peopleResult.rows.map(p => p.id);
        const payer = peopleResult.rows.find(p => Number(p.id) === Number(person_id));
        if (!payer) {
            return res.status(400).json({ error: 'La persona que pagó no pertenece al grupo.' });
        }

        const safeCurrency = normalizeCurrency(currency || defaultCurrency);
        const safeCategory = normalizeCategory(category);
        const safeDate = normalizeDate(date);
        const { splitType, normalizedSplits } = buildValidatedSplits({
            amount,
            split_type,
            splits,
            groupPersonIds
        });
        const rateInfo = await resolveExpenseExchangeRate({
            currency: safeCurrency,
            defaultCurrency,
            settlementMode,
            exchangeRate: exchange_rate,
            rateSource: rate_source
        });

        await client.query('BEGIN');
        const expenseResult = await client.query(
            `INSERT INTO expenses (group_id, person_id, description, amount, currency, category, split_type, exchange_rate, rate_source, date)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             RETURNING id, group_id, person_id, description, amount, currency, category, split_type, exchange_rate, rate_source, TO_CHAR(date, 'YYYY-MM-DD') AS date`,
            [groupId, payer.id, cleanDescription, Math.round(Number(amount) * 100) / 100, safeCurrency, safeCategory, splitType, rateInfo.exchange_rate, rateInfo.rate_source, safeDate]
        );
        const newExpense = expenseResult.rows[0];

        for (const split of normalizedSplits) {
            await client.query(
                'INSERT INTO expense_splits (expense_id, person_id, amount) VALUES ($1, $2, $3)',
                [newExpense.id, split.person_id, split.amount]
            );
        }
        await client.query('COMMIT');

        await recalculateAndSaveDebts(groupId);

        const pushPayload = JSON.stringify({
            title: 'Nuevo Gasto Añadido',
            body: `Se ha añadido un nuevo gasto: "${cleanDescription}".`,
            data: { uuid: groupUuid }
        });
        const excludeEndpoint = req.headers['x-client-endpoint'];
        await sendPushNotificationToGroup(groupId, pushPayload, excludeEndpoint);
        broadcastToGroup(groupUuid, { type: 'GROUP_UPDATED', uuid: groupUuid, reason: 'New expense added' });

        res.status(201).json({
            ...newExpense,
            amount: parseFloat(newExpense.amount),
            exchange_rate: newExpense.exchange_rate !== null ? parseFloat(newExpense.exchange_rate) : null,
            pagador: payer.name,
            splits: normalizedSplits
        });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error.status === 400 || error.status === 503) {
            return res.status(error.status).json({ error: error.message });
        }
        console.error(error);
        res.status(500).json({ error: 'Error del servidor al añadir el gasto.' });
    } finally {
        client.release();
    }
};

exports.updateExpense = async (req, res) => {
    const { groupUuid, expenseId } = req.params;
    const { description, amount, currency, person_id, date, category, split_type, splits, exchange_rate, rate_source } = req.body;
    const cleanDescription = typeof description === 'string' ? description.trim() : '';

    if (!cleanDescription || !(Number(amount) > 0) || !person_id) {
        return res.status(400).json({ error: 'Descripción, monto y un pagador válido son requeridos.' });
    }

    const client = await db.pool.connect();
    try {
        const groupResult = await client.query('SELECT id, name, default_currency, settlement_mode FROM groups WHERE uuid = $1', [groupUuid]);
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }
        const { id: groupId, name: groupName, default_currency: rawDefaultCurrency, settlement_mode: settlementMode } = groupResult.rows[0];
        const defaultCurrency = normalizeCurrency(rawDefaultCurrency || 'ARS');

        const existingResult = await client.query(
            `SELECT id, TO_CHAR(date, 'YYYY-MM-DD') AS date, category, currency, exchange_rate, rate_source FROM expenses WHERE id = $1 AND group_id = $2`,
            [expenseId, groupId]
        );
        if (existingResult.rows.length === 0) {
            return res.status(404).json({ error: 'Gasto no encontrado.' });
        }
        const existing = existingResult.rows[0];

        const peopleResult = await client.query('SELECT id, name FROM persons WHERE group_id = $1 ORDER BY id', [groupId]);
        const groupPersonIds = peopleResult.rows.map(p => p.id);
        const payer = peopleResult.rows.find(p => Number(p.id) === Number(person_id));
        if (!payer) {
            return res.status(400).json({ error: 'La persona que pagó no pertenece al grupo.' });
        }

        const safeCurrency = normalizeCurrency(currency || existing.currency || defaultCurrency);
        const safeCategory = category ? normalizeCategory(category) : normalizeCategory(existing.category);
        const safeDate = date ? normalizeDate(date) : existing.date;
        const { splitType, normalizedSplits } = buildValidatedSplits({
            amount,
            split_type,
            splits,
            groupPersonIds
        });

        const sameCurrencyAsBefore = safeCurrency === normalizeCurrency(existing.currency);
        const rateInfo = await resolveExpenseExchangeRate({
            currency: safeCurrency,
            defaultCurrency,
            settlementMode,
            exchangeRate: (exchange_rate !== undefined && exchange_rate !== null && exchange_rate !== '')
                ? exchange_rate
                : (sameCurrencyAsBefore ? existing.exchange_rate : undefined),
            rateSource: (exchange_rate !== undefined && exchange_rate !== null && exchange_rate !== '')
                ? rate_source
                : (sameCurrencyAsBefore ? existing.rate_source : undefined)
        });

        await client.query('BEGIN');
        const result = await client.query(
            `UPDATE expenses
             SET description = $1, amount = $2, currency = $3, person_id = $4, category = $5, split_type = $6, exchange_rate = $7, rate_source = $8, date = $9
             WHERE id = $10 AND group_id = $11
             RETURNING id, group_id, person_id, description, amount, currency, category, split_type, exchange_rate, rate_source, TO_CHAR(date, 'YYYY-MM-DD') AS date`,
            [cleanDescription, Math.round(Number(amount) * 100) / 100, safeCurrency, payer.id, safeCategory, splitType, rateInfo.exchange_rate, rateInfo.rate_source, safeDate, expenseId, groupId]
        );
        const updatedExpense = result.rows[0];

        await client.query('DELETE FROM expense_splits WHERE expense_id = $1', [expenseId]);
        for (const split of normalizedSplits) {
            await client.query(
                'INSERT INTO expense_splits (expense_id, person_id, amount) VALUES ($1, $2, $3)',
                [expenseId, split.person_id, split.amount]
            );
        }
        await client.query('COMMIT');

        await recalculateAndSaveDebts(groupId);

        const pushPayload = JSON.stringify({
            title: `Grupo: ${groupName}`,
            body: `Se ha actualizado el gasto: "${updatedExpense.description}".`,
            data: { uuid: groupUuid }
        });
        const excludeEndpoint = req.headers['x-client-endpoint'];
        await sendPushNotificationToGroup(groupId, pushPayload, excludeEndpoint);
        broadcastToGroup(groupUuid, { type: 'GROUP_UPDATED', uuid: groupUuid, reason: 'Expense updated' });

        res.json({
            ...updatedExpense,
            amount: parseFloat(updatedExpense.amount),
            exchange_rate: updatedExpense.exchange_rate !== null ? parseFloat(updatedExpense.exchange_rate) : null,
            pagador: payer.name,
            splits: normalizedSplits
        });
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        if (error.status === 400 || error.status === 503) {
            return res.status(error.status).json({ error: error.message });
        }
        console.error('ERROR:', error);
        res.status(500).json({ error: 'Error del servidor al actualizar el gasto.' });
    } finally {
        client.release();
    }
};

exports.deleteExpense = async (req, res) => {
    const { groupUuid, expenseId } = req.params;

    try {
        const groupResult = await db.query('SELECT id FROM groups WHERE uuid = $1', [groupUuid]);
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }
        const groupId = groupResult.rows[0].id;

        const result = await db.query('DELETE FROM expenses WHERE id = $1 AND group_id = $2', [expenseId, groupId]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Gasto no encontrado.' });
        }

        await recalculateAndSaveDebts(groupId);

        const pushPayload = JSON.stringify({
            title: 'Grupo Actualizado',
            body: 'Se ha eliminado un gasto.',
            data: { uuid: groupUuid }
        });
        const excludeEndpoint = req.headers['x-client-endpoint'];
        await sendPushNotificationToGroup(groupId, pushPayload, excludeEndpoint);
        broadcastToGroup(groupUuid, { type: 'GROUP_UPDATED', uuid: groupUuid, reason: 'Expense deleted' });

        res.status(204).send();
    } catch (error) {
        console.error('Error deleting expense:', error);
        res.status(500).json({ error: 'Error del servidor al eliminar el gasto.' });
    }
};
