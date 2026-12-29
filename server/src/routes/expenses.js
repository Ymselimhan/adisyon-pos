'use strict';

/**
 * Registers expense management routes (/api/expenses/*).
 */
module.exports = function registerExpenseRoutes(app, deps) {
    const {
        Op,
        Expense,
        parsePageParams,
        authorizeRoles,
        validateTextFields,
    } = deps;

    app.get('/api/expenses', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { startDate, endDate } = req.query;
        try {
            let where = {};
            if (startDate && endDate) {
                where.date = { [Op.between]: [startDate, endDate] };
            } else if (startDate) {
                where.date = startDate;
            }

            const { page: pageVal, limit: limitVal, offset } = parsePageParams(req.query);

            const { count, rows } = await Expense.findAndCountAll({
                where,
                order: [['date', 'DESC'], ['createdAt', 'DESC']],
                limit: limitVal,
                offset: offset
            });

            res.json({
                expenses: rows,
                totalItems: count,
                totalPages: Math.ceil(count / limitVal),
                currentPage: pageVal
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/expenses', authorizeRoles('admin', 'cashier'), validateTextFields(['description', 'category']), async (req, res) => {
        const { description, amount, category, date } = req.body;
        try {
            const newExpense = await Expense.create({
                description,
                amount,
                category: category || 'Genel',
                date: date || new Date().toISOString().split('T')[0]
            });
            res.json(newExpense);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.delete('/api/expenses/:id', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        try {
            await Expense.destroy({ where: { id } });
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });
};
