const db = require('../db');
const { broadcastToGroup } = require('../services/notificationService');

const VALID_CURRENCIES = ['ARS', 'BRL', 'USD', 'EUR'];

function normalizeCurrency(currency) {
    if (!currency) return 'ARS';
    const raw = String(currency).trim();
    if (raw === '$') return 'ARS';
    if (raw === 'R' || raw === 'R$') return 'BRL';
    const upper = raw.toUpperCase();
    return VALID_CURRENCIES.includes(upper) ? upper : 'ARS';
}

function roundMoney(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function computeBalancesAndDebts(people, expenses) {
    const balancesByCurrency = {};
    const allDebts = [];

    if (!Array.isArray(people) || people.length === 0 || !Array.isArray(expenses) || expenses.length === 0) {
        return { balancesByCurrency, debts: allDebts };
    }

    const expensesByCurrency = expenses.reduce((acc, expense) => {
        const currency = normalizeCurrency(expense.currency);
        if (!acc[currency]) acc[currency] = [];
        acc[currency].push(expense);
        return acc;
    }, {});

    for (const currency of Object.keys(expensesByCurrency)) {
        const currencyExpenses = expensesByCurrency[currency];
        const balanceMap = new Map(people.map(p => [Number(p.id), 0]));

        for (const expense of currencyExpenses) {
            const amount = Number(expense.amount) || 0;
            const payerId = Number(expense.person_id);

            if (balanceMap.has(payerId)) {
                balanceMap.set(payerId, balanceMap.get(payerId) + amount);
            }

            if (Array.isArray(expense.splits) && expense.splits.length > 0) {
                for (const split of expense.splits) {
                    const splitPersonId = Number(split.person_id);
                    const splitAmount = Number(split.amount) || 0;
                    if (balanceMap.has(splitPersonId)) {
                        balanceMap.set(splitPersonId, balanceMap.get(splitPersonId) - splitAmount);
                    }
                }
            } else {
                // Compatibilidad con gastos previos sin filas en expense_splits
                const share = amount / people.length;
                for (const person of people) {
                    const personId = Number(person.id);
                    balanceMap.set(personId, balanceMap.get(personId) - share);
                }
            }
        }

        balancesByCurrency[currency] = people.map(person => ({
            person_id: person.id,
            name: person.name,
            balance: roundMoney(balanceMap.get(Number(person.id)) || 0)
        }));

        if (people.length < 2) continue;

        const debtors = [];
        const creditors = [];
        for (const [personId, balance] of balanceMap.entries()) {
            const rounded = roundMoney(balance);
            if (rounded < -0.01) {
                debtors.push({ id: personId, amount: -rounded });
            } else if (rounded > 0.01) {
                creditors.push({ id: personId, amount: rounded });
            }
        }

        debtors.sort((a, b) => b.amount - a.amount || a.id - b.id);
        creditors.sort((a, b) => b.amount - a.amount || a.id - b.id);

        let i = 0;
        let j = 0;
        while (i < debtors.length && j < creditors.length) {
            const debtor = debtors[i];
            const creditor = creditors[j];
            const transfer = roundMoney(Math.min(debtor.amount, creditor.amount));

            if (transfer > 0.01) {
                allDebts.push({
                    from_person_id: debtor.id,
                    to_person_id: creditor.id,
                    amount: transfer,
                    currency
                });
            }

            debtor.amount = roundMoney(debtor.amount - transfer);
            creditor.amount = roundMoney(creditor.amount - transfer);

            if (debtor.amount < 0.01) i++;
            if (creditor.amount < 0.01) j++;
        }
    }

    return { balancesByCurrency, debts: allDebts };
}

const recalculateAndSaveDebts = async (groupId) => {
    const client = await db.pool.connect();

    try {
        await client.query('BEGIN');

        // 1. Conservar claves de deudas previamente marcadas como pagadas
        const paidResult = await client.query(
            'SELECT from_person_id, to_person_id, currency, amount FROM debts WHERE group_id = $1 AND is_paid = TRUE',
            [groupId]
        );
        const paidKeys = new Map();
        for (const row of paidResult.rows) {
            const key = `${row.from_person_id}_${row.to_person_id}_${normalizeCurrency(row.currency)}_${Number(row.amount).toFixed(2)}`;
            paidKeys.set(key, (paidKeys.get(key) || 0) + 1);
        }

        // 2. Eliminar deudas anteriores del grupo
        await client.query('DELETE FROM debts WHERE group_id = $1', [groupId]);

        // 3. Obtener personas, gastos y divisiones personalizadas
        const peopleResult = await client.query('SELECT id, name FROM persons WHERE group_id = $1 ORDER BY id', [groupId]);
        const expensesResult = await client.query('SELECT id, person_id, amount, currency FROM expenses WHERE group_id = $1', [groupId]);
        const splitsResult = await client.query(
            `SELECT es.expense_id, es.person_id, es.amount
             FROM expense_splits es
             JOIN expenses e ON es.expense_id = e.id
             WHERE e.group_id = $1`,
            [groupId]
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

        const expensesWithSplits = expensesResult.rows.map(exp => ({
            ...exp,
            amount: parseFloat(exp.amount),
            splits: splitsByExpense.get(exp.id) || []
        }));

        const { debts: allDebts } = computeBalancesAndDebts(peopleResult.rows, expensesWithSplits);

        // 4. Insertar nuevas deudas preservando estado pagado cuando coincida exactamente
        for (const debt of allDebts) {
            const key = `${debt.from_person_id}_${debt.to_person_id}_${debt.currency}_${Number(debt.amount).toFixed(2)}`;
            const remaining = paidKeys.get(key) || 0;
            const isPaid = remaining > 0;
            if (isPaid) {
                paidKeys.set(key, remaining - 1);
            }

            await client.query(
                'INSERT INTO debts (group_id, from_person_id, to_person_id, amount, currency, is_paid) VALUES ($1, $2, $3, $4, $5, $6)',
                [groupId, debt.from_person_id, debt.to_person_id, debt.amount, debt.currency, isPaid]
            );
        }

        await client.query('COMMIT');
    } catch (error) {
        await client.query('ROLLBACK');
        console.error('Error recalculating debts:', error);
        throw error;
    } finally {
        client.release();
    }
};

const toggleDebtPaidStatus = async (req, res) => {
    const { debtId } = req.params;
    try {
        const result = await db.query(
            'UPDATE debts SET is_paid = NOT is_paid WHERE id = $1 RETURNING is_paid, (SELECT g.uuid FROM groups g WHERE g.id = group_id) AS uuid',
            [debtId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Deuda no encontrada.' });
        }
        const { uuid: groupUuid, is_paid } = result.rows[0];
        broadcastToGroup(groupUuid, { type: 'GROUP_UPDATED', uuid: groupUuid, reason: 'Debt status changed' });
        res.status(200).json({ message: 'Estado de la deuda actualizado.', is_paid });
    } catch (error) {
        console.error('Error toggling debt status:', error);
        res.status(500).json({ error: 'Error del servidor.' });
    }
};

module.exports = {
    VALID_CURRENCIES,
    normalizeCurrency,
    computeBalancesAndDebts,
    recalculateAndSaveDebts,
    toggleDebtPaidStatus,
};
