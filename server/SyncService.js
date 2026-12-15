const axios = require('axios');
const crypto = require('crypto');
const { Op } = require('sequelize');
const { getSettingsMap: getCachedSettingsMap, invalidateSettingsCache } = require('./settingsCache');

const SYNC_UPDATE_BATCH_SIZE = 50;

class SyncService {
    constructor(dbModels) {
        Object.assign(this, dbModels);

        this.defaultBranchId = process.env.BRANCH_ID || 'SUBE_1';
        this.defaultSecret = process.env.CLOUD_SECRET || null;
        this.defaultSyncUrl = process.env.CLOUD_API_URL || '';

        // CLOUD_SECRET yoksa sync devre dışı — hardcoded default kabul edilmiyor
        if (!this.defaultSecret) {
            console.warn('[SyncService] CLOUD_SECRET env tanımlı değil. Senkronizasyon devre dışı.');
        }

        this.syncInterval = null;
        this.isSyncing = false;
        this.isPulling = false;
        this.pullSettingKeys = [
            'shopName',
            'shopLogo',
            'allowTakeaway',
            'allowGelAl',
            'receiptFooter',
            'roundingRule',
            'shopType',
            'enableTableFee',
            'tableHourlyRate'
        ];
    }

    async getSettingsMap(keys = []) {
        if (!this.Setting) return {};
        const where = keys.length > 0 ? { key: keys } : undefined;
        const settings = await this.Setting.findAll(where ? { where } : undefined);
        return settings.reduce((acc, setting) => {
            acc[setting.key] = setting.value;
            return acc;
        }, {});
    }

    async upsertSetting(key, value) {
        if (!this.Setting) return;
        await this.Setting.upsert({ key, value: value == null ? '' : String(value) });
    }

    normalizeUrl(url) {
        return (url || '').trim().replace(/\/+$/, '');
    }

    buildRemoteUrl(rawUrl, action) {
        const normalized = this.normalizeUrl(rawUrl);
        if (!normalized) return '';

        if (normalized.endsWith(`/api/sync/${action}`)) return normalized;
        if (normalized.endsWith('/receive') || normalized.endsWith('/pull')) {
            return normalized.replace(/\/(receive|pull)$/i, `/${action}`);
        }
        if (normalized.endsWith('/api/sync')) return `${normalized}/${action}`;

        return `${normalized}/api/sync/${action}`;
    }

    async loadConfig() {
        // settingsCache kullan (60s TTL) — her sync döngüsünde DB'ye gitme
        const allSettings = await getCachedSettingsMap();
        const settings = {};
        const keys = [
            'syncRole', 'syncServerUrl', 'syncBranchId', 'syncSecret',
            'syncAutoEnabled', 'syncLastStatus', 'syncLastMessage',
            'syncLastRunAt', 'syncLastSuccessAt', 'syncLastPullStatus',
            'syncLastPullMessage', 'syncLastPullAt', 'syncLastPullVersion'
        ];
        keys.forEach(k => { settings[k] = allSettings[k]; });

        const syncServerUrl = settings.syncServerUrl || this.defaultSyncUrl;

        return {
            syncRole: settings.syncRole || 'branch',
            syncServerUrl,
            syncBranchId: settings.syncBranchId || this.defaultBranchId,
            syncSecret: settings.syncSecret || this.defaultSecret,
            syncAutoEnabled: settings.syncAutoEnabled === 'true',
            syncLastStatus: settings.syncLastStatus || 'idle',
            syncLastMessage: settings.syncLastMessage || '',
            syncLastRunAt: settings.syncLastRunAt || '',
            syncLastSuccessAt: settings.syncLastSuccessAt || '',
            syncLastPullStatus: settings.syncLastPullStatus || 'idle',
            syncLastPullMessage: settings.syncLastPullMessage || '',
            syncLastPullAt: settings.syncLastPullAt || '',
            syncLastPullVersion: settings.syncLastPullVersion || '',
            syncReceiveUrl: this.buildRemoteUrl(syncServerUrl, 'receive'),
            syncPullUrl: this.buildRemoteUrl(syncServerUrl, 'pull')
        };
    }

