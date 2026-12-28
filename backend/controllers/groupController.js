const db = require('../db');
const {
    computeBalancesAndDebts,
    computeConsolidatedTotal,
    normalizeCurrency,
    resolveMissingRatesForGroup,
    recalculateAndSaveDebts
} = require('./debtController');
const { getExchangeRate } = require('../services/exchangeRateService');
const { broadcastToGroup, sendPushNotificationToGroup } = require('../services/notificationService');
const { v4: uuidv4 } = require('uuid');

exports.createGroup = async (req, res) => {
    const { name, default_currency, settlement_mode } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName) {
        return res.status(400).json({ error: 'El nombre del grupo es requerido.' });
    }
    try {
        const uuid = uuidv4();
        const safeCurrency = normalizeCurrency(default_currency || 'ARS');
        const safeMode = settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency';
        const result = await db.query(
            'INSERT INTO groups (name, uuid, default_currency, settlement_mode) VALUES ($1, $2, $3, $4) RETURNING *',
            [cleanName, uuid, safeCurrency, safeMode]
        );
        res.status(201).json(result.rows[0]);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error del servidor al crear el grupo.' });
    }
};

exports.getGroup = async (req, res) => {
    const { groupUuid } = req.params;
    try {
        const groupResult = await db.query('SELECT * FROM groups WHERE uuid = $1', [groupUuid]);
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }
        const group = groupResult.rows[0];
        group.default_currency = normalizeCurrency(group.default_currency || 'ARS');
        group.settlement_mode = group.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency';

        const peopleResult = await db.query('SELECT * FROM persons WHERE group_id = $1 ORDER BY name', [group.id]);
        const expensesResult = await db.query(
            `SELECT e.id, e.group_id, e.description, e.currency, e.amount, e.person_id, e.category, e.split_type,
                    e.exchange_rate, e.rate_source, TO_CHAR(e.date, 'YYYY-MM-DD') AS date, p.name AS pagador
             FROM expenses e
             LEFT JOIN persons p ON e.person_id = p.id
             WHERE e.group_id = $1
             ORDER BY e.date DESC, e.created_at DESC`,
            [group.id]
        );
        const splitsResult = await db.query(
            `SELECT es.expense_id, es.person_id, es.amount
             FROM expense_splits es
             JOIN expenses e ON es.expense_id = e.id
             WHERE e.group_id = $1`,
            [group.id]
        );

        const splitsByExpense = new Map();
        for (const split of splitsResult.rows) {
            if (!splitsByExpense.has(split.expense_id)) {
                splitsByExpense.set(split.expense_id, []);
            }
            splitsByExpense.get(split.expense_id).push({
                person_id: split.person_id,
                amount: parseFloat(split.amount)
            });
        }

        group.people = peopleResult.rows;
        group.expenses = expensesResult.rows.map(e => ({
            ...e,
            currency: normalizeCurrency(e.currency),
            category: e.category || 'otros',
            split_type: e.split_type || 'equal',
            amount: parseFloat(e.amount),
            exchange_rate: e.exchange_rate !== null ? parseFloat(e.exchange_rate) : null,
            rate_source: e.rate_source || null,
            pagador: e.pagador || 'N/A',
            splits: splitsByExpense.get(e.id) || []
        }));

        const debtsResult = await db.query(
            `SELECT d.id, d.from_person_id, d.to_person_id, d.amount, d.currency, d.is_paid
             FROM debts d
             WHERE d.group_id = $1
             ORDER BY d.is_paid ASC, d.amount DESC`,
            [group.id]
        );
        group.debts = debtsResult.rows.map(d => ({
            ...d,
            currency: normalizeCurrency(d.currency),
            amount: parseFloat(d.amount)
        }));

        const { balancesByCurrency } = computeBalancesAndDebts(group.people, group.expenses, {
            settlementMode: group.settlement_mode,
            defaultCurrency: group.default_currency
        });
        group.balances = balancesByCurrency;
        group.consolidated_total = computeConsolidatedTotal(group.expenses, group.default_currency);

        res.json(group);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Error del servidor al obtener el grupo.' });
    }
};

