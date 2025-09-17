const db = require('../db');
const { broadcastToGroup } = require('../services/notificationService');

const recalculateAndSaveDebts = async (groupId) => {
    const client = await db.pool.connect();

    try {
        await client.query('BEGIN');

        // 1. Delete old debts for the group
        await client.query('DELETE FROM debts WHERE group_id = $1', [groupId]);

        // 2. Get people and expenses
        const peopleResult = await client.query('SELECT id FROM persons WHERE group_id = $1', [groupId]);
        const expensesResult = await client.query('SELECT person_id, amount, currency FROM expenses WHERE group_id = $1', [groupId]);

        const people = peopleResult.rows;
        const expenses = expensesResult.rows;

        if (people.length < 2 || expenses.length === 0) {
            await client.query('COMMIT');
            return; // No debts to calculate
        }

        // 3. Group expenses by currency
        const expensesByCurrency = expenses.reduce((acc, expense) => {
            const currency = expense.currency || '$';
            if (!acc[currency]) {
                acc[currency] = [];
            }
            acc[currency].push(expense);
            return acc;
        }, {});

        const allDebts = [];

        // 4. Calculate debts for each currency
        for (const currency in expensesByCurrency) {
            const currencyExpenses = expensesByCurrency[currency];
            const balances = new Map(people.map(p => [p.id, 0]));

            currencyExpenses.forEach(expense => {
                if (balances.has(expense.person_id)) {
                    balances.set(expense.person_id, balances.get(expense.person_id) + parseFloat(expense.amount));
                }
            });

            const totalSpent = currencyExpenses.reduce((sum, exp) => sum + parseFloat(exp.amount), 0);
            const share = totalSpent / people.length;

            people.forEach(person => {
                balances.set(person.id, balances.get(person.id) - share);
            });

            const debtors = [];
            const creditors = [];
            for (const [personId, balance] of balances.entries()) {
                if (balance < -0.01) {
                    debtors.push({ id: personId, amount: -balance });
                } else if (balance > 0.01) {
                    creditors.push({ id: personId, amount: balance });
                }
            }

            let i = 0, j = 0;
            while (i < debtors.length && j < creditors.length) {
                const debtor = debtors[i];
                const creditor = creditors[j];
                const amount = Math.min(debtor.amount, creditor.amount);

                allDebts.push({ from_person_id: debtor.id, to_person_id: creditor.id, amount, currency });

                debtor.amount -= amount;
                creditor.amount -= amount;

                if (debtor.amount < 0.01) i++;
                if (creditor.amount < 0.01) j++;
            }
        }

        // 5. Insert new debts
        if (allDebts.length > 0) {
            for (const debt of allDebts) {
                await client.query(
                    'INSERT INTO debts (group_id, from_person_id, to_person_id, amount, currency) VALUES ($1, $2, $3, $4, $5)',
                    [groupId, debt.from_person_id, debt.to_person_id, debt.amount, debt.currency]
                );
            }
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
        const result = await db.query('UPDATE debts SET is_paid = NOT is_paid WHERE id = $1 RETURNING (SELECT g.uuid FROM groups g WHERE g.id = group_id)', [debtId]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Deuda no encontrada.' });
        }
        const groupUuid = result.rows[0].uuid;
        broadcastToGroup(groupUuid, { type: 'GROUP_UPDATED', uuid: groupUuid, reason: 'Debt status changed' });
        res.status(200).json({ message: 'Estado de la deuda actualizado.' });
    } catch (error) {
        console.error('Error toggling debt status:', error);
        res.status(500).json({ error: 'Error del servidor.' });
    }
};

module.exports = {
    recalculateAndSaveDebts,
    toggleDebtPaidStatus,
};