    async recordPushStatus(status, message, runAt = new Date()) {
        const runAtIso = runAt.toISOString();
        const updates = [
            this.upsertSetting('syncLastStatus', status),
            this.upsertSetting('syncLastMessage', message || ''),
            this.upsertSetting('syncLastRunAt', runAtIso)
        ];

        if (status === 'success') {
            updates.push(this.upsertSetting('syncLastSuccessAt', runAtIso));
        }

        await Promise.all(updates);
    }

    async recordPullStatus(status, message, runAt = new Date()) {
        const runAtIso = runAt.toISOString();
        await Promise.all([
            this.upsertSetting('syncLastPullStatus', status),
            this.upsertSetting('syncLastPullMessage', message || ''),
            this.upsertSetting('syncLastPullAt', runAtIso)
        ]);
    }

    async validateIncomingSecret(secret) {
        const { syncSecret } = await this.loadConfig();
        if (typeof secret !== 'string' || typeof syncSecret !== 'string' || !secret || !syncSecret) {
            return false;
        }
        const providedBuf = Buffer.from(secret, 'utf8');
        const expectedBuf = Buffer.from(syncSecret, 'utf8');
        return providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
    }

    async getStatus() {
        return this.loadConfig();
    }

    startAutoSync(intervalMs = 5 * 60 * 1000) {
        if (this.syncInterval) clearInterval(this.syncInterval);
        console.log(`[SyncService] Otomatik eşitleme servisi ${intervalMs / 1000} saniyede bir kontrol edecek.`);

        this.syncInterval = setInterval(() => {
            this.syncNow().catch(error => {
                console.error('[SyncService] Otomatik push sync hatası:', error.message);
            });
        }, intervalMs);
    }

    async buildPushPayload(config) {
        const unsyncedOrders = await this.Order.findAll({
            attributes: [
                'id', 'status', 'totalAmount', 'discount', 'paymentMethod',
                'payments', 'note', 'dailyOrderNumber', 'cancellationReason',
                'createdAt', 'updatedAt'
            ],
            where: {
                isSynced: false,
                status: ['completed', 'paid', 'cancelled']
            },
            include: [
                this.Table ? { model: this.Table, attributes: ['name'], required: false } : null,
                this.User ? { model: this.User, attributes: ['username'], required: false } : null,
                this.Customer ? { model: this.Customer, attributes: ['name'], required: false } : null,
                this.OrderItem ? {
                    model: this.OrderItem,
                    attributes: ['id', 'ProductId', 'quantity', 'price', 'isWaste'],
                    required: false,
                    include: this.Product ? [{ model: this.Product, attributes: ['name'], required: false }] : []
                } : null
            ].filter(Boolean),
            order: [['updatedAt', 'ASC']],
            limit: 500
        });

        const unsyncedTransactions = await this.Transaction.findAll({
            attributes: ['id', 'type', 'amount', 'description', 'createdAt', 'updatedAt'],
            where: { isSynced: false },
            include: this.Customer ? [{ model: this.Customer, attributes: ['name'], required: false }] : [],
            order: [['updatedAt', 'ASC']],
            limit: 500
        });

        const orders = unsyncedOrders.map(order => {
            const plain = order.get({ plain: true });
            return {
                id: plain.id,
                status: plain.status,
                totalAmount: plain.totalAmount,
                discount: plain.discount,
                paymentMethod: plain.paymentMethod,
                payments: plain.payments,
                note: plain.note,
                dailyOrderNumber: plain.dailyOrderNumber,
                cancellationReason: plain.cancellationReason,
                createdAt: plain.createdAt,
                updatedAt: plain.updatedAt,
                tableName: plain.Table?.name || null,
                cashierName: plain.User?.username || null,
                customerName: plain.Customer?.name || null,
                items: (plain.OrderItems || []).map(item => ({
                    id: item.id,
                    productId: item.ProductId || null,
                    productName: item.Product?.name || null,
                    quantity: item.quantity,
                    price: item.price,
                    isWaste: item.isWaste
                }))
            };
        });

        const transactions = unsyncedTransactions.map(tx => {
            const plain = tx.get({ plain: true });
            return {
                id: plain.id,
                type: plain.type,
                amount: plain.amount,
                description: plain.description,
                customerName: plain.Customer?.name || null,
                createdAt: plain.createdAt,
                updatedAt: plain.updatedAt
            };
        });

        return {
            branchId: config.syncBranchId,
            timestamp: new Date().toISOString(),
            orders,
            transactions,
            localOrderIds: unsyncedOrders.map(order => order.id),
            localTransactionIds: unsyncedTransactions.map(tx => tx.id)
        };
    }