exports.getGroupSummaries = async (req, res) => {
    const rawUuids = Array.isArray(req.body?.uuids) ? req.body.uuids : [];
    const uuids = rawUuids.filter(u => typeof u === 'string' && u.trim()).slice(0, 20);
    if (uuids.length === 0) {
        return res.json([]);
    }

    try {
        const groupsResult = await db.query(
            'SELECT id, uuid, name, default_currency, settlement_mode FROM groups WHERE uuid = ANY($1)',
            [uuids]
        );
        if (groupsResult.rows.length === 0) {
            return res.json([]);
        }

        const groupIds = groupsResult.rows.map(g => g.id);

        const peopleResult = await db.query(
            'SELECT group_id, name FROM persons WHERE group_id = ANY($1) ORDER BY id ASC',
            [groupIds]
        );
        const expensesResult = await db.query(
            'SELECT group_id, currency, amount, exchange_rate FROM expenses WHERE group_id = ANY($1)',
            [groupIds]
        );
        const debtsResult = await db.query(
            `SELECT group_id,
                    COUNT(*)::int AS total_debts_count,
                    COUNT(*) FILTER (WHERE NOT is_paid)::int AS pending_debts_count
             FROM debts
             WHERE group_id = ANY($1)
             GROUP BY group_id`,
            [groupIds]
        );

        const peopleByGroup = new Map();
        for (const p of peopleResult.rows) {
            if (!peopleByGroup.has(p.group_id)) peopleByGroup.set(p.group_id, []);
            peopleByGroup.get(p.group_id).push(p.name);
        }

        const expensesByGroup = new Map();
        const totalsByGroup = new Map();
        for (const row of expensesResult.rows) {
            if (!expensesByGroup.has(row.group_id)) expensesByGroup.set(row.group_id, []);
            expensesByGroup.get(row.group_id).push({
                currency: row.currency,
                amount: parseFloat(row.amount),
                exchange_rate: row.exchange_rate !== null ? parseFloat(row.exchange_rate) : null
            });

            if (!totalsByGroup.has(row.group_id)) totalsByGroup.set(row.group_id, {});
            const curr = normalizeCurrency(row.currency);
            const map = totalsByGroup.get(row.group_id);
            map[curr] = Math.round(((map[curr] || 0) + parseFloat(row.amount)) * 100) / 100;
        }

        const debtsByGroup = new Map();
        for (const row of debtsResult.rows) {
            debtsByGroup.set(row.group_id, {
                total_debts_count: row.total_debts_count,
                pending_debts_count: row.pending_debts_count
            });
        }

        const summaryMap = new Map();
        for (const g of groupsResult.rows) {
            const names = peopleByGroup.get(g.id) || [];
            const initials = names.slice(0, 4).map(name => name.trim().charAt(0).toUpperCase() || '?');
            const debtStats = debtsByGroup.get(g.id) || { total_debts_count: 0, pending_debts_count: 0 };
            const defaultCurrency = normalizeCurrency(g.default_currency || 'ARS');
            const groupExpenses = expensesByGroup.get(g.id) || [];

            summaryMap.set(g.uuid, {
                id: g.id,
                uuid: g.uuid,
                name: g.name,
                default_currency: defaultCurrency,
                settlement_mode: g.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency',
                people_count: names.length,
                initials,
                totals_by_currency: totalsByGroup.get(g.id) || {},
                consolidated_total: computeConsolidatedTotal(groupExpenses, defaultCurrency),
                total_debts_count: debtStats.total_debts_count,
                pending_debts_count: debtStats.pending_debts_count
            });
        }

        const ordered = uuids.map(u => summaryMap.get(u)).filter(Boolean);
        res.json(ordered);
    } catch (error) {
        console.error('Error getting group summaries:', error);
        res.status(500).json({ error: 'Error del servidor al obtener resúmenes de grupos.' });
    }
};

