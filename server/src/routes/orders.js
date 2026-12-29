'use strict';

/**
 * Registers order lifecycle, payment, split-payment, item transfer, and history routes.
 */
module.exports = function registerOrderRoutes(app, deps) {
    const {
        sequelize, Op, Order, OrderItem, Table, Product, Category, User, Customer, Transaction, Setting,
        productLiteInclude, productWithCategoryLiteInclude, parsePageParams,
        authorizeRoles, validateTextFields, emitUpdate, emptyOrDestroyTable,
        paymentLocks, getCachedSettingsMap, getSettingValue, applyRounding, updateRecipeStockForProduct,
    } = deps;

    // GÜNLÜK GEÇMİŞ SİPARİŞLER (Bugünkü İşlemler)
    app.get('/api/orders/history', authorizeRoles('admin', 'cashier', 'waiter', 'kitchen', 'courier'), async (req, res) => {
        try {
            // History includes nested items, so keep both response size and
            // database OFFSET work bounded by the shared pagination policy.
            const { page, limit, offset } = parsePageParams(req.query, 20, 100);

            const startOfDay = new Date();
            startOfDay.setHours(0, 0, 0, 0);
            const endOfDay = new Date();
            endOfDay.setHours(23, 59, 59, 999);

            const { count, rows } = await Order.findAndCountAll({
                where: {
                    status: ['completed', 'paid', 'cancelled'],
                    updatedAt: { [Op.between]: [startOfDay, endOfDay] }
                },
                include: [
                    { model: Table },
                    { model: User, attributes: ['id', 'username'] },
                    { model: OrderItem, include: [productLiteInclude] }
                ],
                order: [['updatedAt', 'DESC']],
                limit,
                offset,
                distinct: true
            });

            const canViewTurnover = ['admin', 'root', 'cashier'].includes(req.user?.role);

            let dailyTurnover = 0;
            let dailyCash = 0;
            let dailyPos = 0;

            if (canViewTurnover) {
                const todaysOrders = await Order.findAll({
                    where: {
                        status: 'paid',
                        updatedAt: { [Op.between]: [startOfDay, endOfDay] }
                    },
                    attributes: ['totalAmount', 'discount', 'paymentMethod', 'payments']
                });

                todaysOrders.forEach(order => {
                    const amount = Math.max(0, (parseFloat(order.totalAmount) || 0) - (parseFloat(order.discount) || 0));
                    dailyTurnover += amount;

                    if (order.paymentMethod === 'split' && order.payments) {
                        try {
                            let parsedPayments = typeof order.payments === 'string' ? JSON.parse(order.payments) : order.payments;
                            if (Array.isArray(parsedPayments)) {
                                parsedPayments.forEach(p => {
                                    const pAmount = parseFloat(p.amount) || 0;
                                    if (p.method === 'cash' || p.method === 'nakit') dailyCash += pAmount;
                                    else if (p.method === 'pos' || p.method === 'kart' || p.method === 'credit_card') dailyPos += pAmount;
                                });
                            }
                        } catch (e) { console.error(e) }
                    } else if (order.paymentMethod === 'pos' || order.paymentMethod === 'kart' || order.paymentMethod === 'credit_card') {
                        dailyPos += amount;
                    } else if (order.paymentMethod === 'cash' || order.paymentMethod === 'nakit' || !order.paymentMethod) {
                        dailyCash += amount;
                    }
                });
            }

            res.json({
                orders: rows,
                totalItems: count,
                totalPages: Math.ceil(count / limit),
                currentPage: page,
                dailyTurnover,
                dailyCash,
                dailyPos
            });
        } catch (error) {
            console.error('History API Error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Hızlı Sipariş Ekleme (Order Creation + Item Addition + Fetch)

    // Personel tarafından ürün eklenen iki endpoint'in ortak atomik yazma yolu.
    // Masa satırı önce kilitlendiği için aynı masadaki istekler kayıp update üretmez.
    const addProductToOrder = async ({
        tableId,
        orderId,
        productId,
        quantity,
        userId,
        role,
        username,
        createIfMissing,
        fastAddMode
    }) => {
        const qty = quantity == null || quantity === '' ? 1 : Number(quantity);
        if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) {
            return { error: 'quantity 0 ile 1000 arasında geçerli bir sayı olmalıdır.', status: 400 };
        }

        const [roundingRule, stockEnabled] = await Promise.all([
            getSettingValue('roundingRule').then(value => value || '5.00'),
            getSettingValue('enableStockTracking').then(value => value === undefined ? true : value === 'true')
        ]);

        return sequelize.transaction(async (transaction) => {
            let lockedTable;
            let order;

            if (orderId) {
                // OrderId'den masayı bul, sonra ortak kilit sırasıyla masa ve order'ı kilitle.
                const orderIdentity = await Order.findByPk(orderId, {
                    attributes: ['id', 'TableId'],
                    transaction
                });
                if (!orderIdentity) return { error: 'Sipariş bulunamadı', status: 404 };

                lockedTable = await Table.findByPk(orderIdentity.TableId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                order = await Order.findByPk(orderId, { transaction, lock: transaction.LOCK.UPDATE });
            } else {
                lockedTable = await Table.findByPk(tableId, {
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                if (!lockedTable) return { error: 'Masa bulunamadı', status: 404 };

                order = await Order.findOne({
                    where: { TableId: lockedTable.id, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });
                if (!order && createIfMissing) {
                    let validUserId = null;
                    if (userId) {
                        const userExists = await sequelize.models.User.findByPk(userId, { transaction });
                        if (userExists) validUserId = userId;
                    }
                    order = await Order.create({
                        TableId: lockedTable.id,
                        status: 'pending',
                        UserId: validUserId,
                        isSeenByWaiter: true,
                        isSeenByCashier: true,
                        isSeenByKitchen: true
                    }, { transaction });
                }
            }

            if (!order) return { error: 'Sipariş bulunamadı', status: 404 };
            if (['paid', 'cancelled', 'completed'].includes(order.status)) {
                return { error: 'Ödenmiş, iptal edilmiş veya kapatılmış siparişe ürün eklenemez.', status: 400 };
            }

            // Stok güncellemesi ile item yazımını aynı transaction'da yap.
            const product = await Product.findByPk(productId, {
                attributes: ['id', 'price', 'stock', 'unit'],
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            if (!product) return { error: 'Ürün bulunamadı', status: 404 };
            if (product.unit !== 'kg' && !Number.isInteger(qty)) {
                return { error: 'Bu ürün için miktar tam sayı olmalıdır.', status: 400 };
            }

            const existingItem = await OrderItem.findOne({
                where: { OrderId: order.id, ProductId: product.id },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            if (existingItem) {
                await existingItem.update({ quantity: Number(existingItem.quantity) + qty }, { transaction });
            } else {
                await OrderItem.create({
                    OrderId: order.id,
                    ProductId: product.id,
                    quantity: qty,
                    price: product.price
                }, { transaction });
            }

            if (stockEnabled) {
                await product.decrement('stock', { by: qty, transaction });
                await updateRecipeStockForProduct(productId, qty, true, transaction);
            }

            const [sumRow] = await sequelize.query(
                'SELECT COALESCE(SUM(price * quantity), 0) AS total FROM "OrderItems" WHERE "OrderId" = :orderId',
                {
                    replacements: { orderId: order.id },
                    type: sequelize.QueryTypes.SELECT,
                    transaction
                }
            );
            const total = applyRounding(Number.parseFloat(sumRow?.total) || 0, roundingRule);
            const updateData = { totalAmount: total, lastUpdatedBy: username || null };

            // Yeni ürün eklendiğinde eğer sipariş hazır veya teslim edilmiş (gitti) olarak işaretlendiyse, 
            // mutfağa tekrar düşmesi için statüsünü 'pending'e (bekliyor) çek.
            if (order.status === 'ready' || order.status === 'served') {
                updateData.status = 'pending';
            }

            if (role === 'waiter') {
                updateData.isSeenByWaiter = true;
                updateData.isSeenByCashier = order.isSeenByCashier;
                updateData.isSeenByKitchen = false;
            } else if (fastAddMode && (role === 'cashier' || role === 'admin')) {
                updateData.isSeenByCashier = true;
                updateData.isSeenByWaiter = false;
                updateData.isSeenByKitchen = false;
            } else {
                updateData.isSeenByWaiter = false;
                updateData.isSeenByCashier = false;
                updateData.isSeenByKitchen = false;
            }

            await order.update(updateData, { transaction });
            await lockedTable.update({ status: 'occupied' }, { transaction });

            const orderWithItems = await Order.findByPk(order.id, {
                include: [{ model: OrderItem, include: [productLiteInclude] }],
                order: [[OrderItem, 'createdAt', 'ASC']],
                transaction
            });
            return { order: orderWithItems, total };
        });
    };

    // Görüldü Olarak İşaretle
    app.post('/api/orders/:orderId/mark-seen', async (req, res) => {
        const { orderId } = req.params;
        const { role } = req.body; // 'waiter', 'cashier', 'kitchen'
        try {
            const requestedRole = String(role || '').toLowerCase();
            const userRole = String(req.user?.role || '').toLowerCase();
            if (!['waiter', 'cashier', 'kitchen'].includes(requestedRole)) {
                return res.status(400).json({ error: 'Geçersiz rol.' });
            }
            if (!['admin', 'root'].includes(userRole) && !(userRole === 'courier' && requestedRole === 'waiter') && !(userRole === 'cashier' && requestedRole === 'kitchen') && userRole !== requestedRole) {
                return res.status(403).json({ error: 'Başka bir rolün bildirimlerini güncelleyemezsiniz.' });
            }
            const order = await Order.findByPk(orderId);
            if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı' });

            if (requestedRole === 'waiter') await order.update({ isSeenByWaiter: true });
            else if (requestedRole === 'cashier') await order.update({ isSeenByCashier: true });
            else if (requestedRole === 'kitchen') await order.update({ isSeenByKitchen: true });

            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/tables/:tableId/fast-add', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { tableId } = req.params;
        const { productId, quantity, userId } = req.body;

        try {
            const result = await addProductToOrder({
                tableId,
                productId,
                quantity,
                userId,
                role: req.user?.role,
                username: req.user?.username,
                createIfMissing: true,
                fastAddMode: true
            });
            if (result.error) return res.status(result.status).json({ error: result.error });

            if (typeof emitUpdate === 'function') emitUpdate();
            res.json({ success: true, order: result.order });

        } catch (error) {
            console.error("FAST-ADD ERROR:", error);
            res.status(500).json({ error: error.message });
        }
    });

    // Siparişe ürün ekle (S4: yetkilendirme eklendi — yetkisiz roller erişemez)
    app.post('/api/orders/:orderId/items', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { orderId } = req.params;
        const { productId, quantity } = req.body;

        try {
            const result = await addProductToOrder({
                orderId,
                productId,
                quantity,
                role: req.user?.role,
                username: req.user?.username,
                createIfMissing: false,
                fastAddMode: false
            });
            if (result.error) return res.status(result.status).json({ error: result.error });
            if (typeof emitUpdate === 'function') emitUpdate();
            res.json({ success: true, order: result.order });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });


    // Sipariş Notunu Güncelle (S5: yetkilendirme eklendi)
    app.put('/api/orders/:orderId/note', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), validateTextFields(['note']), async (req, res) => {
        try {
            const order = await Order.findByPk(req.params.orderId);
            if (order) {
                await order.update({ note: req.body.note, lastUpdatedBy: req.user?.username || null });
                if (typeof emitUpdate === 'function') emitUpdate();
                res.json(order);
            } else {
                res.status(404).json({ error: 'Sipariş bulunamadı' });
            }
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Sipariş Adresini Güncelle (Paket Servis İçin)
    app.put('/api/orders/:orderId/address', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), validateTextFields(['customerAddress']), async (req, res) => {
        try {
            const order = await Order.findByPk(req.params.orderId);
            if (order) {
                const updatePayload = { customerAddress: req.body.customerAddress, lastUpdatedBy: req.user?.username || null };
                if (req.body.customerId !== undefined) {
                    updatePayload.CustomerId = req.body.customerId ? Number(req.body.customerId) : null;
                }
                await order.update(updatePayload);
                if (typeof emitUpdate === 'function') emitUpdate();
                res.json(order);
            } else {
                res.status(404).json({ error: 'Sipariş bulunamadı' });
            }
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // İskonto okuma / güncelleme
    app.get('/api/orders/:orderId/discount', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { orderId } = req.params;
        try {
            const order = await Order.findByPk(orderId);
            if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı' });
            res.json({ discount: order.discount || 0 });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.put('/api/orders/:orderId/discount', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { orderId } = req.params;
        const { discount } = req.body;
        try {
            const order = await Order.findByPk(orderId);
            if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı' });
            if (['paid', 'cancelled'].includes(order.status)) {
                return res.status(400).json({ error: 'Ödenmiş veya iptal edilmiş siparişte indirim değiştirilemez.' });
            }

            const parsedDiscount = Number(discount);
            if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0 || parsedDiscount > Number(order.totalAmount)) {
                return res.status(400).json({ error: 'İndirim tutarı sipariş toplamı içinde geçerli bir sayı olmalıdır.' });
            }
            await order.update({ discount: parsedDiscount });
            res.json({ success: true, discount: order.discount });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/orders/:orderId/notify', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        try {
            const order = await Order.findByPk(req.params.orderId);
            if (order && order.totalAmount > 0) {
                await order.update({ isSeenByCashier: false, isSeenByKitchen: false, isSeenByWaiter: true });
                if (typeof emitUpdate === 'function') emitUpdate();
            }
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Masaya ait aktif siparişi veya yeni sipariş oluşturmayı sağlar
    app.post('/api/tables/:tableId/orders', authorizeRoles('admin', 'cashier', 'waiter', 'kitchen', 'courier'), async (req, res) => {
        const { tableId } = req.params;
        try {
            const order = await Order.findOne({
                where: { TableId: tableId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                include: [{ model: OrderItem, include: [productLiteInclude] }],
                order: [[OrderItem, 'createdAt', 'ASC']]
            });
            res.json(order);
        } catch (error) {
            console.error("ORDERS ERROR:", error);
            res.status(500).json({ error: error.message });
        }
    });

    // Masanın aktif sipariş detaylarını getir
    app.get('/api/tables/:tableId/active-order', authorizeRoles('admin', 'cashier', 'waiter', 'kitchen', 'courier'), async (req, res) => {
        const { tableId } = req.params;
        try {
            const order = await Order.findOne({
                where: { TableId: tableId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                include: [
                    {
                        model: OrderItem,
                        include: [productLiteInclude]
                    }
                ],
                order: [['createdAt', 'ASC'], [OrderItem, 'createdAt', 'ASC']]
            });
            res.json(order); 
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Siparişi Kapat / Ödeme Al
    app.post('/api/orders/:orderId/pay', authorizeRoles('admin', 'cashier', 'courier'), async (req, res) => {
        const { orderId } = req.params;
        let { paymentMethod, customerId, discount, cancellationReason } = req.body || {};

        if (typeof paymentMethod === 'object' && paymentMethod !== null) {
            if (paymentMethod.payments && !req.body.payments) {
                req.body.payments = paymentMethod.payments;
            }
            if (paymentMethod.customerId && !customerId) {
                customerId = paymentMethod.customerId;
            }
            if (paymentMethod.cancellationReason && !cancellationReason) {
                cancellationReason = paymentMethod.cancellationReason;
            }
            paymentMethod = paymentMethod.paymentMethod;
        }
        if (typeof paymentMethod !== 'string') {
            paymentMethod = 'cash';
        }

        if (paymentLocks.has(String(orderId))) {
            return res.status(409).json({ error: 'Bu sipariş için zaten bir ödeme işlemi sürüyor.' });
        }
        paymentLocks.add(String(orderId));

        try {
            const order = await Order.findByPk(orderId, {
                include: [{ model: Table, attributes: ['id', 'name'] }]
            });

            if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı' });

            if (['paid', 'cancelled', 'completed'].includes(order.status)) {
                return res.json({ success: true, alreadyProcessed: true, status: order.status });
            }

            const isCourier = String(req.user.role || '').toLowerCase() === 'courier';
            if (isCourier) {
                if (order.CourierId !== req.user.id || !/^paket/i.test(order.Table?.name || '')) {
                    return res.status(403).json({ error: 'Bu sipariş üzerinde ödeme alma yetkiniz yok.' });
                }
                if (!['cash', 'pos', 'credit_card', 'credit', 'veresiye', 'split'].includes(paymentMethod)) {
                    return res.status(403).json({ error: 'Kurye yalnızca nakit, POS, veresiye veya parçalı ödeme alabilir.' });
                }
            }

            const appliedDiscount = isCourier
                ? (parseFloat(order.discount) || 0)
                : (discount !== undefined ? Number(discount) : (parseFloat(order.discount) || 0));
            if (!Number.isFinite(appliedDiscount) || appliedDiscount < 0) {
                return res.status(400).json({ error: 'İndirim tutarı geçerli ve negatif olmayan bir sayı olmalıdır.' });
            }

            const feeSettings = await getCachedSettingsMap();
            const enableTableFee = feeSettings.enableTableFee === 'true';
            const hourlyRate = parseFloat(feeSettings.tableHourlyRate || '0') || 0;

            if (enableTableFee && hourlyRate > 0 && order.createdAt) {
                const now = new Date();
                const created = new Date(order.createdAt);
                const diffMs = now - created;
                const diffMinutes = Math.floor(diffMs / (1000 * 60));

                const hoursRounded = Math.ceil(diffMinutes / 60);
                const calculatedHours = hoursRounded > 0 ? hoursRounded : 1;

                const hourlyFee = calculatedHours * hourlyRate;

                // Ücret ödeme başarıyla tamamlanana kadar kaydedilmez. Böylece eksik
                // müşteri seçimi gibi hatalı denemeler ücreti tekrar tekrar eklemez.
                order.totalAmount = (parseFloat(order.totalAmount) || 0) + hourlyFee;
            }

            const orderNetTotal = Math.max(0, (parseFloat(order.totalAmount) || 0) - appliedDiscount);
            if (appliedDiscount > (parseFloat(order.totalAmount) || 0)) {
                return res.status(400).json({ error: 'İndirim sipariş tutarından büyük olamaz.' });
            }

            let sumPayments = 0;
            if (paymentMethod === 'split') {
                if (!Array.isArray(req.body.payments) || req.body.payments.length === 0) {
                    return res.status(400).json({ error: 'Parçalı ödeme için en az bir ödeme kalemi gerekli.' });
                }

                for (const payment of req.body.payments) {
                    const amount = Number(payment?.amount);
                    if (!Number.isFinite(amount) || amount <= 0) {
                        return res.status(400).json({ error: 'Parçalı ödeme tutarları sıfırdan büyük olmalıdır.' });
                    }
                    if (!['cash', 'pos', 'credit_card', 'veresiye', 'ikram'].includes(payment?.method)) {
                        return res.status(400).json({ error: 'Geçersiz parçalı ödeme yöntemi.' });
                    }
                    if (payment.method === 'veresiye' && !payment.customerId) {
                        return res.status(400).json({ error: 'Veresiye ödeme kalemi için müşteri seçimi zorunlu.' });
                    }
                    sumPayments += amount;
                }

                if (sumPayments > orderNetTotal + 0.01) {
                    return res.status(400).json({ error: 'Parçalı ödeme toplamı sipariş net tutarını aşamaz.' });
                }
            }

            if (paymentMethod === 'credit' || paymentMethod === 'veresiye') {
                if (!customerId) return res.status(400).json({ error: 'Veresiye için müşteri seçimi zorunlu.' });

                const debtAmount = Math.max(0, (parseFloat(order.totalAmount) || 0) - appliedDiscount);

                await Transaction.create({
                    CustomerId: customerId,
                    type: 'debt',
                    amount: debtAmount,
                    description: `Masa: ${order.TableId} - Sipariş: ${order.id}`
                });

                // Müşteri bakiyesini güncelle
                await Customer.increment('balance', { by: debtAmount, where: { id: customerId } });

                await order.update({
                    status: 'paid',
                    paymentMethod: 'veresiye', 
                    CustomerId: customerId, 
                    discount: appliedDiscount,
                    payments: null,
                    totalAmount: order.totalAmount,
                    ...(!isCourier ? { CourierId: null } : {})
                });

            } else if (paymentMethod === 'ikram') {
                await order.update({
                    status: 'completed',
                    paymentMethod: 'ikram',
                    totalAmount: order.totalAmount,
                    ...(!isCourier ? { CourierId: null } : {})
                });

            } else if (paymentMethod === 'iade' || paymentMethod === 'cancelled') {
                await order.update({
                    status: 'cancelled',
                    paymentMethod,
                    cancellationReason: cancellationReason || (paymentMethod === 'iade' ? 'İade' : 'İptal Edildi'),
                    discount: appliedDiscount,
                    payments: null,
                    totalAmount: order.totalAmount
                });
                if (feeSettings.enableStockTracking !== 'false') {
                    const orderItems = await OrderItem.findAll({
                        where: { OrderId: order.id },
                        include: [{ model: Product, attributes: ['id', 'name'] }]
                    });
                    for (const item of orderItems) {
                        if (item.isWaste || !item.Product || item.Product.name === 'Kısmi Tahsilat') continue;
                        await Product.increment('stock', { by: item.quantity, where: { id: item.ProductId } });
                        await updateRecipeStockForProduct(item.ProductId, item.quantity, false);
                    }
                }

            } else {
                let isPartial = false;
                if (paymentMethod === 'split') {
                    isPartial = sumPayments < orderNetTotal - 0.01;
                }

                if (isPartial) {
                    let dummyProduct = await Product.findOne({ where: { name: 'Kısmi Tahsilat' } });
                    if (!dummyProduct) {
                        let defaultCat = await Category.findOne({ where: { name: 'Sistem' } });
                        if (!defaultCat) defaultCat = await Category.create({ name: 'Sistem' });
                        dummyProduct = await Product.create({ 
                            name: 'Kısmi Tahsilat', 
                            price: 0, 
                            CategoryId: defaultCat.id,
                            stock: 0,
                            unit: 'piece'
                        });
                    }

                    const paidOrder = await Order.create({
                        TableId: order.TableId,
                        CourierId: isCourier ? order.CourierId : null,
                        status: 'paid',
                        paymentMethod: 'split',
                        totalAmount: sumPayments,
                        discount: 0,
                        payments: req.body.payments,
                        customerAddress: order.customerAddress || null,
                        note: order.note || '',
                        dailyOrderNumber: order.dailyOrderNumber,
                        UserId: req.user.id,
                        lastUpdatedBy: req.user.username || null
                    });

                    await OrderItem.create({
                        OrderId: paidOrder.id,
                        ProductId: dummyProduct.id,
                        quantity: 1,
                        price: sumPayments,
                        isWaste: false
                    });

                    const existingDummyItem = await OrderItem.findOne({
                        where: { OrderId: order.id, ProductId: dummyProduct.id }
                    });
                    if (existingDummyItem) {
                        existingDummyItem.price = (parseFloat(existingDummyItem.price) || 0) - sumPayments;
                        await existingDummyItem.save();
                    } else {
                        await OrderItem.create({
                            OrderId: order.id,
                            ProductId: dummyProduct.id,
                            quantity: 1,
                            price: -sumPayments,
                            isWaste: false
                        });
                    }

                    const orderItems = await OrderItem.findAll({ where: { OrderId: order.id } });
                    let newTotal = 0;
                    orderItems.forEach(i => newTotal += i.price * i.quantity);
                    await order.update({ totalAmount: newTotal });

                } else {
                    await order.update({
                        status: 'paid',
                        paymentMethod: paymentMethod, 
                        discount: appliedDiscount,
                        payments: req.body.payments ? req.body.payments : null,
                        totalAmount: order.totalAmount,
                        UserId: req.user.id,
                        lastUpdatedBy: req.user.username || null,
                        ...(!isCourier ? { CourierId: null } : {})
                    });
                }

                // Hem kısmi hem tam parçalı (split) ödemelerdeki veresiye kalemlerini borç olarak kaydet
                if (paymentMethod === 'split' && Array.isArray(req.body.payments)) {
                    const table = await Table.findByPk(order.TableId);
                    const tableName = table ? table.name : order.TableId;
                    for (const p of req.body.payments) {
                        const pAmount = parseFloat(p?.amount);
                        if (p?.method === 'veresiye' && Number.isFinite(pAmount) && pAmount > 0 && p.customerId) {
                            await Transaction.create({
                                CustomerId: p.customerId,
                                type: 'debt',
                                amount: pAmount,
                                description: `Masa: ${tableName} - Parçalı Ödeme (Tutar Bazlı)`
                            });
                            await Customer.increment('balance', { by: pAmount, where: { id: p.customerId } });
                        }
                    }
                }
            }

            if (['paid', 'cancelled', 'completed'].includes(order.status)) {
                if (typeof emptyOrDestroyTable === 'function') {
                    await emptyOrDestroyTable(order.TableId);
                }
            }

            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            console.error('[PAY ERROR]:', error);
            res.status(500).json({ error: error.message });
        } finally {
            paymentLocks.delete(String(orderId));
        }
    });

    // Siparişten ürün eksilt
    app.post('/api/orders/:orderId/items/decrease', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { orderId } = req.params;
        const body = req.body || {};

        let productId = body.productId ?? body.ProductId;
        if (productId !== undefined && productId !== null && productId !== '') {
            productId = parseInt(String(productId), 10);
        } else {
            productId = null;
        }
        const { isWaste } = body;
        const rawDecrease = body.decreaseQty === undefined || body.decreaseQty === null ? 1 : Number(body.decreaseQty);
        if (!Number.isFinite(rawDecrease) || rawDecrease <= 0 || !Number.isInteger(rawDecrease)) {
            return res.status(400).json({ error: 'Eksiltme miktarı pozitif bir tam sayı olmalıdır.' });
        }
        const decreaseQty = rawDecrease;

        try {
            if (productId == null || Number.isNaN(productId)) {
                return res.status(400).json({ error: 'productId gerekli.' });
            }

            if (!req.user) {
                return res.status(401).json({ error: 'Kimlik doğrulama gerekli.' });
            }

            const item = await OrderItem.findOne({
                where: { OrderId: orderId, ProductId: productId },
                include: [productLiteInclude]
            });

            if (!item) return res.status(404).json({ error: 'Ürün bulunamadı' });

            if (item.Product && item.Product.name === 'Kısmi Tahsilat') {
                return res.status(400).json({ error: 'Kısmi tahsilat iptal edilemez!' });
            }

            const currentOrder = await Order.findByPk(orderId, { attributes: ['id', 'status', 'CourierId'] });
            if (!currentOrder) return res.status(404).json({ error: 'Sipariş bulunamadı' });
            if (['paid', 'cancelled', 'completed'].includes(currentOrder.status)) {
                return res.status(400).json({ error: 'Ödenmiş, iptal edilmiş veya kapatılmış siparişten ürün eksiltilemez.' });
            }
            if (String(req.user.role || '').toLowerCase() === 'courier' && currentOrder.status === 'on_the_way' && currentOrder.CourierId !== req.user.id) {
                return res.status(403).json({ error: 'Başka kuryenin yoldaki siparişinden ürün eksiltemezsiniz.' });
            }
            if (currentOrder.status === 'on_the_way' && item.quantity <= decreaseQty) {
                const remainingCount = await OrderItem.count({
                    where: { OrderId: orderId, id: { [Op.ne]: item.id } }
                });
                if (remainingCount === 0) {
                    return res.status(400).json({ error: 'Yoldaki siparişin son ürünü silinemez. Önce siparişi kuryeden geri alın veya iptal edin.' });
                }
            }

            const actualRemoved = Math.min(Number(item.quantity) || 0, decreaseQty);
            if (item.quantity > decreaseQty) {
                const newQty = item.quantity - decreaseQty;
                await item.update({
                    quantity: newQty,
                    preparedQuantity: Math.min(item.preparedQuantity || 0, newQty),
                    deliveredQuantity: Math.min(item.deliveredQuantity || 0, newQty)
                });
            } else {
                await item.destroy();
            }

            // Stoğu geri artır (Eğer Zaiyat DEĞİLSE)
            const [product, stockEnabled] = await Promise.all([
                Product.findByPk(productId),
                getSettingValue('enableStockTracking').then(v => v !== 'false')
            ]);

            if (product && !isWaste && stockEnabled && actualRemoved > 0) {
                await product.increment('stock', { by: actualRemoved });
                await updateRecipeStockForProduct(productId, actualRemoved, false);
            }

            // Siparişi ve güncel kalemleri TEK sorguda çek
            const order = await Order.findByPk(orderId, {
                include: [{
                    model: OrderItem,
                    include: [productLiteInclude]
                }],
                order: [[OrderItem, 'createdAt', 'ASC']]
            });
            const items = order ? order.OrderItems : [];

            if (items.length === 0) {
                // Siparişte hiç ürün kalmadıysa siparişi sil ve masayı boşa çıkar
                if (order) {
                    const tableId = order.TableId;
                    await order.destroy();
                    await emptyOrDestroyTable(tableId);
                }
                emitUpdate();
                return res.json({ success: true, order: null });
            }

            let total = 0;
            items.forEach(i => total += i.price * i.quantity);
            // Item eklenirken yuvarlama uygulanıyor (satır ~910); decrease'de de tutarlı olmalı
            const roundingRule = (await getSettingValue('roundingRule')) || 'none';
            total = applyRounding(total, roundingRule);
            const role = req.user?.role;
            const updateData = { totalAmount: total, lastUpdatedBy: req.user?.username || null };
            if ((parseFloat(order.discount) || 0) > total) {
                updateData.discount = total;
            }
            if (['pending', 'ready', 'served'].includes(order.status)) {
                const allDelivered = items.length > 0 && items.every(it => (it.deliveredQuantity || 0) >= it.quantity);
                const allPrepared = items.length > 0 && items.every(it => (it.preparedQuantity || 0) >= it.quantity);
                updateData.status = allDelivered ? 'served' : (allPrepared ? 'ready' : 'pending');
            }
            if (role === 'waiter') {
                updateData.isSeenByWaiter = true;
                updateData.isSeenByCashier = order.isSeenByCashier;
                updateData.isSeenByKitchen = false;
            } else {
                updateData.isSeenByWaiter = false;
                updateData.isSeenByCashier = false;
                updateData.isSeenByKitchen = false;
            }
            await order.update(updateData);

            emitUpdate();
            res.json({ success: true, order });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });


    // SİPARİŞİ ADİSYON BÖLME / TAŞIMA
    app.post('/api/orders/transfer-items', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { sourceTableId, targetTableId: providedTargetId, items: rawItems, createNewTable } = req.body; // items: [{ productId, quantity }]
        if (!createNewTable && Number(sourceTableId) === Number(providedTargetId)) {
            return res.status(400).json({ error: 'Kaynak ve hedef masa aynı olamaz.' });
        }
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
            return res.status(400).json({ error: 'Taşınacak en az bir ürün gerekli.' });
        }
        const items = rawItems.map(item => ({ productId: Number(item?.productId), quantity: Number(item?.quantity) }));
        if (items.some(item => !Number.isInteger(item.productId) || !Number.isFinite(item.quantity) || item.quantity <= 0)) {
            return res.status(400).json({ error: 'Ürün veya miktar bilgisi geçersiz.' });
        }
        if (new Set(items.map(item => item.productId)).size !== items.length) {
            return res.status(400).json({ error: 'Her ürün yalnızca bir kez gönderilmelidir.' });
        }

        const transaction = await sequelize.transaction();

        try {
            let targetTableId = providedTargetId;

            // 1. Kaynak Siparişi Bul
            const sourceOrder = await Order.findOne({
                where: { TableId: sourceTableId, status: ['pending', 'ready', 'served'] }, // Sadece aktifleri taşı
                include: [Table],
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!sourceOrder) throw new Error('Kaynak masada aktif sipariş yok.');

            // YENİ MASA OLUŞTURMA LOGİĞİ (SANAL MASALAR)
            if (createNewTable) {
                const sourceTableName = sourceOrder.Table.name;
                const baseName = sourceTableName.split(' #')[0]; // "Masa 5 #2" -> "Masa 5"

                // Müsait bir isim bul (Masa 5 #2, #3, #4...)
                let suffix = 2;
                let newTableName = `${baseName} #${suffix}`;

                while (true) {
                    const existing = await Table.findOne({ where: { name: newTableName }, transaction });
                    if (!existing) break;
                    if (existing.status === 'empty') break; // Boşsa kullan
                    suffix++;
                    newTableName = `${baseName} #${suffix}`;
                }

                // Masayı bul veya oluştur
                const [newTable, created] = await Table.findOrCreate({
                    where: { name: newTableName },
                    defaults: { name: newTableName, status: 'occupied' },
                    transaction
                });

                targetTableId = newTable.id;
            }

            // 2. Hedef Siparişi Bul veya Oluştur
            let targetOrder = await Order.findOne({
                where: { TableId: targetTableId, status: ['pending', 'ready', 'served'] },
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!targetOrder) {
                targetOrder = await Order.create({
                    TableId: targetTableId,
                    status: 'pending',
                    totalAmount: 0 // Sonra hesaplanacak
                }, { transaction });

                // Hedef masayı dolu yap
                await Table.update({ status: 'occupied' }, { where: { id: targetTableId }, transaction });
            }

            // 3. Ürünleri Taşı — tüm kaynak item'ları tek sorguda çek
            const productIds = items.map(i => i.productId);
            const sourceItemMap = new Map();
            const sourceItems = await OrderItem.findAll({
                where: { OrderId: sourceOrder.id, ProductId: { [Op.in]: productIds } },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            sourceItems.forEach(si => sourceItemMap.set(si.ProductId, si));

            // Doğruluk kontrolü
            for (const { productId, quantity } of items) {
                const si = sourceItemMap.get(productId);
                if (!si || si.quantity < quantity) {
                    throw new Error(`Kaynak masada yeterli ürün yok: ID ${productId}`);
                }
            }

            // Kaynak'tan düş ve taşınan hazırlık/teslim miktarlarını hesapla
            const moveKitchenMeta = new Map();
            for (const { productId, quantity } of items) {
                const si = sourceItemMap.get(productId);
                const curPrep = si.preparedQuantity || 0;
                const curDeliv = si.deliveredQuantity || 0;
                const moveDeliv = Math.min(curDeliv, quantity);
                const movePrep = Math.min(curPrep, quantity);
                moveKitchenMeta.set(productId, { movePrep, moveDeliv });

                if (si.quantity === quantity) {
                    await si.destroy({ transaction });
                } else {
                    const remQty = si.quantity - quantity;
                    await si.update({
                        quantity: remQty,
                        preparedQuantity: Math.min(Math.max(0, curPrep - movePrep), remQty),
                        deliveredQuantity: Math.min(Math.max(0, curDeliv - moveDeliv), remQty)
                    }, { transaction });
                }
            }

            // Hedefe ekle — mevcut target item'ları tek sorguda çek, sonra bulk işle
            const existingTargetItems = await OrderItem.findAll({
                where: { OrderId: targetOrder.id, ProductId: { [Op.in]: productIds } },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            const targetItemMap = new Map(existingTargetItems.map(ti => [ti.ProductId, ti]));

            const targetToCreate = [];
            for (const { productId, quantity } of items) {
                const { movePrep, moveDeliv } = moveKitchenMeta.get(productId);
                const existing = targetItemMap.get(productId);
                if (existing) {
                    await existing.update({
                        quantity: existing.quantity + quantity,
                        preparedQuantity: (existing.preparedQuantity || 0) + movePrep,
                        deliveredQuantity: (existing.deliveredQuantity || 0) + moveDeliv
                    }, { transaction });
                } else {
                    targetToCreate.push({
                        OrderId: targetOrder.id,
                        ProductId: productId,
                        quantity,
                        preparedQuantity: movePrep,
                        deliveredQuantity: moveDeliv,
                        price: sourceItemMap.get(productId).price,
                        isWaste: false
                    });
                }
            }

            if (targetToCreate.length > 0) {
                await OrderItem.bulkCreate(targetToCreate, { transaction });
            }

            // 4. Tutarları ve Mutfak Statülerini Güncelle
            // Kaynak
            const sourceRemainingItems = await OrderItem.findAll({ where: { OrderId: sourceOrder.id }, transaction });
            if (sourceRemainingItems.length === 0) {
                await sourceOrder.destroy({ transaction });
                await emptyOrDestroyTable(sourceTableId, transaction);
            } else {
                const sourceTotal = sourceRemainingItems.reduce((acc, item) => acc + (item.price * item.quantity), 0);
                const srcDelivered = sourceRemainingItems.every(it => (it.deliveredQuantity || 0) >= it.quantity);
                const srcPrepared = sourceRemainingItems.every(it => (it.preparedQuantity || 0) >= it.quantity);
                const srcStatus = srcDelivered ? 'served' : (srcPrepared ? 'ready' : 'pending');
                const srcUpdate = { totalAmount: sourceTotal, status: srcStatus };
                if ((parseFloat(sourceOrder.discount) || 0) > sourceTotal) {
                    srcUpdate.discount = sourceTotal;
                }
                await sourceOrder.update(srcUpdate, { transaction });
            }

            // Hedef
            const targetItems = await OrderItem.findAll({ where: { OrderId: targetOrder.id }, transaction });
            const targetTotal = targetItems.reduce((acc, item) => acc + (item.price * item.quantity), 0);
            const tgtDelivered = targetItems.length > 0 && targetItems.every(it => (it.deliveredQuantity || 0) >= it.quantity);
            const tgtPrepared = targetItems.length > 0 && targetItems.every(it => (it.preparedQuantity || 0) >= it.quantity);
            const tgtStatus = tgtDelivered ? 'served' : (tgtPrepared ? 'ready' : 'pending');
            await targetOrder.update({ totalAmount: targetTotal, status: tgtStatus, ...(tgtPrepared ? {} : { isSeenByKitchen: false }) }, { transaction });

            await transaction.commit();

            // 5. Bildirim
            if (typeof emitUpdate === 'function') emitUpdate();

            res.json({ success: true });

        } catch (error) {
            await transaction.rollback();
            res.status(500).json({ error: error.message });
        }
    });

    // ALMAN USULÜ ÖDEME (Parçalı Ürün Ödeme)
    app.post('/api/orders/pay-items', authorizeRoles('admin', 'cashier', 'courier'), async (req, res) => {
        const { sourceOrderId, items: rawItems, paymentMethod, customerId } = req.body; // items: [{ productId, quantity }], paymentMethod: 'cash' | 'pos' | 'credit'
        if (!Array.isArray(rawItems) || rawItems.length === 0) {
            return res.status(400).json({ error: 'Ödenecek en az bir ürün gerekli.' });
        }
        const items = rawItems.map(item => ({ productId: Number(item?.productId), quantity: Number(item?.quantity) }));
        if (items.some(item => !Number.isInteger(item.productId) || !Number.isFinite(item.quantity) || item.quantity <= 0)) {
            return res.status(400).json({ error: 'Ürün veya miktar bilgisi geçersiz.' });
        }
        if (new Set(items.map(item => item.productId)).size !== items.length) {
            return res.status(400).json({ error: 'Her ürün yalnızca bir kez gönderilmelidir.' });
        }

        const isCourier = String(req.user.role || '').toLowerCase() === 'courier';
        const isCredit = paymentMethod === 'credit' || paymentMethod === 'veresiye';
        const isIkram = paymentMethod === 'ikram';
        if (!['cash', 'pos', 'credit_card', 'credit', 'veresiye', 'ikram'].includes(paymentMethod)) {
            return res.status(400).json({ error: 'Ürün bazlı ödemede yalnızca nakit, POS, veresiye veya ikram kullanılabilir.' });
        }

        const transaction = await sequelize.transaction();

        try {
            // 1. Kaynak Siparişi Bul
            const sourceOrder = await Order.findOne({
                where: { id: sourceOrderId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                transaction,
                lock: transaction.LOCK.UPDATE
            });

            if (!sourceOrder) throw new Error('Aktif sipariş bulunamadı.');

            const hasPartialItem = await OrderItem.findOne({
                where: { OrderId: sourceOrder.id, price: { [Op.lt]: 0 } },
                transaction
            });
            if (hasPartialItem) {
                const err = new Error('Tutar bazlı kısmi tahsilat yapılmış siparişte ürün bazlı ödeme yapılamaz. Kalan tutarı normal ödeme ile kapatın.');
                err.status = 400;
                throw err;
            }

            const sourceTable = await Table.findByPk(sourceOrder.TableId, { attributes: ['id', 'name'], transaction });
            if (isCourier && (sourceOrder.CourierId !== req.user.id || !/^paket/i.test(sourceTable?.name || ''))) {
                const err = new Error('Bu sipariş üzerinde işlem yetkiniz yok.');
                err.status = 403;
                throw err;
            }

            // 2. Yeni "Ödenmiş" Sipariş Oluştur (Aynı masaya bağlı ama paid; ikram ise completed)
            const paidOrder = await Order.create({
                TableId: sourceOrder.TableId,
                CourierId: isCourier ? sourceOrder.CourierId : null,
                status: isIkram ? 'completed' : 'paid',
                paymentMethod: isIkram ? 'ikram' : (isCredit ? 'veresiye' : paymentMethod), // 'cash', 'pos', 'veresiye', 'ikram'
                CustomerId: isCredit ? customerId : null,
                customerAddress: sourceOrder.customerAddress || null,
                note: sourceOrder.note || '',
                totalAmount: 0,
                dailyOrderNumber: sourceOrder.dailyOrderNumber, // Aynı takip no
                UserId: req.user.id > 0 ? req.user.id : null,
                lastUpdatedBy: req.user.username || null
            }, { transaction });

            // 3. Ürünleri Taşı — tüm kaynak item'ları tek sorguda çek
            const payProductIds = items.map(i => i.productId);
            const sourceItemsForPay = await OrderItem.findAll({
                where: { OrderId: sourceOrder.id, ProductId: { [Op.in]: payProductIds } },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            const sourcePayMap = new Map(sourceItemsForPay.map(si => [si.ProductId, si]));

            let payTotal = 0;
            const payToDestroy = [];
            const payToDecrement = [];
            const payItemsToCreate = [];

            for (const { productId, quantity } of items) {
                const si = sourcePayMap.get(productId);
                if (!si || si.quantity < quantity) {
                    throw new Error(`Yetersiz ürün adedi: ID ${productId}`);
                }
                payTotal += si.price * quantity;

                if (si.quantity === quantity) payToDestroy.push(si);
                else payToDecrement.push([si, quantity]);

                payItemsToCreate.push({
                    OrderId: paidOrder.id,
                    ProductId: productId,
                    quantity,
                    price: si.price,
                    isWaste: false
                });
            }

            await Promise.all([
                ...payToDestroy.map(si => si.destroy({ transaction })),
                ...payToDecrement.map(([si, qty]) => {
                    const remQty = si.quantity - qty;
                    return si.update({
                        quantity: remQty,
                        preparedQuantity: Math.min(si.preparedQuantity || 0, remQty),
                        deliveredQuantity: Math.min(si.deliveredQuantity || 0, remQty)
                    }, { transaction });
                }),
                OrderItem.bulkCreate(payItemsToCreate, { transaction })
            ]);

            // 4. Tutarları Güncelle
            await paidOrder.update({ totalAmount: payTotal }, { transaction });

            // Veresiye ise Borç Kaydı Oluştur ve müşteri bakiyesini güncelle
            if (isCredit) {
                if (!customerId) {
                    const err = new Error('Veresiye için müşteri seçimi zorunlu.');
                    err.status = 400;
                    throw err;
                }

                // Masa ismini al (açıklama için)
                const tableName = sourceTable ? sourceTable.name : sourceOrder.TableId;

                await Transaction.create({
                    CustomerId: customerId,
                    type: 'debt',
                    amount: payTotal,
                    description: `Masa: ${tableName} - Parçalı Ödeme (Ürün Bazlı)`
                }, { transaction });

                // Müşteri bakiyesini güncelle
                await Customer.increment('balance', { by: payTotal, where: { id: customerId }, transaction });
            }

            // Kaynak Siparişin Tutarını Güncelle
            const sourceRemainingItems = await OrderItem.findAll({ where: { OrderId: sourceOrder.id }, transaction });
            if (sourceRemainingItems.length === 0) {
                // Hepsi ödendiyse masayı kapat
                await sourceOrder.destroy({ transaction });
                await emptyOrDestroyTable(sourceOrder.TableId, transaction);
            } else {
                const sourceTotal = sourceRemainingItems.reduce((acc, item) => acc + (item.price * item.quantity), 0);
                const sourceUpdate = { totalAmount: sourceTotal };
                if ((parseFloat(sourceOrder.discount) || 0) > sourceTotal) {
                    sourceUpdate.discount = sourceTotal;
                }
                if (['pending', 'ready', 'served'].includes(sourceOrder.status)) {
                    const remDelivered = sourceRemainingItems.every(it => (it.deliveredQuantity || 0) >= it.quantity);
                    const remPrepared = sourceRemainingItems.every(it => (it.preparedQuantity || 0) >= it.quantity);
                    sourceUpdate.status = remDelivered ? 'served' : (remPrepared ? 'ready' : 'pending');
                }
                await sourceOrder.update(sourceUpdate, { transaction });
            }

            await transaction.commit();

            if (typeof emitUpdate === 'function') emitUpdate();

            res.json({ success: true, newOrderId: paidOrder.id });

        } catch (error) {
            console.error('[PAY-ITEMS ERROR]:', error);
            await transaction.rollback();
            res.status(error.status || 500).json({ error: error.message });
        }
    });

    // Sipariş Durumu Güncelle (Mutfak için)
    app.put('/api/orders/:id/status', authorizeRoles('admin', 'kitchen', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { id } = req.params;
        const { status, category } = req.body;
        try {
            const order = await Order.findByPk(id);
            if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı' });
            if (['paid', 'cancelled', 'completed', 'on_the_way', 'delivered'].includes(order.status)) {
                return res.status(400).json({ error: 'Ödenmiş, iptal edilmiş, kapatılmış veya kuryedeki siparişin mutfak durumu değiştirilemez.' });
            }

            // 'completed' yalnızca ikram ile kapatılan fişler içindir; "Ürün Gitti" her zaman 'served' olmalıdır
            const normalizedStatus = status === 'completed' ? 'served' : status;

            // Sadece izin verilen statülere geçiş
            if (['pending', 'ready', 'served'].includes(normalizedStatus)) {
                if (category && category !== 'all') {
                    // Sadece seçili kategoriye ait ürünleri güncelle
                    if (normalizedStatus === 'ready') {
                        await sequelize.query(`
                            UPDATE "OrderItems" oi
                            SET "preparedQuantity" = oi.quantity,
                                "deliveredQuantity" = 0
                            FROM "Products" p
                            JOIN "Categories" c ON p."CategoryId" = c.id
                            WHERE oi."ProductId" = p.id
                              AND oi."OrderId" = :orderId
                              AND c.name = :category
                        `, {
                            replacements: { orderId: order.id, category }
                        });
                    } else if (normalizedStatus === 'served') {
                        await sequelize.query(`
                            UPDATE "OrderItems" oi
                            SET "deliveredQuantity" = oi.quantity,
                                "preparedQuantity" = oi.quantity
                            FROM "Products" p
                            JOIN "Categories" c ON p."CategoryId" = c.id
                            WHERE oi."ProductId" = p.id
                              AND oi."OrderId" = :orderId
                              AND c.name = :category
                        `, {
                            replacements: { orderId: order.id, category }
                        });
                    } else if (normalizedStatus === 'pending') {
                        await sequelize.query(`
                            UPDATE "OrderItems" oi
                            SET "preparedQuantity" = 0,
                                "deliveredQuantity" = 0
                            FROM "Products" p
                            JOIN "Categories" c ON p."CategoryId" = c.id
                            WHERE oi."ProductId" = p.id
                              AND oi."OrderId" = :orderId
                              AND c.name = :category
                        `, {
                            replacements: { orderId: order.id, category }
                        });
                    }

                    // Siparişteki tüm kalemlerin genel durumunu kontrol et
                    const items = await OrderItem.findAll({ where: { OrderId: order.id } });
                    const allDelivered = items.length > 0 && items.every(it => (it.deliveredQuantity || 0) >= it.quantity);
                    const allPrepared = items.length > 0 && items.every(it => (it.preparedQuantity || 0) >= it.quantity);

                    if (allDelivered) {
                        order.status = 'served';
                    } else if (allPrepared) {
                        order.status = 'ready';
                    } else {
                        order.status = 'pending';
                    }
                    await order.save();
                } else {
                    order.status = normalizedStatus;
                    await order.save();

                    if (normalizedStatus === 'ready') {
                        await sequelize.query('UPDATE "OrderItems" SET "preparedQuantity" = quantity, "deliveredQuantity" = 0 WHERE "OrderId" = :orderId', {
                            replacements: { orderId: order.id }
                        });
                    } else if (normalizedStatus === 'served') {
                        await sequelize.query('UPDATE "OrderItems" SET "deliveredQuantity" = quantity, "preparedQuantity" = quantity WHERE "OrderId" = :orderId', {
                            replacements: { orderId: order.id }
                        });
                    } else if (normalizedStatus === 'pending') {
                        // Mutfak "Geri Al" (Undo) yaparsa, tüm miktarları sıfırlayalım (Mevcut mantığı korumak için)
                        await sequelize.query('UPDATE "OrderItems" SET "preparedQuantity" = 0, "deliveredQuantity" = 0 WHERE "OrderId" = :orderId', {
                            replacements: { orderId: order.id }
                        });
                    }
                }

                emitUpdate();
                res.json(order);
            } else {
                res.status(400).json({ error: 'Geçersiz durum' });
            }
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Fiş Düzenleme (Ödeme Yöntemi Değiştirme)
    app.put('/api/orders/:id/payment-method', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        const { paymentMethod, status } = req.body;
        try {
            const order = await Order.findByPk(id);
            if (!order) return res.status(404).json({ error: 'Sipariş bulunamadı' });

            if (paymentMethod) {
                const normalizedMethod = typeof paymentMethod === 'object' && paymentMethod !== null 
                    ? (paymentMethod.paymentMethod || 'cash') 
                    : String(paymentMethod);
                if ((normalizedMethod === 'veresiye' || normalizedMethod === 'credit') && !order.CustomerId) {
                    return res.status(400).json({ error: 'Veresiye ödeme yöntemi için siparişe bağlı müşteri gereklidir.' });
                }
                order.paymentMethod = normalizedMethod;
                // Eğer daha önceden split ödeme yapıldıysa, onu sıfırlayıp tek ödeme yöntemi haline getiriyoruz (basitlik için).
                order.payments = null; 
            }
            if (status && status === 'cancelled') {
                order.status = 'cancelled';
            } else if (status) {
                order.status = status;
            }

            await order.save({ silent: true });
            emitUpdate();
            res.json(order);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Geçmiş Fiş Kapsamlı Düzenleme (Ürün ve Ödeme Düzenleme)
    app.put('/api/orders/:id/history-edit', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        const { items, paymentMethod, payments } = req.body;

        if (!items || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'Geçersiz ürün listesi' });
        }

        const normalizedItems = [];
        for (const item of items) {
            const productId = Number(item?.productId);
            const quantity = Number(item?.quantity);
            const price = Number(item?.price);
            if (!Number.isInteger(productId) || productId <= 0 || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0) {
                return res.status(400).json({ error: 'Ürün, miktar veya fiyat bilgisi geçersiz.' });
            }
            normalizedItems.push({ productId, quantity, price });
        }

        try {
            const stockEnabled = await getSettingValue('enableStockTracking').then(v => v === undefined ? true : v === 'true');

            await sequelize.transaction(async (transaction) => {
                const order = await Order.findByPk(id, {
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });

                if (!order) throw new Error('Sipariş bulunamadı');

                const orderItems = await OrderItem.findAll({ where: { OrderId: order.id }, transaction });
                order.OrderItems = orderItems;

                // 1. Eski ürünlerin stoklarını geri al (revert)
                for (const oldItem of order.OrderItems) {
                    if (stockEnabled && !oldItem.isWaste) {
                        const product = await Product.findByPk(oldItem.ProductId, { transaction });
                        if (product) {
                            await product.increment('stock', { by: oldItem.quantity, transaction });
                            await updateRecipeStockForProduct(product.id, oldItem.quantity, false, transaction);
                        }
                    }
                }

                // 2. Eski OrderItems sil
                await OrderItem.destroy({ where: { OrderId: order.id }, transaction });

                // 3. Yeni OrderItems oluştur ve stok düş
                let newTotal = 0;
                for (const item of normalizedItems) {
                    const product = await Product.findByPk(item.productId, { transaction });
                    if (!product) throw new Error(`Ürün bulunamadı (ID: ${item.productId})`);

                    const price = item.price !== undefined ? item.price : product.price;
                    const quantity = item.quantity || 1;

                    await OrderItem.create({
                        OrderId: order.id,
                        ProductId: product.id,
                        quantity: quantity,
                        price: price,
                        preparedQuantity: quantity,
                        deliveredQuantity: quantity,
                        isWaste: false
                    }, { transaction });

                    newTotal += price * quantity;

                    if (stockEnabled) {
                        await product.decrement('stock', { by: quantity, transaction });
                        await updateRecipeStockForProduct(product.id, quantity, true, transaction);
                    }
                }

                // 4. Sipariş tutarlarını ve ödeme tiplerini güncelle
                const clampedDiscount = Math.min(parseFloat(order.discount) || 0, newTotal);
                const finalTotal = Math.max(0, newTotal - clampedDiscount);
                order.totalAmount = newTotal;
                order.discount = clampedDiscount;
                if (paymentMethod) order.paymentMethod = paymentMethod;

                if (paymentMethod === 'split' && payments && Array.isArray(payments)) {
                    const paymentTotal = payments.reduce((sum, payment) => {
                        const amount = Number(payment?.amount);
                        if (!Number.isFinite(amount) || amount <= 0) {
                            throw new Error('Parçalı ödeme tutarları sıfırdan büyük olmalıdır.');
                        }
                        return sum + amount;
                    }, 0);
                    if (Math.abs(paymentTotal - finalTotal) > 0.01) {
                        throw new Error('Parçalı ödeme toplamı sipariş tutarına eşit olmalıdır.');
                    }
                    order.payments = payments;
                } else {
                    order.payments = null;
                }

                await order.save({ transaction, silent: true });
            });

            const updatedOrder = await Order.findByPk(id, {
                include: [
                    { model: Table },
                    { model: OrderItem, include: [productWithCategoryLiteInclude] }
                ]
            });
            emitUpdate();
            res.json(updatedOrder);
        } catch (error) {
            console.error('HISTORY EDIT ERROR:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Günsonu Raporu API'si (Tarih Aralığı Destekli)
};