    async syncNow({ manual = false } = {}) {
        if (this.isSyncing) {
            return { success: false, skipped: true, message: 'Senkron zaten çalışıyor.' };
        }

        this.isSyncing = true;
        const runAt = new Date();

        try {
            const config = await this.loadConfig();

            if (config.syncRole !== 'branch') {
                const message = 'Push senkron yalnızca sube modunda çalışır.';
                if (manual) await this.recordPushStatus('skipped', message, runAt);
                return { success: false, skipped: true, message };
            }

            if (!config.syncAutoEnabled && !manual) {
                return { success: false, skipped: true, message: 'Otomatik senkron kapalı.' };
            }

            if (!config.syncReceiveUrl) {
                const message = 'Merkez sync URL ayarı boş.';
                if (manual) await this.recordPushStatus('error', message, runAt);
                return { success: false, message };
            }

            const payload = await this.buildPushPayload(config);

            if (payload.orders.length === 0 && payload.transactions.length === 0) {
                const message = 'Gönderilecek yeni kayıt yok.';
                if (manual) await this.recordPushStatus('idle', message, runAt);
                return {
                    success: true,
                    idle: true,
                    message,
                    syncedOrders: 0,
                    syncedTransactions: 0,
                    url: config.syncReceiveUrl
                };
            }

            const response = await axios.post(config.syncReceiveUrl, {
                secret: config.syncSecret,
                branchId: config.syncBranchId,
                timestamp: payload.timestamp,
                orders: payload.orders,
                transactions: payload.transactions
            }, { timeout: 15000 });

            if (!response.data?.success) {
                throw new Error(response.data?.error || 'Merkez sunucu kaydı kabul etmedi.');
            }

            const syncedOrderIds = response.data.syncedOrderIds || [];
            if (syncedOrderIds.length > 0) {
                await this.Order.update({ isSynced: true }, { where: { id: syncedOrderIds } });
            }

            const syncedTransactionIds = response.data.syncedTransactionIds || [];
            if (syncedTransactionIds.length > 0) {
                await this.Transaction.update({ isSynced: true }, { where: { id: syncedTransactionIds } });
            }

            const message = `${syncedOrderIds.length} sipariş, ${syncedTransactionIds.length} işlem merkeze gönderildi.`;
            await this.recordPushStatus('success', message, runAt);

            return {
                success: true,
                message,
                syncedOrders: syncedOrderIds.length,
                syncedTransactions: syncedTransactionIds.length,
                url: config.syncReceiveUrl
            };
        } catch (error) {
            const message = error.response?.data?.error || error.message || 'Senkron hatası';
            await this.recordPushStatus('error', message, runAt);
            return { success: false, message };
        } finally {
            this.isSyncing = false;
        }
    }

    async storeInboundBatch({ branchId, orders = [], transactions = [] }) {
        if (!this.SyncInbox) {
            return {
                syncedOrderIds: orders.map(order => order.id).filter(id => id != null),
                syncedTransactionIds: transactions.map(tx => tx.id).filter(id => id != null)
            };
        }

        const syncedOrderIds = [];
        const syncedTransactionIds = [];

        await this.sequelize.transaction(async (transaction) => {
            const validOrders = orders.filter((o) => o?.id != null);
            if (validOrders.length) {
                const remoteIds = validOrders.map((o) => String(o.id));
                const existingOrderRows = await this.SyncInbox.findAll({
                    where: {
                        branchId,
                        entityType: 'order',
                        remoteId: { [Op.in]: remoteIds }
                    },
                    transaction
                });
                const orderByRemote = new Map(existingOrderRows.map((e) => [e.remoteId, e]));
                for (const order of validOrders) {
                    const remoteId = String(order.id);
                    const payload = JSON.stringify(order);
                    const existing = orderByRemote.get(remoteId);
                    if (existing) {
                        await existing.update({
                            payload,
                            status: 'received',
                            receivedAt: new Date()
                        }, { transaction });
                    } else {
                        await this.SyncInbox.create({
                            branchId,
                            entityType: 'order',
                            remoteId,
                            payload,
                            status: 'received',
                            receivedAt: new Date()
                        }, { transaction });
                    }
                    syncedOrderIds.push(order.id);
                }
            }

            const validTx = transactions.filter((t) => t?.id != null);
            if (validTx.length) {
                const remoteTxIds = validTx.map((t) => String(t.id));
                const existingTxRows = await this.SyncInbox.findAll({
                    where: {
                        branchId,
                        entityType: 'transaction',
                        remoteId: { [Op.in]: remoteTxIds }
                    },
                    transaction
                });
                const txByRemote = new Map(existingTxRows.map((e) => [e.remoteId, e]));
                for (const tx of validTx) {
                    const remoteId = String(tx.id);
                    const payload = JSON.stringify(tx);
                    const existing = txByRemote.get(remoteId);
                    if (existing) {
                        await existing.update({
                            payload,
                            status: 'received',
                            receivedAt: new Date()
                        }, { transaction });
                    } else {
                        await this.SyncInbox.create({
                            branchId,
                            entityType: 'transaction',
                            remoteId,
                            payload,
                            status: 'received',
                            receivedAt: new Date()
                        }, { transaction });
                    }
                    syncedTransactionIds.push(tx.id);
                }
            }
        });

        return { syncedOrderIds, syncedTransactionIds };
    }

