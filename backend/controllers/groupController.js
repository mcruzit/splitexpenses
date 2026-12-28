const db = require('../db');
const { computeBalancesAndDebts, normalizeCurrency } = require('./debtController');
const { broadcastToGroup, sendPushNotificationToGroup } = require('../services/notificationService');
const { v4: uuidv4 } = require('uuid');

exports.createGroup = async (req, res) => {
    const { name, default_currency } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';
    if (!cleanName) {
        return res.status(400).json({ error: 'El nombre del grupo es requerido.' });
    }
    try {
        const uuid = uuidv4();
        const safeCurrency = normalizeCurrency(default_currency || 'ARS');
        const result = await db.query(
            'INSERT INTO groups (name, uuid, default_currency) VALUES ($1, $2, $3) RETURNING *',
            [cleanName, uuid, safeCurrency]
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

        const peopleResult = await db.query('SELECT * FROM persons WHERE group_id = $1 ORDER BY name', [group.id]);
        const expensesResult = await db.query(
            `SELECT e.id, e.group_id, e.description, e.currency, e.amount, e.person_id, e.category, e.split_type,
                    TO_CHAR(e.date, 'YYYY-MM-DD') AS date, p.name AS pagador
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

        const { balancesByCurrency } = computeBalancesAndDebts(group.people, group.expenses);
        group.balances = balancesByCurrency;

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
            'SELECT id, uuid, name, default_currency FROM groups WHERE uuid = ANY($1)',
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
        const totalsResult = await db.query(
            `SELECT group_id, currency, SUM(amount) AS total
             FROM expenses
             WHERE group_id = ANY($1)
             GROUP BY group_id, currency`,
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

        const totalsByGroup = new Map();
        for (const row of totalsResult.rows) {
            if (!totalsByGroup.has(row.group_id)) totalsByGroup.set(row.group_id, {});
            const curr = normalizeCurrency(row.currency);
            const map = totalsByGroup.get(row.group_id);
            map[curr] = Math.round(((map[curr] || 0) + parseFloat(row.total)) * 100) / 100;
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
            summaryMap.set(g.uuid, {
                id: g.id,
                uuid: g.uuid,
                name: g.name,
                default_currency: normalizeCurrency(g.default_currency || 'ARS'),
                people_count: names.length,
                initials,
                totals_by_currency: totalsByGroup.get(g.id) || {},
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
    const { name, default_currency } = req.body;
    const cleanName = typeof name === 'string' ? name.trim() : '';

    if (!cleanName && !default_currency) {
        return res.status(400).json({ error: 'Se requiere un nombre o moneda por defecto para actualizar.' });
    }

    try {
        const groupResult = await db.query('SELECT id, name, default_currency FROM groups WHERE uuid = $1', [groupUuid]);
        if (groupResult.rows.length === 0) {
            return res.status(404).json({ error: 'Grupo no encontrado.' });
        }
        const existing = groupResult.rows[0];
        const nextName = cleanName || existing.name;
        const nextCurrency = default_currency ? normalizeCurrency(default_currency) : normalizeCurrency(existing.default_currency || 'ARS');

        const result = await db.query(
            'UPDATE groups SET name = $1, default_currency = $2 WHERE uuid = $3 RETURNING *',
            [nextName, nextCurrency, groupUuid]
        );
        const updatedGroup = result.rows[0];
        const pushPayload = JSON.stringify({
            title: 'Grupo Actualizado',
            body: `El grupo ha sido actualizado a "${updatedGroup.name}".`,
            data: { uuid: updatedGroup.uuid }
        });

        await sendPushNotificationToGroup(existing.id, pushPayload);
        broadcastToGroup(updatedGroup.uuid, { type: 'GROUP_UPDATED', uuid: updatedGroup.uuid, reason: 'Group updated' });

        res.json(updatedGroup);
    } catch (error) {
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
