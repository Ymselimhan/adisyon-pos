'use strict';

/**
 * Registers courier and cashier-courier management routes.
 */
module.exports = function registerCourierRoutes(app, deps) {
    const {
        sequelize, Op, Order, OrderItem, Table, User, Customer, Transaction, Expense, CourierTransaction,
        productLiteInclude, authorizeRoles, emitUpdate, emptyOrDestroyTable,
        toFiniteAmount, getCourierOrderCashPos, paymentLocks, courierResetLocks,
    } = deps;

    // --- KURYE API ---

    // Müsait Siparişler (Hazır olan paket servisler) ve Kuryenin Kendi Üzerindeki Siparişler
    app.get('/api/courier/orders', authorizeRoles('courier', 'admin', 'cashier'), async (req, res) => {
        try {
            const userId = req.user.id;
            // Havuzdaki Siparişler: Paket masasında olan ve pending/ready/served olanlar
            const poolOrders = await Order.findAll({
                where: {
                    status: ['pending', 'ready', 'served'],
                    CourierId: null
                },
                include: [
                    { model: Table, where: { name: { [Op.iLike]: 'Paket%' } } },
                    { model: OrderItem, include: [productLiteInclude] },
                    { model: Customer }
                ]
            });

            // Kuryenin Üzerindeki Siparişler
            const myOrders = await Order.findAll({
                where: {
                    CourierId: userId,
                    status: ['on_the_way', 'delivered'] // delivered is awaiting cashier approval
                },
                include: [
                    { model: Table },
                    { model: OrderItem, include: [productLiteInclude] },
                    { model: Customer }
                ]
            });

            res.json({ pool: poolOrders, myOrders });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Siparişi Üzerine Al
    app.post('/api/courier/orders/:id/take', authorizeRoles('courier', 'admin'), async (req, res) => {
        try {
            const order = await sequelize.transaction(async (transaction) => {
                const lockedOrder = await Order.findByPk(req.params.id, {
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                if (!lockedOrder) {
                    const error = new Error('Sipariş bulunamadı');
                    error.status = 404;
                    throw error;
                }
                const table = lockedOrder.TableId
                    ? await Table.findByPk(lockedOrder.TableId, { attributes: ['id', 'name'], transaction })
                    : null;
                if (!table || !/^paket/i.test(table.name || '')) {
                    const error = new Error('Yalnızca paket servis siparişleri kurye tarafından alınabilir.');
                    error.status = 400;
                    throw error;
                }
                if (lockedOrder.CourierId || !['pending', 'ready', 'served'].includes(lockedOrder.status)) {
                    const error = new Error('Sipariş artık kurye havuzunda değil.');
                    error.status = 409;
                    throw error;
                }

                lockedOrder.CourierId = req.user.id;
                lockedOrder.status = 'on_the_way';
                await lockedOrder.save({ transaction });
                return lockedOrder;
            });

            emitUpdate();
            res.json({ success: true, order });
        } catch (err) {
            res.status(err.status || 500).json({ error: err.message });
        }
    });

    // Kasiyer/Admin: Paket Siparişini Kuryeye Çıkar ("Kurye Pakete Çıktı") veya Geri Al
    app.post('/api/cashier/orders/:id/assign-courier', authorizeRoles('cashier', 'admin'), async (req, res) => {
        try {
            const { courierId, unassign } = req.body || {};
            const order = await sequelize.transaction(async (transaction) => {
                const lockedOrder = await Order.findByPk(req.params.id, {
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                if (!lockedOrder) {
                    const error = new Error('Sipariş bulunamadı');
                    error.status = 404;
                    throw error;
                }
                if (['paid', 'cancelled', 'completed'].includes(lockedOrder.status)) {
                    const error = new Error('Bu sipariş artık güncellenemez.');
                    error.status = 409;
                    throw error;
                }
                const assignedTable = await Table.findByPk(lockedOrder.TableId, { attributes: ['id', 'name'], transaction });
                if (!unassign && !/^paket/i.test(assignedTable?.name || '')) {
                    const error = new Error('Yalnızca paket masalarına kurye atanabilir.');
                    error.status = 400;
                    throw error;
                }

                if (unassign) {
                    const orderItems = await OrderItem.findAll({
                        where: { OrderId: lockedOrder.id },
                        transaction
                    });
                    const allDelivered = orderItems.length > 0 && orderItems.every(it => (it.deliveredQuantity || 0) >= it.quantity);
                    const allPrepared = orderItems.length > 0 && orderItems.every(it => (it.preparedQuantity || 0) >= it.quantity);
                    lockedOrder.CourierId = null;
                    lockedOrder.status = allDelivered ? 'served' : (allPrepared ? 'ready' : 'pending');
                } else if (courierId === null || courierId === undefined || courierId === '') {
                    // "🛵 Kasiyer Gitti" — kurye atamadan paketi yola çıkar
                    lockedOrder.CourierId = null;
                    lockedOrder.status = 'on_the_way';
                } else {
                    const parsedCourierId = Number(courierId);
                    if (!Number.isInteger(parsedCourierId) || parsedCourierId <= 0) {
                        const error = new Error('Geçerli bir kurye seçilmelidir.');
                        error.status = 400;
                        throw error;
                    }
                    const courierUser = await User.findOne({
                        where: { id: parsedCourierId, role: 'courier' },
                        attributes: ['id'],
                        transaction
                    });
                    if (!courierUser) {
                        const error = new Error('Seçilen kullanıcı geçerli bir kurye değil.');
                        error.status = 400;
                        throw error;
                    }
                    lockedOrder.CourierId = parsedCourierId;
                    lockedOrder.status = 'on_the_way';
                }
                await lockedOrder.save({ transaction });
                return lockedOrder;
            });

            emitUpdate();
            res.json({ success: true, order });
        } catch (err) {
            res.status(err.status || 500).json({ error: err.message });
        }
    });

    // Siparişi Teslim Edildi İşaretle ve Ödemeyi Gir
    app.post('/api/courier/orders/:id/deliver', authorizeRoles('courier', 'admin'), async (req, res) => {
        const orderId = String(req.params.id);
        if (paymentLocks.has(orderId)) {
            return res.status(409).json({ error: 'Bu sipariş için zaten bir teslimat/ödeme işlemi sürüyor.' });
        }
        paymentLocks.add(orderId);

        try {
            const { paymentMethod, customerId } = req.body || {}; // 'cash', 'pos', 'credit_card', 'veresiye', 'credit'
            const ALLOWED_DELIVER_METHODS = ['cash', 'pos', 'credit_card', 'veresiye', 'credit'];
            if (!paymentMethod || typeof paymentMethod !== 'string' || !ALLOWED_DELIVER_METHODS.includes(paymentMethod)) {
                return res.status(400).json({ error: 'Geçersiz ödeme yöntemi.' });
            }

            const userRole = String(req.user.role || '').toLowerCase();
            const isCredit = paymentMethod === 'veresiye' || paymentMethod === 'credit';

            const order = await sequelize.transaction(async (t) => {
                const lockedOrder = await Order.findByPk(req.params.id, {
                    transaction: t,
                    lock: t.LOCK.UPDATE
                });
                if (!lockedOrder) {
                    const err = new Error('Sipariş bulunamadı');
                    err.status = 404;
                    throw err;
                }
                if (userRole !== 'admin' && userRole !== 'root' && lockedOrder.CourierId !== req.user.id) {
                    const err = new Error('Bu sipariş size ait değil');
                    err.status = 403;
                    throw err;
                }
                if (['paid', 'cancelled'].includes(lockedOrder.status)) {
                    const err = new Error('Bu sipariş zaten kapatılmış veya iptal edilmiş.');
                    err.status = 400;
                    throw err;
                }
                if (userRole === 'courier' && lockedOrder.status !== 'on_the_way') {
                    const err = new Error('Yalnızca yoldaki siparişler teslim edilebilir.');
                    err.status = 400;
                    throw err;
                }

                if (isCredit) {
                    const rawCustomerId = (customerId !== undefined && customerId !== null && customerId !== '')
                        ? customerId
                        : lockedOrder.CustomerId;
                    const targetCustomerId = Number(rawCustomerId);
                    if (!Number.isInteger(targetCustomerId) || targetCustomerId <= 0) {
                        const err = new Error('Veresiye teslimatı için geçerli bir müşteri seçimi zorunlu.');
                        err.status = 400;
                        throw err;
                    }
                    const customer = await Customer.findByPk(targetCustomerId, { transaction: t });
                    if (!customer) {
                        const err = new Error('Seçilen müşteri bulunamadı.');
                        err.status = 400;
                        throw err;
                    }
                    const netAmount = Math.max(0, (parseFloat(lockedOrder.totalAmount) || 0) - (parseFloat(lockedOrder.discount) || 0));
                    await Transaction.create({
                        CustomerId: targetCustomerId,
                        type: 'debt',
                        amount: netAmount,
                        description: `Paket Teslimat - Sipariş: ${lockedOrder.id}`
                    }, { transaction: t });
                    await Customer.increment('balance', { by: netAmount, where: { id: targetCustomerId }, transaction: t });
                    await lockedOrder.update({
                        status: 'paid',
                        paymentMethod: 'veresiye',
                        CustomerId: targetCustomerId,
                        UserId: req.user.id,
                        lastUpdatedBy: req.user.username || null
                    }, { transaction: t });
                } else {
                    await lockedOrder.update({
                        status: 'paid',
                        paymentMethod,
                        UserId: req.user.id,
                        lastUpdatedBy: req.user.username || null
                    }, { transaction: t });
                }

                if (lockedOrder.TableId) {
                    await emptyOrDestroyTable(lockedOrder.TableId, t);
                }
                return lockedOrder;
            });

            emitUpdate();
            res.json({ success: true, order });
        } catch (err) {
            res.status(err.status || 500).json({ error: err.message });
        } finally {
            paymentLocks.delete(orderId);
        }
    });

    // Kurye Finans: Günlük özet
    app.get('/api/courier/finances', authorizeRoles('courier', 'admin', 'cashier'), async (req, res) => {
        try {
            const requestedCourierId = req.query.courierId;
            if (req.user.role === 'courier' && requestedCourierId && String(requestedCourierId) !== String(req.user.id)) {
                return res.status(403).json({ error: 'Başka bir kuryenin finans bilgisine erişemezsiniz.' });
            }
            const courierId = requestedCourierId || req.user.id;

            const today = new Date();
            today.setHours(0,0,0,0);

            // En son yapılan sıfırlama işlemini bul (Eğer bugün yapıldıysa)
            const lastResetTx = await CourierTransaction.findOne({
                where: {
                    UserId: courierId,
                    description: { [Op.like]: '%(Sıfırlama)%' },
                    createdAt: { [Op.gte]: today }
                },
                order: [['createdAt', 'DESC']]
            });

            // Eğer bugün sıfırlandıysa, sadece sıfırlamadan SONRAKİ işlemleri getir
            const timeFilter = lastResetTx ? { [Op.gt]: lastResetTx.createdAt } : { [Op.gte]: today };

            // Bozukluk ve Harcamalar
            const txs = await CourierTransaction.findAll({
                where: { UserId: courierId, createdAt: timeFilter }
            });

            // Teslim Edilen Tüm Siparişler (Nakit ve POS ayırımı için)
            // Sipariş resetten önce açılıp resetten sonra teslim edilmiş olabileceği için updatedAt kullanılır
            const orders = await Order.findAll({
                where: {
                    CourierId: courierId,
                    status: ['delivered', 'paid'],
                    updatedAt: timeFilter
                }
            });

            const totalCashIn = txs.filter(t => t.type === 'cash_in').reduce((s,t) => s + toFiniteAmount(t.amount), 0);
            const totalExpense = txs.filter(t => t.type === 'expense').reduce((s,t) => s + toFiniteAmount(t.amount), 0);

            // Sadece Nakit ve POS Olanlar (indirim ve split ödemeleri dikkate alarak; veresiye/credit hariç)
            let totalCollected = 0;
            let totalCollectedPos = 0;
            for (const o of orders) {
                const { cash, pos } = getCourierOrderCashPos(o);
                totalCollected += cash;
                totalCollectedPos += pos;
            }

            // Kurye sadece NAKİT üzerinden hesap verir
            const currentBalance = totalCashIn + totalCollected - totalExpense;

            res.json({
                transactions: txs,
                orders,
                totalCashIn,
                totalExpense,
                totalCollected,
                totalCollectedPos,
                currentBalance
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Kurye Harcama Ekle
    app.post('/api/courier/expenses', authorizeRoles('courier', 'admin', 'cashier'), async (req, res) => {
        try {
            const { amount, description } = req.body || {};
            const parsedAmount = Number(amount);
            if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
                return res.status(400).json({ error: 'Harcama tutarı sıfırdan büyük bir sayı olmalıdır.' });
            }
            const cleanDesc = typeof description === 'string' ? description.trim() : '';
            if (cleanDesc.length > 200) {
                return res.status(400).json({ error: 'Açıklama en fazla 200 karakter olabilir.' });
            }
            if (/(sıfırlama|sifirlama)/i.test(cleanDesc)) {
                return res.status(400).json({ error: 'Açıklamada sıfırlama ifadesi kullanılamaz.' });
            }
            const tx = await CourierTransaction.create({
                UserId: req.user.id,
                type: 'expense',
                amount: parsedAmount,
                description: cleanDesc || null
            });
            res.json(tx);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Kasiyer Kuryeye Bozukluk Verir
    app.post('/api/cashier/couriers/:id/cash-in', authorizeRoles('admin', 'cashier'), async (req, res) => {
        try {
            const { amount, description } = req.body || {};
            const parsedAmount = Number(amount);
            if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
                return res.status(400).json({ error: 'Bozukluk tutarı sıfırdan büyük bir sayı olmalıdır.' });
            }
            const courier = await User.findOne({ where: { id: req.params.id, role: 'courier' }, attributes: ['id'] });
            if (!courier) {
                return res.status(404).json({ error: 'Kurye bulunamadı.' });
            }
            const tx = await CourierTransaction.create({
                UserId: courier.id,
                type: 'cash_in',
                amount: parsedAmount,
                description
            });
            emitUpdate();
            res.json(tx);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Kasiyer Kurye Listesini Alır (mali bilgilerle birlikte)
    app.get('/api/cashier/couriers', authorizeRoles('admin', 'cashier'), async (req, res) => {
        try {
            const couriers = await User.findAll({ where: { role: 'courier' }, attributes: ['id', 'username', 'color'] });

            const today = new Date();
            today.setHours(0,0,0,0);

            // Her kurye için mali bilgileri de çek
            const couriersWithFinances = await Promise.all(couriers.map(async (c) => {
                const lastResetTx = await CourierTransaction.findOne({
                    where: {
                        UserId: c.id,
                        description: { [Op.like]: '%(Sıfırlama)%' },
                        createdAt: { [Op.gte]: today }
                    },
                    order: [['createdAt', 'DESC']]
                });
                const timeFilter = lastResetTx ? { [Op.gt]: lastResetTx.createdAt } : { [Op.gte]: today };

                const txs = await CourierTransaction.findAll({
                    where: { UserId: c.id, createdAt: timeFilter }
                });

                const orders = await Order.findAll({
                    where: {
                        CourierId: c.id,
                        status: ['delivered', 'paid'],
                        updatedAt: timeFilter
                    },
                    include: [{ model: Table, attributes: ['id', 'name'] }]
                });

                const activeOrders = await Order.findAll({
                    where: {
                        CourierId: c.id,
                        status: ['on_the_way']
                    }
                });

                const totalCashIn = txs.filter(t => t.type === 'cash_in').reduce((s,t) => s + toFiniteAmount(t.amount), 0);
                const totalExpense = txs.filter(t => t.type === 'expense').reduce((s,t) => s + toFiniteAmount(t.amount), 0);
                let totalCollected = 0;
                let totalCollectedPos = 0;
                const ordersWithNet = orders.map(o => {
                    const { cash, pos } = getCourierOrderCashPos(o);
                    totalCollected += cash;
                    totalCollectedPos += pos;
                    const netAmount = Math.max(0, (parseFloat(o.totalAmount) || 0) - (parseFloat(o.discount) || 0));
                    return { ...o.toJSON(), netAmount };
                });
                const currentBalance = totalCashIn + totalCollected - totalExpense;

                return {
                    id: c.id,
                    username: c.username,
                    color: c.color || '#38bdf8',
                    finances: {
                        totalCashIn,
                        totalExpense,
                        totalCollected,
                        totalCollectedPos,
                        currentBalance,
                        activeOrderCount: activeOrders.length,
                        deliveredOrderCount: orders.length,
                        transactions: txs,
                        orders: ordersWithNet
                    }
                };
            }));

            res.json(couriersWithFinances);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Kasiyer Kurye Rengi Güncelleme
    app.put('/api/cashier/couriers/:id/color', authorizeRoles('admin', 'cashier'), async (req, res) => {
        try {
            const { color } = req.body;
            if (!color || typeof color !== 'string') {
                return res.status(400).json({ error: 'Geçerli bir renk seçilmedi.' });
            }
            await User.update({ color }, { where: { id: req.params.id, role: 'courier' } });
            emitUpdate();
            res.json({ success: true, color });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Kasiyer Kurye'yi Sıfırla - Kuryenin hesabını (bakiyesini) sıfırlar ve masaları temizler
    app.post('/api/cashier/couriers/:id/reset', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const lockKey = String(req.params.id);
        if (courierResetLocks.has(lockKey)) {
            return res.status(409).json({ error: 'Bu kurye için sıfırlama işlemi zaten sürüyor.' });
        }
        courierResetLocks.add(lockKey);

        try {
            const courier = await User.findOne({ where: { id: req.params.id, role: 'courier' }, attributes: ['id'] });
            if (!courier) {
                return res.status(404).json({ error: 'Kurye bulunamadı.' });
            }
            const courierId = courier.id;

            const { balance, clearedTablesCount } = await sequelize.transaction(async (transaction) => {
                // 1. Kuryenin Finansal Bakiyesini Hesapla ve Sıfırla (Zaman filtresi)
                const today = new Date();
                today.setHours(0,0,0,0);

                const lastResetTx = await CourierTransaction.findOne({
                    where: {
                        UserId: courierId,
                        description: { [Op.like]: '%(Sıfırlama)%' },
                        createdAt: { [Op.gte]: today }
                    },
                    order: [['createdAt', 'DESC']],
                    transaction
                });
                const timeFilter = lastResetTx ? { [Op.gt]: lastResetTx.createdAt } : { [Op.gte]: today };

                // 2. Masaları Temizle (Kuryenin teslim ettiği ilgili vardiyadaki masalar)
                const paidOrders = await Order.findAll({
                    where: {
                        CourierId: courierId,
                        status: 'paid',
                        updatedAt: timeFilter,
                        TableId: { [Op.ne]: null }
                    },
                    attributes: ['TableId'],
                    transaction
                });

                const uniqueTableIds = [...new Set(paidOrders.map(o => o.TableId).filter(Boolean))];
                let cleared = 0;
                for (const tableId of uniqueTableIds) {
                    const table = await Table.findByPk(tableId, { transaction });
                    if (!table || table.status !== 'occupied') continue;
                    const activeOrderCount = await Order.count({
                        where: {
                            TableId: tableId,
                            status: { [Op.notIn]: ['paid', 'cancelled'] }
                        },
                        transaction
                    });
                    if (activeOrderCount === 0) {
                        await emptyOrDestroyTable(tableId, transaction);
                        cleared++;
                    }
                }

                const txs = await CourierTransaction.findAll({
                    where: { UserId: courierId, createdAt: timeFilter },
                    transaction
                });
                const orders = await Order.findAll({
                    where: { CourierId: courierId, status: ['delivered', 'paid'], updatedAt: timeFilter },
                    transaction
                });

                const totalCashIn = txs.filter(t => t.type === 'cash_in').reduce((s,t) => s + toFiniteAmount(t.amount), 0);
                const totalExpense = txs.filter(t => t.type === 'expense').reduce((s,t) => s + toFiniteAmount(t.amount), 0);
                const totalCollected = orders.reduce((s, o) => s + getCourierOrderCashPos(o).cash, 0);

                // Finans ekranındaki bakiye formülüyle aynı olmalı: kurye kasasında
                // bulunan para = verilen bozukluk + nakit tahsilat - harcama.
                const calcBalance = totalCashIn + totalCollected - totalExpense;

                if (calcBalance > 0) {
                    await CourierTransaction.create({
                        UserId: courierId,
                        type: 'expense',
                        amount: calcBalance,
                        description: 'Kasiyere Nakit Teslimi (Sıfırlama)'
                    }, { transaction });
                } else if (calcBalance < 0) {
                    await CourierTransaction.create({
                        UserId: courierId,
                        type: 'cash_in',
                        amount: Math.abs(calcBalance),
                        description: 'Kasiyerden Kuryeye Açığı Kapatma (Sıfırlama)'
                    }, { transaction });
                } else {
                    // Sadece sayaçları sıfırlamak için dummy kayıt
                    await CourierTransaction.create({
                        UserId: courierId,
                        type: 'expense',
                        amount: 0,
                        description: 'Sayaç Sıfırlama (Sıfırlama)'
                    }, { transaction });
                }

                return { balance: calcBalance, clearedTablesCount: cleared };
            });

            emitUpdate();
            res.json({ success: true, message: `Kurye sıfırlandı. (Bakiye düzeltmesi: ${balance} TL, Temizlenen masa: ${clearedTablesCount})` });
        } catch (err) {
            res.status(err.status || 500).json({ error: err.message });
        } finally {
            courierResetLocks.delete(lockKey);
        }
    });

    // --- KURYE API SONU ---
};