    async buildPullSnapshot({ sinceVersion = '' } = {}) {
        const [categories, products, settingsMap] = await Promise.all([
            this.Category.findAll({
                attributes: ['id', 'name', 'updatedAt'],
                order: [['name', 'ASC']]
            }),
            this.Product.findAll({
                attributes: ['id', 'name', 'barcode', 'price', 'description', 'unit', 'updatedAt'],
                include: this.Category ? [{ model: this.Category, attributes: ['name'], required: false }] : [],
                order: [['name', 'ASC']]
            }),
            this.getSettingsMap(this.pullSettingKeys)
        ]);

        const timestamps = [...categories, ...products]
            .map(row => row.updatedAt)
            .filter(Boolean)
            .map(value => new Date(value).getTime());
        const version = timestamps.length
            ? new Date(Math.max(...timestamps)).toISOString()
            : new Date(0).toISOString();

        if (sinceVersion && sinceVersion === version) {
            return { version, notModified: true };
        }

        return {
            version,
            generatedAt: new Date().toISOString(),
            categories: categories.map(category => ({
                id: category.id,
                name: category.name
            })),
            products: products.map(product => {
                const plain = product.get({ plain: true });
                return {
                    id: plain.id,
                    name: plain.name,
                    barcode: plain.barcode,
                    price: plain.price,
                    description: plain.description,
                    unit: plain.unit,
                    categoryName: plain.Category?.name || null
                };
            }),
            settings: settingsMap
        };
    }

