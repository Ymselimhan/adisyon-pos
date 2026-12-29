'use strict';

/**
 * Registers customer and credit (veresiye) transaction routes.
 */
module.exports = function registerCustomerRoutes(app, deps) {
    const {
        sequelize,
        Op,
        Customer,
        Transaction,
        Order,
        OrderItem,
        productLiteInclude,
        parsePageParams,
        authorizeRoles,
        validateTextFields,
    } = deps;

    app.get('/api/customers', authorizeRoles('admin', 'cashier', 'courier'), async (req, res) => {
        try {
            const hasPage = req.query.page !== undefined;
            const { page, limit, offset } = parsePageParams(req.query);
            const search = req.query.search || '';

            let whereClause = {};
            if (search) whereClause.name = { [Op.like]: `%${search}%` };

            if (hasPage) {
                const { count, rows } = await Customer.findAndCountAll({
                    where: whereClause,
                    order: [['name', 'ASC']],
                    limit,
                    offset
                });
                return res.json({
                    customers: rows,
                    totalItems: count,
                    totalPages: Math.ceil(count / limit),
                    currentPage: page
                });
            }

            const customers = await Customer.findAll({
                where: whereClause,
                order: [['name', 'ASC']],
                limit
            });
            res.json(customers);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/customers', authorizeRoles('admin', 'cashier', 'courier'), validateTextFields(['name', 'phone', 'note']), async (req, res) => {
        try {
            const { name, phone, note, initialBalance } = req.body;
            const startBalance = (initialBalance && parseFloat(initialBalance) > 0) ? parseFloat(initialBalance) : 0;

            const customer = await Customer.create({ name, phone, note, balance: startBalance });

            if (startBalance > 0) {
                await Transaction.create({
                    CustomerId: customer.id,
                    type: 'debt',
                    amount: startBalance,
                    description: 'Devir Bakiyesi (Açılış)'
                });
            }

            res.json(customer);
        } catch (error) {
            res.status(400).json({ error: error.message });
        }
    });

    app.get('/api/customers/:id', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        try {
            const customer = await Customer.findByPk(id);
            if (customer) {
                res.json(customer.toJSON());
            } else {
                res.status(404).json({ error: 'Müşteri bulunamadı' });
            }
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.get('/api/customers/:id/transactions', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        const { page, limit, offset } = parsePageParams(req.query);

        try {
            const { count, rows } = await Transaction.findAndCountAll({
                where: { CustomerId: id },
                order: [['createdAt', 'DESC']],
                limit,
                offset
            });

            res.json({
                transactions: rows,
                totalItems: count,
                totalPages: Math.ceil(count / limit),
                currentPage: page
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.get('/api/customers/:id/orders', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        const { page, limit, offset } = parsePageParams(req.query);

        try {
            const { count, rows } = await Order.findAndCountAll({
                where: { CustomerId: id },
                include: [{ model: OrderItem, include: [productLiteInclude] }],
                order: [['createdAt', 'DESC']],
                distinct: true,
                limit,
                offset
            });

            res.json({
                orders: rows,
                totalItems: count,
                totalPages: Math.ceil(count / limit),
                currentPage: page
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/transactions', authorizeRoles('admin', 'cashier'), validateTextFields(['description']), async (req, res) => {
        const { customerId, type, amount, description, paymentMethod } = req.body;

        if (!['debt', 'payment'].includes(type)) {
            return res.status(400).json({ error: 'Geçersiz işlem tipi. "debt" veya "payment" olmalı.' });
        }

        const parsedAmount = parseFloat(amount);
        if (isNaN(parsedAmount) || !isFinite(parsedAmount) || parsedAmount <= 0) {
            return res.status(400).json({ error: 'Geçersiz tutar. Pozitif bir sayı girilmeli.' });
        }

        if (parsedAmount > 1_000_000) {
            return res.status(400).json({ error: 'Tutar çok yüksek (max 1.000.000).' });
        }

        if (!customerId) {
            return res.status(400).json({ error: 'Müşteri ID zorunludur.' });
        }

        const safeDescription = String(description || '').slice(0, 500);
        const safePaymentMethod = type === 'payment'
            ? (['pos', 'credit_card', 'card'].includes(String(paymentMethod || '').toLowerCase()) ? 'pos' : 'cash')
            : null;

        try {
            const newTransaction = await sequelize.transaction(async (transaction) => {
                const customer = await Customer.findByPk(customerId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                if (!customer) return null;

                const created = await Transaction.create({
                    CustomerId: customerId,
                    type,
                    amount: parsedAmount,
                    description: safeDescription,
                    paymentMethod: safePaymentMethod
                }, { transaction });

                if (type === 'debt') {
                    await Customer.increment('balance', { by: parsedAmount, where: { id: customerId }, transaction });
                } else if (type === 'payment') {
                    await Customer.decrement('balance', { by: parsedAmount, where: { id: customerId }, transaction });
                }

                return created;
            });

            if (!newTransaction) {
                return res.status(404).json({ error: 'Müşteri bulunamadı.' });
            }

            res.json(newTransaction);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.put('/api/customers/:id', authorizeRoles('admin', 'cashier'), validateTextFields(['name', 'phone', 'note']), async (req, res) => {
        const { id } = req.params;
        const { name, phone, note } = req.body;
        try {
            const customer = await Customer.findByPk(id);
            if (!customer) return res.status(404).json({ error: 'Müşteri bulunamadı' });

            if (name) customer.name = name;
            if (phone !== undefined) customer.phone = phone;
            if (note !== undefined) customer.note = note;

            await customer.save();
            res.json(customer);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.delete('/api/customers/:id', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        try {
            await Transaction.destroy({ where: { CustomerId: id } });
            await Customer.destroy({ where: { id } });
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });
};
