'use strict';

/**
 * Registers daily revenue and waiter performance report routes.
 */
module.exports = function registerReportRoutes(app, deps) {
    const {
        sequelize, Op, Order, OrderItem, Table, Product, Category, User, Customer, Transaction, Expense,
        productLiteInclude, authorizeRoles,
    } = deps;

    app.get('/api/reports/daily', authorizeRoles('admin', 'cashier'), async (req, res) => {
        const { startDate, endDate } = req.query; // YYYY-MM-DD
        const detailLimit = Math.min(Math.max(Number.parseInt(req.query.detailLimit, 10) || 250, 1), 2000);
        const ordersPage = Math.max(Number.parseInt(req.query.ordersPage, 10) || 1, 1);
        const cancelledPage = Math.max(Number.parseInt(req.query.cancelledPage, 10) || 1, 1);
        try {

            // Tarih filtresi
            const start = startDate ? new Date(startDate) : new Date();
            if (!startDate || !startDate.includes('T')) start.setHours(0, 0, 0, 0);

            const end = endDate ? new Date(endDate) : new Date(start);
            if (!endDate || !endDate.includes('T')) end.setHours(23, 59, 59, 999);

            // 1. O aralıktaki tamamlanan (ödenmiş) veya iptal edilen siparişleri çek

            const detailAttributes = [
                'id', 'status', 'totalAmount', 'discount', 'paymentMethod',
                'payments', 'dailyOrderNumber', 'cancellationReason',
                'createdAt', 'updatedAt', 'customerAddress', 'note',
                'lastUpdatedBy', 'TableId'
            ];
            const detailInclude = [
                { model: Customer, attributes: ['name'] },
                { model: Table, attributes: ['id', 'name', 'zone'] },
                { model: OrderItem, include: [productLiteInclude] }
            ];
            const detailWhere = {
                updatedAt: { [Op.between]: [start, end] }
            };
            const [paidDetails, cancelledDetails, allTables] = await Promise.all([
                Order.findAndCountAll({
                    attributes: detailAttributes,
                    where: { ...detailWhere, status: ['paid', 'completed'] },
                    include: detailInclude,
                    order: [['id', 'DESC']],
                    limit: detailLimit,
                    offset: (ordersPage - 1) * detailLimit,
                    distinct: true
                }),
                Order.findAndCountAll({
                    attributes: detailAttributes,
                    where: { ...detailWhere, status: 'cancelled' },
                    include: detailInclude,
                    order: [['id', 'DESC']],
                    limit: detailLimit,
                    offset: (cancelledPage - 1) * detailLimit,
                    distinct: true
                }),
                Table.findAll({
                    attributes: ['id', 'name', 'zone'],
                    order: [['id', 'ASC']]
                })
            ]);

            const orders = [...paidDetails.rows, ...cancelledDetails.rows];

            /*
             * Detay listeleri sayfalı tutulur; özet ve ödeme dağılımları ise
             * sayfaya bağlı olmadan SQL aggregate ile hesaplanır.
             */
            // Rapor toplamlarını Node üzerinde tüm siparişleri tekrar taramak
            // yerine PostgreSQL'de hesapla. Detay listeleri aşağıda yine aynı
            // formatta üretildiği için istemci sözleşmesi değişmez.
            const orderSummaryQuery = `
                WITH order_effective AS (
                    SELECT
                        o.id,
                        o.status,
                        o."TableId",
                        GREATEST(
                            GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0) -
                            CASE WHEN o."paymentMethod" = 'split' THEN COALESCE((
                                SELECT SUM(COALESCE(NULLIF(p->>'amount', '')::numeric, 0))
                                FROM jsonb_array_elements(
                                    CASE
                                        WHEN jsonb_typeof(o.payments) = 'array' THEN o.payments
                                        WHEN jsonb_typeof(o.payments) = 'string'
                                             AND (o.payments #>> '{}') LIKE '[%' THEN (o.payments #>> '{}')::jsonb
                                        ELSE '[]'::jsonb
                                    END
                                ) p
                                WHERE p->>'method' = 'ikram'
                            ), 0) ELSE 0 END,
                            0
                        ) AS net_rev
                    FROM "Orders" o
                    WHERE o.status IN ('paid', 'cancelled')
                      AND o."updatedAt" BETWEEN :start AND :end
                )
                SELECT
                    COALESCE(SUM(CASE WHEN oe.status = 'paid' THEN oe.net_rev ELSE 0 END), 0) AS "totalRevenue",
                    COALESCE(SUM(CASE WHEN oe.status = 'paid'
                        AND LOWER(COALESCE(t.name, '')) NOT LIKE 'paket%'
                        AND LOWER(COALESCE(t.name, '')) NOT LIKE 'gel-al%'
                        AND LOWER(COALESCE(t.name, '')) NOT LIKE 'gel al%'
                        THEN oe.net_rev ELSE 0 END), 0) AS "hallRevenue",
                    COALESCE(SUM(CASE WHEN oe.status = 'paid'
                        AND LOWER(COALESCE(t.name, '')) LIKE 'paket%'
                        THEN oe.net_rev ELSE 0 END), 0) AS "takeawayRevenue",
                    COALESCE(SUM(CASE WHEN oe.status = 'paid'
                        AND (LOWER(COALESCE(t.name, '')) LIKE 'gel-al%'
                             OR LOWER(COALESCE(t.name, '')) LIKE 'gel al%')
                        THEN oe.net_rev ELSE 0 END), 0) AS "gelAlRevenue"
                FROM order_effective oe
                LEFT JOIN "Tables" t ON t.id = oe."TableId"
            `;
            const orderSummaryPromise = sequelize.query(orderSummaryQuery, {
                replacements: { start, end },
                type: sequelize.QueryTypes.SELECT
            });

            // Ürün satışlarını ve maliyetlerini hesaplamak için SQL GROUP BY kullanıyoruz (Optimizasyon)
            // Yüzlerce/binlerce kalemi belleğe çekmek yerine doğrudan PostgreSQL'den aggregasyon alıyoruz.
            const productSalesQuery = `
                SELECT 
                    COALESCE(p.name, 'Silinmiş Ürün') as name,
                    COALESCE(c.name, '-') as category,
                    SUM(oi.quantity) as quantity,
                    SUM(oi.price * oi.quantity) as revenue,
                    SUM(COALESCE(p."costPrice", 0) * oi.quantity) as cost
                FROM "OrderItems" oi
                INNER JOIN "Orders" o ON oi."OrderId" = o.id
                LEFT JOIN "Products" p ON oi."ProductId" = p.id
                LEFT JOIN "Categories" c ON p."CategoryId" = c.id
                WHERE o.status = 'paid' 
                  AND o."updatedAt" BETWEEN :start AND :end
                  AND COALESCE(p.name, '') <> 'Kısmi Tahsilat'
                GROUP BY p.id, p.name, c.id, c.name
                ORDER BY revenue DESC
            `;
            // Masaların oturulma sıklığı ve ciro istatistikleri (En çok oturulan masa raporu)
            const tableStatsQuery = `
                SELECT 
                    t.id,
                    t.name as name,
                    COALESCE(t.zone, 'Salon') as zone,
                    COUNT(o.id)::int as "orderCount",
                    ROUND(COALESCE(SUM(GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)), 0)::numeric, 2) as "totalRevenue",
                    ROUND(COALESCE(AVG(GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)), 0)::numeric, 2) as "avgOrder"
                FROM "Tables" t
                LEFT JOIN "Orders" o ON o."TableId" = t.id 
                   AND o.status = 'paid'
                   AND o."updatedAt" BETWEEN :start AND :end
                GROUP BY t.id, t.name, t.zone
                ORDER BY "orderCount" DESC, "totalRevenue" DESC, t.name ASC
            `;

            const [productSalesAgg, orderSummaryRows, tableStatsRows] = await Promise.all([
                sequelize.query(productSalesQuery, {
                    replacements: { start, end },
                    type: sequelize.QueryTypes.SELECT
                }),
                orderSummaryPromise,
                sequelize.query(tableStatsQuery, {
                    replacements: { start, end },
                    type: sequelize.QueryTypes.SELECT
                })
            ]);

            // Ödeme dağılımını ve veresiye tahsilatlarını tüm kayıtları Node'a
            // taşımadan PostgreSQL aggregate olarak hesapla.
            const paymentBreakdownQuery = `
                WITH split_payments AS (
                    SELECT
                        CASE WHEN p->>'method' IN ('credit', 'veresiye') THEN 'veresiye'
                             WHEN p->>'method' = 'credit_card' THEN 'pos'
                             ELSE COALESCE(p->>'method', 'cash') END AS method,
                        SUM(COALESCE(NULLIF(p->>'amount', '')::numeric, 0)) AS amount
                    FROM "Orders" o
                    CROSS JOIN LATERAL jsonb_array_elements(
                        CASE
                            WHEN jsonb_typeof(o.payments) = 'array' THEN o.payments
                            WHEN jsonb_typeof(o.payments) = 'string'
                                 AND (o.payments #>> '{}') LIKE '[%' THEN (o.payments #>> '{}')::jsonb
                            ELSE '[]'::jsonb
                        END
                    ) p
                    WHERE o.status = 'paid' AND o."paymentMethod" = 'split'
                      AND o."updatedAt" BETWEEN :start AND :end
                    GROUP BY 1
                ), normal_payments AS (
                    SELECT
                        CASE WHEN o."paymentMethod" IN ('credit', 'veresiye') THEN 'veresiye'
                             WHEN o."paymentMethod" = 'credit_card' THEN 'pos'
                             ELSE COALESCE(o."paymentMethod", 'cash') END AS method,
                        SUM(GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)) AS amount
                    FROM "Orders" o
                    WHERE o.status = 'paid' AND COALESCE(o."paymentMethod", '') <> 'split'
                      AND o."updatedAt" BETWEEN :start AND :end
                    GROUP BY 1
                )
                SELECT method, SUM(amount) AS amount
                FROM (SELECT * FROM split_payments UNION ALL SELECT * FROM normal_payments) payments
                GROUP BY method
            `;
            const collectionBreakdownQuery = `
                SELECT
                    CASE WHEN "paymentMethod" = 'pos'
                              OR ("paymentMethod" IS NULL AND (description ILIKE '%kredi kartı%' OR description ILIKE '%kredi karti%' OR description ILIKE '%pos%' OR description ILIKE '%kart%'))
                         THEN 'Veresiye Tahsilatı (Kart)'
                         ELSE 'Veresiye Tahsilatı (Nakit)' END AS method,
                    COALESCE(SUM(amount), 0) AS amount
                FROM "Transactions"
                WHERE type = 'payment' AND "createdAt" BETWEEN :start AND :end
                GROUP BY 1
            `;

            // 1.6 O aralıktaki Giderleri (Expense) çek
            const reportStartDate = startDate || start.toISOString().split('T')[0];
            const reportEndDate = endDate || reportStartDate;
            const [expenses, expenseTotalRows, paymentRows, collectionRows] = await Promise.all([
                Expense.findAll({
                    where: { date: { [Op.between]: [reportStartDate, reportEndDate] } },
                    order: [['date', 'DESC'], ['createdAt', 'DESC']],
                    limit: 500
                }),
                sequelize.query(`
                    SELECT COALESCE(SUM(amount), 0) AS total
                    FROM "Expenses"
                    WHERE date BETWEEN :reportStartDate AND :reportEndDate
                `, {
                    replacements: { reportStartDate, reportEndDate },
                    type: sequelize.QueryTypes.SELECT
                }),
                sequelize.query(paymentBreakdownQuery, {
                    replacements: { start, end },
                    type: sequelize.QueryTypes.SELECT
                }),
                sequelize.query(collectionBreakdownQuery, {
                    replacements: { start, end },
                    type: sequelize.QueryTypes.SELECT
                })
            ]);

            // 2. Hesaplamalar
            let totalCost = 0; // Toplam Maliyet (Satılan Ürün Malaoluşu)
            const summary = orderSummaryRows[0] || {};
            const totalRevenue = Number(summary.totalRevenue) || 0;
            const hallRevenue = Number(summary.hallRevenue) || 0;
            const takeawayRevenue = Number(summary.takeawayRevenue) || 0;
            const gelAlRevenue = Number(summary.gelAlRevenue) || 0;
            const totalExpenses = Number(expenseTotalRows[0]?.total) || 0;
            const paymentBreakdown = {};
            for (const row of [...paymentRows, ...collectionRows]) {
                paymentBreakdown[row.method] = (paymentBreakdown[row.method] || 0) + Number(row.amount || 0);
            }
            const productSales = {};

            const paidOrders = orders.filter(o => o.status === 'paid' || o.status === 'completed');
            const cancelledOrders = orders.filter(o => o.status === 'cancelled');
            const getNetOrderTotal = (order) => Math.max(0, (parseFloat(order.totalAmount) || 0) - (parseFloat(order.discount) || 0));
            const parsePayments = (payments) => {
                if (!payments) return null;
                if (Array.isArray(payments)) return payments;

                try {
                    return JSON.parse(payments);
                } catch (error) {
                    return null;
                }
            };

            // Ürün Satışları ve Maliyetleri SQL aggregasyonu sonucundan aktarılır
            productSalesAgg.forEach(row => {
                productSales[row.name] = { 
                    quantity: Number(row.quantity), 
                    revenue: Number(row.revenue), 
                    category: row.category, 
                    cost: Number(row.cost) 
                };
                totalCost += Number(row.cost);
            });

            const productSalesArray = Object.keys(productSales).map(key => ({
                name: key,
                ...productSales[key]
            })).sort((a, b) => b.revenue - a.revenue);

            const formatOrderItems = (items) => (items || []).map(item => {
                const plain = typeof item.toJSON === 'function' ? item.toJSON() : item;
                return {
                    ...plain,
                    totalPrice: ((parseFloat(plain.price) || 0) * (parseInt(plain.quantity, 10) || 1)).toFixed(2)
                };
            });

            // Sipariş Listesi (Detaylı Rapor için)
            const ordersList = paidOrders.map(o => ({
                id: o.id,
                dailyOrderNumber: o.dailyOrderNumber,
                status: o.status,
                TableId: o.TableId || (o.Table ? o.Table.id : null),
                tableName: o.Table ? o.Table.name : null,
                tableZone: o.Table ? (o.Table.zone || 'Salon') : 'Salon',
                totalAmount: getNetOrderTotal(o),
                grossAmount: parseFloat(o.totalAmount) || 0,
                discount: parseFloat(o.discount) || 0,
                paymentMethod: o.paymentMethod,
                payments: parsePayments(o.payments), // Split payment details
                customerName: o.Customer ? o.Customer.name : null, // Veresiye Müşteri Adı
                customerAddress: o.customerAddress || null, // Paket / Gel-Al Müşteri İsim-Adresi
                note: o.note || null, // Sipariş Notu
                lastUpdatedBy: o.lastUpdatedBy || null,
                OrderItems: formatOrderItems(o.OrderItems),
                createdAt: o.createdAt,
                updatedAt: o.updatedAt
            }));

            const cancelledOrdersList = cancelledOrders.map(o => ({
                id: o.id,
                dailyOrderNumber: o.dailyOrderNumber,
                status: o.status,
                TableId: o.TableId || (o.Table ? o.Table.id : null),
                tableName: o.Table ? o.Table.name : null,
                tableZone: o.Table ? (o.Table.zone || 'Salon') : 'Salon',
                totalAmount: getNetOrderTotal(o),
                grossAmount: parseFloat(o.totalAmount) || 0,
                discount: parseFloat(o.discount) || 0,
                cancellationReason: o.cancellationReason,
                customerName: o.Customer ? o.Customer.name : null,
                customerAddress: o.customerAddress || null,
                note: o.note || null,
                lastUpdatedBy: o.lastUpdatedBy || null,
                OrderItems: formatOrderItems(o.OrderItems),
                createdAt: o.createdAt,
                updatedAt: o.updatedAt
            }));

            res.json({
                date: startDate || new Date().toISOString().split('T')[0],
                totalRevenue: totalRevenue.toFixed(2),
                hallRevenue: hallRevenue.toFixed(2),
                takeawayRevenue: takeawayRevenue.toFixed(2),
                gelAlRevenue: gelAlRevenue.toFixed(2),
                totalExpenses: totalExpenses.toFixed(2),
                totalCost: totalCost.toFixed(2),
                netProfit: (totalRevenue - totalExpenses - totalCost).toFixed(2), // GERÇEK NET KAR (Ciro - Gider - Ürün Maliyeti)
                netRevenue: (totalRevenue - totalExpenses).toFixed(2), // ESKİ NET KAZANÇ (Sadece Ciro - Gider)
                paymentBreakdown,
                productSales: productSalesArray,
                tableStats: (tableStatsRows || []).map(r => ({
                    id: r.id,
                    name: r.name,
                    zone: r.zone || 'Salon',
                    orderCount: Number(r.orderCount) || 0,
                    totalRevenue: Number(r.totalRevenue) || 0,
                    avgOrder: Number(r.avgOrder) || 0
                })),
                ordersList,
                cancelledOrdersList,
                tablesList: (allTables || []).map(t => ({ id: t.id, name: t.name, zone: t.zone || 'Salon' })),
                ordersPagination: {
                    page: ordersPage,
                    limit: detailLimit,
                    totalItems: paidDetails.count,
                    totalPages: Math.ceil(paidDetails.count / detailLimit)
                },
                cancelledOrdersPagination: {
                    page: cancelledPage,
                    limit: detailLimit,
                    totalItems: cancelledDetails.count,
                    totalPages: Math.ceil(cancelledDetails.count / detailLimit)
                },
                expensesList: expenses
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Günlük Raporu Sil (Sıfırla) - Kapsamlı (Siparişler, İptaller, Giderler, Veresiyeler)
    app.delete('/api/reports/daily', authorizeRoles('admin'), async (req, res) => {
        const { date, startDate, endDate } = req.query;
        try {

            const rangeStartValue = startDate || date;
            const rangeEndValue = endDate || startDate || date;
            const startOfDay = rangeStartValue ? new Date(rangeStartValue) : new Date();
            startOfDay.setHours(0, 0, 0, 0);

            const endOfDay = rangeEndValue ? new Date(rangeEndValue) : new Date(startOfDay);
            endOfDay.setHours(23, 59, 59, 999);

            const pad = n => String(n).padStart(2, '0');
            const formatLocalDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
            const startDateString = formatLocalDate(startOfDay);
            const endDateString = formatLocalDate(endOfDay);

            let deletedOrderCount = 0;
            await sequelize.transaction(async (transaction) => {
                // 1. O günkü Tüm Siparişleri Bul (Ödenmiş, İptal, Tamamlanmış)
                const orders = await Order.findAll({
                    where: {
                        status: ['paid', 'cancelled', 'completed'],
                        updatedAt: { [Op.between]: [startOfDay, endOfDay] }
                    },
                    transaction
                });

                const orderIds = orders.map(o => o.id);
                deletedOrderCount = orderIds.length;

                if (orderIds.length > 0) {
                    await OrderItem.destroy({ where: { OrderId: orderIds }, transaction });
                    await Order.destroy({ where: { id: orderIds }, transaction });
                }

                // 2. O günkü Veresiye İşlemlerini geri al ve sil
                const transactionsToDelete = await Transaction.findAll({
                    where: {
                        createdAt: { [Op.between]: [startOfDay, endOfDay] }
                    },
                    transaction
                });

                const balanceAdjustments = new Map();
                for (const tx of transactionsToDelete) {
                    if (!tx.CustomerId) continue;
                    const amt = parseFloat(tx.amount) || 0;
                    if (amt === 0) continue;
                    const delta = tx.type === 'debt' ? -amt : (tx.type === 'payment' ? amt : 0);
                    if (delta !== 0) {
                        balanceAdjustments.set(tx.CustomerId, (balanceAdjustments.get(tx.CustomerId) || 0) + delta);
                    }
                }
                for (const [custId, delta] of balanceAdjustments) {
                    if (delta > 0) {
                        await Customer.increment('balance', { by: delta, where: { id: custId }, transaction });
                    } else if (delta < 0) {
                        await Customer.decrement('balance', { by: Math.abs(delta), where: { id: custId }, transaction });
                    }
                }

                if (transactionsToDelete.length > 0) {
                    await Transaction.destroy({
                        where: { id: transactionsToDelete.map(t => t.id) },
                        transaction
                    });
                }

                // 3. Tarih aralığındaki Giderleri Sil
                await Expense.destroy({
                    where: {
                        date: {
                            [Op.between]: [startDateString, endDateString]
                        }
                    },
                    transaction
                });
            });

            res.json({
                success: true,
                message: 'Ciro ve tüm işlem geçmişi (Siparişler, İptaller, Giderler) başarıyla sıfırlandı.',
                deletedCount: deletedOrderCount,
                startDate: startDateString,
                endDate: endDateString
            });
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // YEDEKLEME INDIRME API (PostgreSQL pg_dump)

    app.get('/api/reports/waiter-performance', authorizeRoles('admin', 'cashier'), async (req, res) => {
        try {
            const { startDate, endDate } = req.query;
            const start = startDate ? new Date(startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            if (startDate && !String(startDate).includes('T')) start.setHours(0, 0, 0, 0);
            const end = endDate ? new Date(endDate) : new Date();
            if (endDate && !String(endDate).includes('T')) end.setHours(23, 59, 59, 999);
            if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
                return res.status(400).json({ error: 'Geçersiz tarih aralığı.' });
            }

            const report = await User.findAll({
                attributes: [
                    'username',
                    [sequelize.fn('COALESCE', sequelize.fn('SUM', sequelize.col('Orders.totalAmount')), 0), 'totalSales'],
                    [sequelize.fn('COUNT', sequelize.col('Orders.id')), 'orderCount']
                ],
                include: [{
                    model: Order,
                    as: 'Orders', // Sequelize might need pluralization or alias check. Default association is 'Orders' for User.hasMany(Order).
                    where: {
                        status: 'paid',
                        updatedAt: { [Op.between]: [start, end] }
                    },
                    required: false, // LEFT JOIN ensures users with no orders are included
                    attributes: []
                }],
                group: ['User.id', 'User.username']
            });

            const formatted = report.map(r => ({
                username: r.username,
                totalSales: r.getDataValue('totalSales'),
                orderCount: r.getDataValue('orderCount')
            }));

            res.json(formatted);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // AYARLAR API'LERI

    // Ayarları Getir
};