    async applyPullSnapshot(snapshot) {
        const categories = Array.isArray(snapshot?.categories) ? snapshot.categories : [];
        const products = Array.isArray(snapshot?.products) ? snapshot.products : [];
        const settings = snapshot?.settings || {};

        let createdCategories = 0;
        let createdProducts = 0;
        let updatedProducts = 0;
        let updatedSettings = 0;

        await this.sequelize.transaction(async (transaction) => {
            // --- KATEGORİLER ---
            const dbCategories = await this.Category.findAll({ transaction });
            const categoryIdByName = new Map(dbCategories.map((c) => [c.name.trim(), c.id]));

            const newCategories = categories
                .map(c => (c?.name || '').trim())
                .filter(name => name && !categoryIdByName.has(name))
                .map(name => ({ name }));

            if (newCategories.length > 0) {
                const created = await this.Category.bulkCreate(newCategories, {
                    ignoreDuplicates: true,
                    transaction
                });
                created.forEach(c => categoryIdByName.set(c.name.trim(), c.id));
                createdCategories = created.length;
            }

            // --- ÜRÜNLER ---
            const incomingBarcodes = products.map(p => p.barcode).filter(Boolean);
            const incomingNames = products.map(p => (p.name || '').trim()).filter(Boolean);

            const dbProducts = await this.Product.findAll({
                attributes: ['id', 'name', 'barcode'],
                where: {
                    [Op.or]: [
                        incomingBarcodes.length > 0 ? { barcode: { [Op.in]: incomingBarcodes } } : null,
                        incomingNames.length > 0 ? { name: { [Op.in]: incomingNames } } : null
                    ].filter(Boolean)
                },
                transaction
            });
            const byBarcode = new Map();
            const byName = new Map();
            for (const p of dbProducts) {
                if (p.barcode) byBarcode.set(p.barcode, p);
                byName.set(p.name.trim(), p);
            }

            const toUpdate = []; // [localProduct, updateData]
            const toCreate = []; // [updateData + stock/costPrice]

            for (const product of products) {
                const name = (product?.name || '').trim();
                if (!name) continue;

                const localProduct = (product.barcode && byBarcode.get(product.barcode)) || byName.get(name) || null;

                const updateData = {
                    name,
                    price: parseFloat(product.price) || 0,
                    description: product.description || '',
                    unit: product.unit || 'piece',
                    barcode: product.barcode || null
                };
                const categoryId = product.categoryName
                    ? categoryIdByName.get((product.categoryName || '').trim())
                    : null;
                if (categoryId) updateData.CategoryId = categoryId;

                if (localProduct) {
                    toUpdate.push([localProduct, updateData]);
                } else {
                    toCreate.push({ ...updateData, stock: 0, costPrice: 0 });
                }
            }

            // Transaction içinde sınırsız Promise.all yerine sabit batch kullan.
            for (let i = 0; i < toUpdate.length; i += SYNC_UPDATE_BATCH_SIZE) {
                const batch = toUpdate.slice(i, i + SYNC_UPDATE_BATCH_SIZE);
                await Promise.all(
                    batch.map(([p, data]) => p.update(data, { transaction }))
                );
            }
            updatedProducts = toUpdate.length;

            // Yeni ürünleri toplu oluştur
            if (toCreate.length > 0) {
                await this.Product.bulkCreate(toCreate, {
                    ignoreDuplicates: false,
                    transaction
                });
                createdProducts = toCreate.length;
            }

            // --- AYARLAR ---
            const settingUpserts = this.pullSettingKeys
                .filter(key => key in settings)
                .map(key => this.Setting.upsert(
                    { key, value: String(settings[key] ?? '') },
                    { transaction }
                ));
            await Promise.all(settingUpserts);
            updatedSettings = settingUpserts.length;
        });

        if (updatedSettings > 0) {
            invalidateSettingsCache();
        }

        return {
            createdCategories,
            createdProducts,
            updatedProducts,
            updatedSettings,
            generatedAt: snapshot?.generatedAt || ''
        };
    }

    async pullNow() {
        if (this.isPulling) {
            return { success: false, skipped: true, message: 'Pull senkron zaten çalışıyor.' };
        }

        this.isPulling = true;
        const runAt = new Date();

        try {
            const config = await this.loadConfig();

            if (config.syncRole !== 'branch') {
                const message = 'Pull senkron yalnızca sube modunda çalışır.';
                await this.recordPullStatus('skipped', message, runAt);
                return { success: false, skipped: true, message };
            }

            if (!config.syncPullUrl) {
                const message = 'Merkez pull URL ayarı boş.';
                await this.recordPullStatus('error', message, runAt);
                return { success: false, message };
            }

            const response = await axios.post(config.syncPullUrl, {
                secret: config.syncSecret,
                branchId: config.syncBranchId,
                sinceVersion: config.syncLastPullVersion || '',
                requestedAt: runAt.toISOString()
            }, { timeout: 15000 });

            if (!response.data?.success || !response.data?.snapshot) {
                throw new Error(response.data?.error || 'Merkezden geçerli snapshot alınamadı.');
            }

            if (response.data.snapshot.notModified) {
                await this.upsertSetting('syncLastPullVersion', response.data.snapshot.version || '');
                await this.recordPullStatus('success', 'Sync snapshot değişmedi.', runAt);
                return { success: true, notModified: true, version: response.data.snapshot.version };
            }

            const applyResult = await this.applyPullSnapshot(response.data.snapshot);
            await this.upsertSetting('syncLastPullVersion', response.data.snapshot.version || '');
            const message = `${applyResult.createdCategories} kategori, ${applyResult.createdProducts} yeni ürün, ${applyResult.updatedProducts} güncel ürün uygulandı.`;
            await this.recordPullStatus('success', message, runAt);

            return {
                success: true,
                message,
                ...applyResult,
                url: config.syncPullUrl
            };
        } catch (error) {
            const message = error.response?.data?.error || error.message || 'Pull senkron hatası';
            await this.recordPullStatus('error', message, runAt);
            return { success: false, message };
        } finally {
            this.isPulling = false;
        }
    }
}

module.exports = SyncService;
