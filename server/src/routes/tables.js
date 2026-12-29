'use strict';

/**
 * Registers table management routes (/api/tables/*).
 */
module.exports = function registerTableRoutes(app, deps) {
    const {
        Table,
        Order,
        OrderItem,
        User,
        authorizeRoles,
        createTableQrToken,
        emptyOrDestroyTable,
        emitUpdate,
    } = deps;

    app.get('/api/tables', authorizeRoles('admin', 'cashier', 'waiter', 'kitchen', 'courier'), async (req, res) => {
        try {
            const tables = await Table.findAll({
                order: [['id', 'ASC'], [Order, 'createdAt', 'ASC']],
                include: [{
                    model: Order,
                    where: { status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                    required: false,
                    attributes: ['id', 'status', 'totalAmount', 'discount', 'isSeenByWaiter', 'isSeenByCashier', 'isSeenByKitchen', 'customerAddress', 'note', 'paymentMethod', 'CourierId', 'createdAt', 'updatedAt', 'lastUpdatedBy'],
                    include: [{
                        model: User,
                        as: 'Courier',
                        attributes: ['id', 'username', 'color']
                    }]
                }]
            });
            const filteredTables = tables.filter(t => !t.name.includes('#') || t.status === 'occupied');
            const canManageQr = ['admin', 'root'].includes(String(req.user?.role || '').toLowerCase());
            res.json(filteredTables.map(table => {
                const data = table.toJSON();
                if (canManageQr) data.qrToken = createTableQrToken(table.id);
                return data;
            }));
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/tables', authorizeRoles('admin'), async (req, res) => {
        const { name, zone } = req.body;
        try {
            const newTable = await Table.create({ name, zone: zone || 'Salon' });
            emitUpdate();
            res.json(newTable);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.delete('/api/tables/:id', authorizeRoles('admin'), async (req, res) => {
        const { id } = req.params;
        try {
            const activeOrder = await Order.findOne({
                where: { TableId: id, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] }
            });

            if (activeOrder) {
                return res.status(400).json({ error: 'Bu masada acik siparis varken masa silinemez.' });
            }

            await Order.destroy({ where: { TableId: id } });
            await Table.destroy({ where: { id } });
            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/tables/:id/reserve', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        const { name, time, phone, note } = req.body;
        try {
            const table = await Table.findByPk(id);
            if (!table) return res.status(404).json({ error: 'Masa bulunamadi' });

            await table.update({
                reservationName: name || null,
                reservationTime: time || null,
                reservationPhone: phone || null,
                reservationNote: note || null
            });

            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/tables/move', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { sourceTableId, targetTableId } = req.body;
        try {
            const sourceOrder = await Order.findOne({ where: { TableId: sourceTableId, status: ['pending', 'ready', 'served'] } });
            if (!sourceOrder) {
                return res.status(404).json({ error: 'Kaynak masada acik siparis yok.' });
            }

            const sourceTable = await Table.findByPk(sourceTableId);
            const targetTable = await Table.findByPk(targetTableId);
            if (!targetTable) {
                return res.status(404).json({ error: 'Hedef masa bulunamadi.' });
            }
            if (String(req.user?.role || '').toLowerCase() === 'courier' && !/^paket/i.test(sourceTable?.name || '') && /^paket/i.test(targetTable.name || '')) {
                return res.status(403).json({ error: 'Kurye salon masasını paket masasına taşıyamaz.' });
            }

            const targetOrder = await Order.findOne({
                where: { TableId: targetTableId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                include: [{ model: OrderItem, attributes: ['id'] }]
            });
            if (targetOrder && ((targetOrder.OrderItems && targetOrder.OrderItems.length > 0) || (parseFloat(targetOrder.totalAmount) || 0) > 0)) {
                return res.status(400).json({ error: 'Hedef masa dolu. Lutfen masa birlestirme islemini kullanin.' });
            }
            if (targetOrder) await targetOrder.destroy();

            await sourceOrder.update({ TableId: targetTableId });
            await emptyOrDestroyTable(sourceTableId);
            await Table.update({ status: 'occupied' }, { where: { id: targetTableId } });

            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/tables/:id/cancel-reservation', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { id } = req.params;
        try {
            const table = await Table.findByPk(id);
            if (!table) return res.status(404).json({ error: 'Masa bulunamadı' });

            await table.update({
                reservationName: null,
                reservationTime: null,
                reservationPhone: null,
                reservationNote: null
            });
            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    app.post('/api/tables/merge', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        const { sourceTableId, targetTableId } = req.body;
        if (Number(sourceTableId) === Number(targetTableId)) {
            return res.status(400).json({ error: 'Kaynak ve hedef masa aynı olamaz.' });
        }
        try {
            const sourceOrder = await Order.findOne({ where: { TableId: sourceTableId, status: ['pending', 'ready', 'served'] } });
            const targetOrder = await Order.findOne({ where: { TableId: targetTableId, status: ['pending', 'ready', 'served'] } });

            if (!sourceOrder) return res.status(404).json({ error: 'Kaynak masada açık sipariş yok.' });
            if (!targetOrder) return res.status(404).json({ error: 'Hedef masada açık sipariş yok. (Masa Taşıma kullanın)' });

            const sourceItems = await OrderItem.findAll({ where: { OrderId: sourceOrder.id } });
            for (const srcItem of sourceItems) {
                const existingItem = await OrderItem.findOne({
                    where: { OrderId: targetOrder.id, ProductId: srcItem.ProductId }
                });
                if (existingItem) {
                    await existingItem.update({
                        quantity: existingItem.quantity + srcItem.quantity,
                        preparedQuantity: (existingItem.preparedQuantity || 0) + (srcItem.preparedQuantity || 0),
                        deliveredQuantity: (existingItem.deliveredQuantity || 0) + (srcItem.deliveredQuantity || 0)
                    });
                    await srcItem.destroy();
                } else {
                    await srcItem.update({ OrderId: targetOrder.id });
                }
            }

            const items = await OrderItem.findAll({ where: { OrderId: targetOrder.id } });
            let total = 0;
            items.forEach(i => total += i.price * i.quantity);
            const allDelivered = items.length > 0 && items.every(it => (it.deliveredQuantity || 0) >= it.quantity);
            const allPrepared = items.length > 0 && items.every(it => (it.preparedQuantity || 0) >= it.quantity);
            const mergedStatus = allDelivered ? 'served' : (allPrepared ? 'ready' : 'pending');
            const mergedDiscount = Math.min(total, (parseFloat(targetOrder.discount) || 0) + (parseFloat(sourceOrder.discount) || 0));
            await targetOrder.update({
                totalAmount: total,
                discount: mergedDiscount,
                status: mergedStatus,
                ...(allPrepared ? {} : { isSeenByKitchen: false })
            });

            await sourceOrder.destroy();
            await emptyOrDestroyTable(sourceTableId);

            emitUpdate();
            res.json({ success: true });
        } catch (error) {
            console.error('[merge] Hata:', error.message);
            res.status(500).json({ error: error.message });
        }
    });
};