exports.updateGroup = async (req, res) => {
    const { groupUuid } = req.params;
    const { name, default_currency, settlement_mode } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';

    if (!cleanName && !default_currency && !settlement_mode) {
        return res.status(400).json({ error: 'Se requiere un nombre, moneda principal o modo de liquidación para actualizar.' });
    }

    if (settlement_mode && !['per_currency', 'consolidated'].includes(settlement_mode)) {
        return res.status(400).json({ error: 'Modo de liquidación inválido.' });
    }

    try {
        const groupResult = await db.query(
            'SELECT id, name, default_currency, settlement_mode FROM groups WHERE uuid = $1',
            [groupUuid]
        );
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }

        const existing = groupResult.rows[0];
        const prevCurrency = normalizeCurrency(existing.default_currency || 'ARS');
        const nextName = cleanName || existing.name;
        const nextCurrency = default_currency ? normalizeCurrency(default_currency) : prevCurrency;
        const nextMode = settlement_mode || (existing.settlement_mode === 'consolidated' ? 'consolidated' : 'per_currency');
        const currencyChanged = nextCurrency !== prevCurrency;
        const modeChanged = nextMode !== existing.settlement_mode;

        // Si cambia la moneda principal, resolver las nuevas tasas antes de tocar DB
        const newRatesByCurrency = new Map();
        if (currencyChanged) {
            const distinctRes = await db.query('SELECT DISTINCT currency FROM expenses WHERE group_id = $1', [existing.id]);
            for (const row of distinctRes.rows) {
                const curr = normalizeCurrency(row.currency);
                if (curr === nextCurrency) {
                    newRatesByCurrency.set(row.currency, 1);
                } else {
                    try {
                        const rateData = await getExchangeRate(curr, nextCurrency);
                        newRatesByCurrency.set(row.currency, rateData.rate);
                    } catch {
                        return res.status(503).json({
                            error: `No se pudo obtener la cotización automática de ${curr} a ${nextCurrency}. Reintentá en unos momentos.`
                        });
                    }
                }
            }
        } else if (modeChanged && nextMode === 'consolidated') {
            await resolveMissingRatesForGroup(existing.id, nextCurrency);
        }

        const client = await db.pool.connect();
        let updatedGroup;
        try {
            await client.query('BEGIN');
            if (currencyChanged) {
                for (const [rawCurr, rate] of newRatesByCurrency.entries()) {
                    const isSameAsDefault = normalizeCurrency(rawCurr) === nextCurrency;
                    await client.query(
                        'UPDATE expenses SET exchange_rate = $1, rate_source = $2 WHERE group_id = $3 AND currency = $4',
                        [rate, isSameAsDefault ? null : 'auto', existing.id, rawCurr]
                    );
                }
            }
            const result = await client.query(
                'UPDATE groups SET name = $1, default_currency = $2, settlement_mode = $3 WHERE uuid = $4 RETURNING *',
                [nextName, nextCurrency, nextMode, groupUuid]
            );
            updatedGroup = result.rows[0];
            await client.query('COMMIT');
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }

        if (currencyChanged || modeChanged) {
            await recalculateAndSaveDebts(existing.id);
        }

        const pushPayload = JSON.stringify({
            title: 'Grupo Actualizado',
            body: `El grupo ha sido actualizado a "${updatedGroup.name}".`,
            data: { uuid: updatedGroup.uuid }
        });

        await sendPushNotificationToGroup(existing.id, pushPayload);
        broadcastToGroup(updatedGroup.uuid, { type: 'GROUP_UPDATED', uuid: updatedGroup.uuid, reason: 'Group updated' });

        res.json(updatedGroup);
    } catch (error) {
        if (error.status === 503) {
            return res.status(503).json({ error: error.message });
        }
        console.error(error);
        res.status(500).json({ error: 'Error del servidor al actualizar el grupo.' });
    }
};

exports.deleteGroup = async (req, res) => {
    const { groupUuid } = req.params;
    try {
        const groupResult = await db.query('SELECT id FROM groups WHERE uuid = $1', [groupUuid]);
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }
        const groupId = groupResult.rows[0].id;

        const result = await db.query('DELETE FROM groups WHERE uuid = $1 RETURNING *', [groupUuid]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }

        const pushPayload = JSON.stringify({ title: 'Grupo Eliminado', body: `El grupo ${result.rows[0].name} ha sido eliminado.`, data: { uuid: result.rows[0].uuid } });

        await sendPushNotificationToGroup(groupId, pushPayload);
        broadcastToGroup(result.rows[0].uuid, { type: 'GROUP_UPDATED', uuid: result.rows[0].uuid, reason: 'Group deleted' });

        res.status(204).send();
    } catch (error) {
        console.error('Error deleting group:', error);
        res.status(500).json({ error: 'Error del servidor al eliminar el grupo.' });
    }
};
