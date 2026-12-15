// Client-side isolated in-memory Demo API for YMS Adisyon POS
// Runs ONLY when import.meta.env.VITE_DEMO_MODE === '1'

const IMG_BASE = '/assets/demo/';

function createSeed() {
    const categories = [
        { id: 1, name: 'ÇORBALAR', sortOrder: 1 },
        { id: 2, name: 'PİDELER', sortOrder: 2 },
        { id: 3, name: 'IZGARA SERVİS', sortOrder: 3 },
        { id: 4, name: 'İÇECEKLER', sortOrder: 4 }
    ];

    const products = [
        { id: 1, CategoryId: 1, name: 'Paça Çorba', price: 200, costPrice: 70, stock: 99, unit: 'Porsiyon', sortOrder: 1, imageUrl: IMG_BASE + 'prod_37_paca_corba.jpg', description: 'Geleneksel şifalı paça çorbası.' },
        { id: 2, CategoryId: 1, name: 'İşkembe Çorbası', price: 180, costPrice: 65, stock: 99, unit: 'Porsiyon', sortOrder: 2, imageUrl: IMG_BASE + 'prod_38_i_skembe_corbasi.jpg', description: 'Özenle hazırlanmış işkembe çorbası.' },
        { id: 3, CategoryId: 1, name: 'Karışık Çorba', price: 200, costPrice: 70, stock: 99, unit: 'Porsiyon', sortOrder: 3, imageUrl: IMG_BASE + 'prod_55_karisik_corba.jpg', description: 'İşkembe & paça karışık.' },
        { id: 4, CategoryId: 1, name: 'Mercimek Çorba', price: 120, costPrice: 35, stock: 99, unit: 'Porsiyon', sortOrder: 4, imageUrl: IMG_BASE + 'prod_35_mercimek_corba.jpg', description: 'Süzme kırmızı mercimek.' },
        { id: 5, CategoryId: 2, name: 'Kuşbaşılı Kaşarlı Pide', price: 250, costPrice: 95, stock: 99, unit: 'Porsiyon', sortOrder: 1, imageUrl: IMG_BASE + 'prod_8_kusbasili_kasarli_pide.jpg', description: 'Dana kuşbaşı ve eritilmiş kaşar.' },
        { id: 6, CategoryId: 2, name: 'Kuşbaşı Pide', price: 230, costPrice: 85, stock: 99, unit: 'Porsiyon', sortOrder: 2, imageUrl: IMG_BASE + 'prod_2_kusbasi_pide.jpg', description: 'Tane tane dana kuşbaşı.' },
        { id: 7, CategoryId: 2, name: 'Kıymalı Pide', price: 210, costPrice: 75, stock: 99, unit: 'Porsiyon', sortOrder: 3, imageUrl: IMG_BASE + 'prod_1_kiymali_pide.jpg', description: 'Özenle hazırlanmış dana kıymalı.' },
        { id: 8, CategoryId: 2, name: 'Karışık Pide', price: 240, costPrice: 90, stock: 99, unit: 'Porsiyon', sortOrder: 4, imageUrl: IMG_BASE + 'prod_6_karisik_pide.jpg', description: 'Kuşbaşı, kıyma ve kaşar.' },
        { id: 9, CategoryId: 2, name: 'Mevlana Pide', price: 220, costPrice: 80, stock: 99, unit: 'Porsiyon', sortOrder: 5, imageUrl: IMG_BASE + 'prod_7_mevlana_pide.jpg', description: 'Konya usulü Mevlana pide.' },
        { id: 10, CategoryId: 3, name: 'Adana Servis', price: 280, costPrice: 110, stock: 99, unit: 'Porsiyon', sortOrder: 1, imageUrl: IMG_BASE + 'prod_18_adana_servis.jpg', description: 'Zırh kıyması acılı Adana kebap.' },
        { id: 11, CategoryId: 3, name: 'Köfte Servis', price: 260, costPrice: 100, stock: 99, unit: 'Porsiyon', sortOrder: 2, imageUrl: IMG_BASE + 'prod_17_kofte_servis.jpg', description: 'Izgara kasap köfte.' },
        { id: 12, CategoryId: 3, name: 'Karışık Izgara', price: 420, costPrice: 170, stock: 99, unit: 'Porsiyon', sortOrder: 3, imageUrl: IMG_BASE + 'prod_21_karisik_izgara_servis.jpg', description: 'Adana, köfte, şiş ve kanat.' },
        { id: 13, CategoryId: 4, name: 'Şişe Ayran', price: 40, costPrice: 15, stock: 99, unit: 'Adet', sortOrder: 1, imageUrl: IMG_BASE + 'prod_54_sise_ayran.jpg', description: 'Soğuk cam şişe ayran.' },
        { id: 14, CategoryId: 4, name: 'Şalgam', price: 45, costPrice: 16, stock: 99, unit: 'Adet', sortOrder: 2, imageUrl: IMG_BASE + 'prod_51_salgam.png', description: 'Adana şalgam suyu.' },
        { id: 15, CategoryId: 4, name: 'Duble Çay', price: 30, costPrice: 6, stock: 99, unit: 'Adet', sortOrder: 3, imageUrl: IMG_BASE + 'prod_57_duble_cay.jpg', description: 'Taze demlenmiş Rize çayı.' },
        { id: 16, CategoryId: 4, name: 'Su', price: 20, costPrice: 5, stock: 99, unit: 'Adet', sortOrder: 4, imageUrl: IMG_BASE + 'prod_52_su.png', description: '0.5L doğal kaynak suyu.' }
    ];

    const tables = [];
    for (let i = 1; i <= 12; i++) {
        tables.push({ id: i, name: `MASA-${i}`, category: 'SALON', status: 'empty', qrToken: `demo-qr-${i}` });
    }
    tables.push({ id: 13, name: 'CARİ-1', category: 'CARİLER', status: 'empty', qrToken: 'demo-qr-13' });
    tables.push({ id: 14, name: 'CARİ-2', category: 'CARİLER', status: 'empty', qrToken: 'demo-qr-14' });
    tables.push({ id: 15, name: 'Paket 1', category: 'takeaway', status: 'occupied', qrToken: 'demo-qr-15' });
    tables.push({ id: 16, name: 'Gel-Al 1', category: 'gelal', status: 'empty', qrToken: 'demo-qr-16' });

    tables[0].status = 'occupied';
    tables[3].status = 'occupied';

    const nowISO = new Date().toISOString();
    const orders = [
        {
            id: 101,
            TableId: 1,
            status: 'pending',
            totalAmount: 530,
            discount: 0,
            note: 'Paça bol sarımsaklı olsun',
            customerAddress: '',
            paymentMethod: null,
            CourierId: null,
            isSeenByCashier: true,
            isSeenByWaiter: true,
            isSeenByKitchen: true,
            createdAt: nowISO,
            updatedAt: nowISO,
            OrderItems: [
                { id: 1001, OrderId: 101, ProductId: 5, quantity: 1, price: 250, preparedQuantity: 0, deliveredQuantity: 0, isWaste: false, createdAt: nowISO },
                { id: 1002, OrderId: 101, ProductId: 1, quantity: 1, price: 200, preparedQuantity: 0, deliveredQuantity: 0, isWaste: false, createdAt: nowISO },
                { id: 1003, OrderId: 101, ProductId: 13, quantity: 2, price: 40, preparedQuantity: 2, deliveredQuantity: 2, isWaste: false, createdAt: nowISO }
            ]
        },
        {
            id: 102,
            TableId: 4,
            status: 'served',
            totalAmount: 325,
            discount: 0,
            note: '',
            customerAddress: '',
            paymentMethod: null,
            CourierId: null,
            isSeenByCashier: true,
            isSeenByWaiter: true,
            isSeenByKitchen: true,
            createdAt: nowISO,
            updatedAt: nowISO,
            OrderItems: [
                { id: 1004, OrderId: 102, ProductId: 10, quantity: 1, price: 280, preparedQuantity: 1, deliveredQuantity: 1, isWaste: false, createdAt: nowISO },
                { id: 1005, OrderId: 102, ProductId: 14, quantity: 1, price: 45, preparedQuantity: 1, deliveredQuantity: 1, isWaste: false, createdAt: nowISO }
            ]
        },
        {
            id: 103,
            TableId: 15,
            status: 'pending',
            totalAmount: 480,
            discount: 0,
            note: 'Kapıda nakit',
            customerAddress: 'Atatürk Mah. 12. Sokak No:4',
            paymentMethod: null,
            CourierId: 5,
            isSeenByCashier: true,
            isSeenByWaiter: true,
            isSeenByKitchen: true,
            createdAt: nowISO,
            updatedAt: nowISO,
            OrderItems: [
                { id: 1006, OrderId: 103, ProductId: 3, quantity: 2, price: 200, preparedQuantity: 0, deliveredQuantity: 0, isWaste: false, createdAt: nowISO },
                { id: 1007, OrderId: 103, ProductId: 13, quantity: 2, price: 40, preparedQuantity: 2, deliveredQuantity: 2, isWaste: false, createdAt: nowISO }
            ]
        },
        {
            id: 100,
            TableId: 6,
            status: 'paid',
            totalAmount: 640,
            discount: 0,
            note: '',
            customerAddress: '',
            paymentMethod: 'cash',
            CourierId: null,
            isSeenByCashier: true,
            isSeenByWaiter: true,
            isSeenByKitchen: true,
            createdAt: nowISO,
            updatedAt: nowISO,
            OrderItems: [
                { id: 1000, OrderId: 100, ProductId: 12, quantity: 1, price: 420, preparedQuantity: 1, deliveredQuantity: 1, isWaste: false, createdAt: nowISO },
                { id: 999, OrderId: 100, ProductId: 9, quantity: 1, price: 220, preparedQuantity: 1, deliveredQuantity: 1, isWaste: false, createdAt: nowISO }
            ]
        }
    ];

    const users = [
        { id: 1, username: 'demo', role: 'admin', color: '#eab308' },
        { id: 2, username: 'kasa', role: 'cashier', color: '#10b981' },
        { id: 3, username: 'garson', role: 'waiter', color: '#38bdf8' },
        { id: 4, username: 'mutfak', role: 'kitchen', color: '#f97316' },
        { id: 5, username: 'kurye', role: 'courier', color: '#a855f7' }
    ];

    const customers = [
        { id: 1, name: 'Ahmet Yılmaz', phone: '0532 111 22 33', address: 'Atatürk Mah. No:14', balance: 650, Transactions: [] },
        { id: 2, name: 'Mehmet Demir', phone: '0544 222 33 44', address: 'Cumhuriyet Cad. No:8', balance: 320, Transactions: [] }
    ];

    const expenses = [
        { id: 1, description: 'Günlük Ekmek & Malzeme', amount: 350, category: 'Malzeme', date: nowISO.slice(0, 10), createdAt: nowISO }
    ];

    const settings = {
        shopName: 'YMS Demo Restoran',
        companyName: 'YMS Demo Restoran',
        businessName: 'YMS Demo Restoran',
        title: 'YMS Demo Restoran',
        shopType: 'restaurant',
        lisansOnaylandi: 'true',
        setupCompleted: 'true',
        shopLogo: '/demo/logo.png',
        logoUrl: '/demo/logo.png',
        tableZones: 'SALON,CARİLER',
        allowTakeaway: 'true',
        allowGelAl: 'true',
        enableCashierKitchenPanel: 'true',
        showStatusButtons: 'true',
        enableStockTracking: 'false',
        showSaveButton: 'false',
        mergePaymentButtons: 'false',
        receiptHeader: 'YMS DEMO RESTORAN',
        receiptFooter: 'Afiyet Olsun — YMS Adisyon',
        licenseExpiry: '2027-12-31'
    };

    const demoProgress = { order: false, kitchen: false, payment: false, report: false };

    return { categories, products, tables, orders, users, customers, expenses, settings, demoProgress, nextId: 2000 };
}

const DEMO_STORAGE_KEY = 'yms_demo_db_v1';

function loadDemoDb() {
    try {
        const raw = sessionStorage.getItem(DEMO_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.tables) && Array.isArray(parsed.products)) {
                if (!parsed.demoProgress) {
                    parsed.demoProgress = { order: false, kitchen: false, payment: false, report: false };
                }
                return parsed;
            }
        }
    } catch (_) {}
    return createSeed();
}

let db = loadDemoDb();

function saveDemoDb() {
    try {
        sessionStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(db));
        window.dispatchEvent(new CustomEvent('demo-state-change', { detail: { ...db.demoProgress } }));
    } catch (_) {}
}

export function getDemoProgress() {
    return { ...(db.demoProgress || { order: false, kitchen: false, payment: false, report: false }) };
}

export function resetDemoState() {
    try {
        sessionStorage.removeItem(DEMO_STORAGE_KEY);
    } catch (_) {}
    db = createSeed();
    saveDemoDb();
    notifySocket();
}

function markProgress(key) {
    if (!db.demoProgress) {
        db.demoProgress = { order: false, kitchen: false, payment: false, report: false };
    }
    if (!db.demoProgress[key]) {
        db.demoProgress[key] = true;
        saveDemoDb();
    }
}

function emitDemoToast(message) {
    try {
        window.dispatchEvent(new CustomEvent('demo-toast', { detail: { message } }));
    } catch (_) {}
}

function notifySocket() {
    saveDemoDb();
    try {
        if (window.__demoSocket && typeof window.__demoSocket._trigger === 'function') {
            window.__demoSocket._trigger('tablesUpdate');
        }
    } catch (_) {}
}

function hydrateProduct(p) {
    if (!p) return null;
    const cat = db.categories.find(c => c.id === p.CategoryId) || { id: 99, name: 'Sistem', sortOrder: 999 };
    return { ...p, Category: cat };
}

function hydrateOrder(o) {
    if (!o) return null;
    const tbl = db.tables.find(t => t.id === o.TableId) || { id: o.TableId, name: `MASA-${o.TableId}`, category: 'SALON' };
    const items = (o.OrderItems || []).map(it => {
        const prod = db.products.find(p => p.id === it.ProductId);
        return { ...it, Product: hydrateProduct(prod) };
    });
    const subtotal = items.reduce((s, i) => s + (i.isWaste ? 0 : Number(i.price) * Number(i.quantity)), 0);
    return { ...o, totalAmount: subtotal, Table: { ...tbl }, OrderItems: items };
}

function activeOrderForTable(tableId) {
    return db.orders.find(o => o.TableId === Number(tableId) && !['paid', 'cancelled'].includes(o.status));
}

function jsonResp(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' }
    });
}

function parseBody(init) {
    if (!init || !init.body) return {};
    if (typeof init.body === 'string') {
        try { return JSON.parse(init.body); } catch (_) { return {}; }
    }
    return {};
}

export function ensureDemoSession() {
    if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'dark');
    if (!localStorage.getItem('token') || !localStorage.getItem('currentUser')) {
        const defaultUser = { id: 1, username: 'demo', role: 'admin', color: '#eab308' };
        localStorage.setItem('token', 'demo-jwt-token-local');
        localStorage.setItem('currentUser', JSON.stringify(defaultUser));
    }
}

export function installDemoMockApi() {
    if (window.__demoMockInstalled) return;
    window.__demoMockInstalled = true;

    if (!localStorage.getItem('theme')) localStorage.setItem('theme', 'dark');

    const realFetch = window.fetch.bind(window);

    window.fetch = async (input, init = {}) => {
        const rawUrl = typeof input === 'string' ? input : (input?.url || '');
        const urlObj = new URL(rawUrl, window.location.origin);
        const path = urlObj.pathname;
        const method = (init?.method || 'GET').toUpperCase();

        if (!path.startsWith('/api')) {
            return realFetch(input, init);
        }

        const body = parseBody(init);

        // 1. License, Hardware & Destructive Admin Simulations
        if (path === '/api/license/status') {
            return jsonResp({ status: 'GECERLI', valid: true, message: '', licenseExpiry: '2027-12-31' });
        }
        if (
            path.startsWith('/api/print') ||
            path.startsWith('/api/printer') ||
            path.startsWith('/api/admin/backup') ||
            path.startsWith('/api/admin/reset') ||
            path.startsWith('/api/admin/clear') ||
            (path.startsWith('/api/license/') && method !== 'GET')
        ) {
            emitDemoToast('Demo modunda simüle edildi — gerçek sunucu/yazıcı etkilenmedi');
            return jsonResp({ success: true, simulated: true, message: 'Demo modunda simüle edildi' });
        }
        if (path === '/api/settings' || path === '/api/public/settings') {
            if (method === 'GET') return jsonResp(db.settings);
            Object.assign(db.settings, body);
            saveDemoDb();
            return jsonResp({ success: true, settings: db.settings });
        }
        if (path === '/api/settings/update-bulk') {
            Object.assign(db.settings, body);
            saveDemoDb();
            return jsonResp({ success: true });
        }

        // 2. Auth
        if (path === '/api/auth/login' && method === 'POST') {
            const uname = String(body.username || 'demo').trim().toLowerCase();
            const found = db.users.find(u => u.username === uname) || db.users[0];
            return jsonResp({ success: true, token: 'demo-jwt-token-local', user: found });
        }
        if (path === '/api/auth/logout') {
            return jsonResp({ success: true });
        }

        // 3. Categories & Products
        if (path === '/api/categories' && method === 'GET') {
            return jsonResp(db.categories);
        }
        if (path === '/api/products' && method === 'GET') {
            const visible = db.products.filter(p => p.unit !== 'ekstra').map(hydrateProduct);
            return jsonResp(visible);
        }
        if (path === '/api/products/popular') {
            return jsonResp(db.products.slice(0, 6).map(hydrateProduct));
        }
        if (path === '/api/public/menu') {
            const menu = db.categories.map(cat => ({
                ...cat,
                Products: db.products.filter(p => p.CategoryId === cat.id && p.unit !== 'ekstra')
            }));
            return jsonResp(menu);
        }

        // 4. Tables & Orders
        if (path === '/api/tables' && method === 'GET') {
            const res = db.tables.map(t => {
                const ord = activeOrderForTable(t.id);
                return {
                    ...t,
                    status: ord ? 'occupied' : 'empty',
                    Orders: ord ? [hydrateOrder(ord)] : []
                };
            });
            return jsonResp(res);
        }

        const fastAddMatch = path.match(/^\/api\/tables\/(\d+)\/fast-add$/);
        if (fastAddMatch && method === 'POST') {
            const tableId = Number(fastAddMatch[1]);
            const tbl = db.tables.find(t => t.id === tableId);
            if (!tbl) return jsonResp({ error: 'Masa bulunamadı' }, 404);
            const prod = db.products.find(p => p.id === Number(body.productId));
            if (!prod) return jsonResp({ error: 'Ürün bulunamadı' }, 404);
            const qty = Number(body.quantity || 1);

            let ord = activeOrderForTable(tableId);
            if (!ord) {
                ord = {
                    id: db.nextId++, TableId: tableId, status: 'pending', totalAmount: 0, discount: 0,
                    note: '', customerAddress: '', paymentMethod: null, CourierId: null,
                    isSeenByCashier: true, isSeenByWaiter: true, isSeenByKitchen: true,
                    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), OrderItems: []
                };
                db.orders.unshift(ord);
                tbl.status = 'occupied';
            }
            const ex = ord.OrderItems.find(i => i.ProductId === prod.id && !i.isWaste);
            if (ex) ex.quantity += qty;
            else ord.OrderItems.push({ id: db.nextId++, OrderId: ord.id, ProductId: prod.id, quantity: qty, price: prod.price, preparedQuantity: 0, deliveredQuantity: 0, isWaste: false, createdAt: new Date().toISOString() });
            ord.status = 'pending';
            ord.updatedAt = new Date().toISOString();
            markProgress('order');
            notifySocket();
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        const tblOrderMatch = path.match(/^\/api\/tables\/(\d+)\/(?:active-order|order)$/);
        if (tblOrderMatch && method === 'GET') {
            const ord = activeOrderForTable(Number(tblOrderMatch[1]));
            return jsonResp(ord ? hydrateOrder(ord) : null);
        }

        const tblCreateOrderMatch = path.match(/^\/api\/tables\/(\d+)\/orders$/);
        if (tblCreateOrderMatch && method === 'POST') {
            const tableId = Number(tblCreateOrderMatch[1]);
            const tbl = db.tables.find(t => t.id === tableId);
            if (!tbl) return jsonResp({ error: 'Masa bulunamadı' }, 404);
            let ord = activeOrderForTable(tableId);
            if (!ord) {
                ord = {
                    id: db.nextId++, TableId: tableId, status: 'pending', totalAmount: 0, discount: 0,
                    note: body.note || '', customerAddress: body.customerAddress || '', paymentMethod: null, CourierId: null,
                    isSeenByCashier: true, isSeenByWaiter: true, isSeenByKitchen: true,
                    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), OrderItems: []
                };
                db.orders.unshift(ord);
                tbl.status = 'occupied';
            }
            const incoming = Array.isArray(body.items) ? body.items : [];
            incoming.forEach(it => {
                const prod = db.products.find(p => p.id === Number(it.productId || it.ProductId));
                if (!prod) return;
                const qty = Number(it.quantity || 1);
                const ex = ord.OrderItems.find(x => x.ProductId === prod.id && !x.isWaste);
                if (ex) ex.quantity += qty;
                else ord.OrderItems.push({ id: db.nextId++, OrderId: ord.id, ProductId: prod.id, quantity: qty, price: prod.price, preparedQuantity: 0, deliveredQuantity: 0, isWaste: false, createdAt: new Date().toISOString() });
            });
            ord.status = 'pending';
            ord.updatedAt = new Date().toISOString();
            markProgress('order');
            notifySocket();
            return jsonResp(hydrateOrder(ord));
        }

        const publicBillMatch = path.match(/^\/api\/public\/bill\/(\d+)$/);
        if (publicBillMatch && method === 'GET') {
            const tableId = Number(publicBillMatch[1]);
            const tbl = db.tables.find(t => t.id === tableId);
            const ord = activeOrderForTable(tableId);
            const hydrated = ord ? hydrateOrder(ord) : null;
            return jsonResp({
                tableName: tbl?.name || `MASA-${tableId}`,
                hasOrder: Boolean(hydrated),
                items: (hydrated?.OrderItems || []).filter(i => !i.isWaste).map(i => ({
                    name: i.Product?.name || 'Ürün',
                    quantity: i.quantity,
                    price: i.price,
                    total: Number(i.price) * Number(i.quantity)
                })),
                subtotal: hydrated?.totalAmount || 0,
                discount: hydrated?.discount || 0,
                total: Math.max(0, (hydrated?.totalAmount || 0) - (hydrated?.discount || 0))
            });
        }

        if (path === '/api/orders/add-extra' && method === 'POST') {
            const tableId = Number(body.tableId);
            const tbl = db.tables.find(t => t.id === tableId);
            if (!tbl) return jsonResp({ error: 'Masa bulunamadı' }, 404);
            const cleanName = String(body.name || '').trim();
            const qty = Math.max(1, parseInt(body.quantity, 10) || 1);
            const price = Number(body.price) || 0;
            const costPrice = Number(body.costPrice) || 0;

            let ord = activeOrderForTable(tableId);
            if (!ord) {
                ord = {
                    id: db.nextId++, TableId: tableId, status: 'served', totalAmount: 0, discount: 0,
                    note: '', customerAddress: '', paymentMethod: null, CourierId: null,
                    isSeenByCashier: true, isSeenByWaiter: true, isSeenByKitchen: true,
                    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), OrderItems: []
                };
                db.orders.unshift(ord);
                tbl.status = 'occupied';
            }
            const prod = { id: db.nextId++, CategoryId: 99, name: cleanName, price, costPrice, stock: 0, unit: 'ekstra', sortOrder: 9999 };
            db.products.push(prod);
            const item = { id: db.nextId++, OrderId: ord.id, ProductId: prod.id, quantity: qty, price, preparedQuantity: qty, deliveredQuantity: qty, isWaste: false, createdAt: new Date().toISOString() };
            ord.OrderItems.push(item);
            if (costPrice > 0) {
                db.expenses.unshift({ id: db.nextId++, description: `Ekstra Alış: ${cleanName} (${qty}x) [${tbl.name}]`, amount: Number((costPrice * qty).toFixed(2)), category: 'Ekstra Alış', date: new Date().toISOString().slice(0, 10), createdAt: new Date().toISOString() });
            }
            markProgress('order');
            notifySocket();
            return jsonResp({ success: true, orderId: ord.id, item, expenseCreated: costPrice > 0 });
        }

        const decMatch = path.match(/^\/api\/orders\/(\d+)\/items\/decrease$/);
        if (decMatch && method === 'POST') {
            const ord = db.orders.find(o => o.id === Number(decMatch[1]));
            if (!ord) return jsonResp({ error: 'Sipariş bulunamadı' }, 404);
            const pid = Number(body.productId);
            const amt = Number(body.amount || 1);
            const idx = ord.OrderItems.findIndex(i => i.ProductId === pid);
            if (idx >= 0) {
                if (body.isWaste) {
                    ord.OrderItems[idx].isWaste = true;
                } else {
                    ord.OrderItems[idx].quantity -= amt;
                    if (ord.OrderItems[idx].quantity <= 0) ord.OrderItems.splice(idx, 1);
                }
            }
            if (!ord.OrderItems.length) {
                ord.status = 'cancelled';
                const tbl = db.tables.find(t => t.id === ord.TableId);
                if (tbl) tbl.status = 'empty';
            }
            notifySocket();
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        const payMatch = path.match(/^\/api\/orders\/(\d+)\/pay$/);
        if (payMatch && method === 'POST') {
            const ord = db.orders.find(o => o.id === Number(payMatch[1]));
            if (!ord) return jsonResp({ error: 'Sipariş bulunamadı' }, 404);
            ord.status = 'paid';
            ord.paymentMethod = body.paymentMethod || 'cash';
            ord.updatedAt = new Date().toISOString();
            const tbl = db.tables.find(t => t.id === ord.TableId);
            if (tbl) tbl.status = 'empty';
            markProgress('payment');
            notifySocket();
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        const discMatch = path.match(/^\/api\/orders\/(\d+)\/discount$/);
        if (discMatch) {
            const ord = db.orders.find(o => o.id === Number(discMatch[1]));
            if (ord) { ord.discount = Number(body.discount || 0); notifySocket(); }
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        const noteMatch = path.match(/^\/api\/orders\/(\d+)\/note$/);
        if (noteMatch) {
            const ord = db.orders.find(o => o.id === Number(noteMatch[1]));
            if (ord) { ord.note = body.note || ''; saveDemoDb(); }
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        const addrMatch = path.match(/^\/api\/orders\/(\d+)\/address$/);
        if (addrMatch) {
            const ord = db.orders.find(o => o.id === Number(addrMatch[1]));
            if (ord) { ord.customerAddress = body.customerAddress || ''; saveDemoDb(); }
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        const stMatch = path.match(/^\/api\/orders\/(\d+)\/status$/);
        if (stMatch) {
            const ord = db.orders.find(o => o.id === Number(stMatch[1]));
            if (ord) {
                ord.status = body.status || 'ready';
                if (ord.status === 'ready' || ord.status === 'served') {
                    ord.OrderItems.forEach(i => { i.preparedQuantity = i.quantity; });
                    markProgress('kitchen');
                }
                ord.updatedAt = new Date().toISOString();
                notifySocket();
            }
            return jsonResp({ success: true, order: hydrateOrder(ord) });
        }

        if (path === '/api/orders/history') {
            const paid = db.orders.filter(o => o.status === 'paid').map(hydrateOrder);
            return jsonResp({ orders: paid, totalItems: paid.length, totalPages: 1, currentPage: 1 });
        }

        // 5. Kitchen
        if (path === '/api/kitchen/orders') {
            const list = db.orders
                .filter(o => ['pending', 'ready'].includes(o.status))
                .map(hydrateOrder)
                .map(o => ({ ...o, OrderItems: o.OrderItems.filter(i => i.Product?.unit !== 'ekstra') }))
                .filter(o => o.OrderItems.length > 0);
            return jsonResp(list);
        }
        if (path === '/api/kitchen/completed') {
            return jsonResp(db.orders.filter(o => ['served', 'completed'].includes(o.status)).map(hydrateOrder));
        }

        // 6. Move / Merge
        if (path === '/api/tables/move' && method === 'POST') {
            const fromOrd = activeOrderForTable(body.sourceTableId);
            if (fromOrd) {
                const src = db.tables.find(t => t.id === Number(body.sourceTableId));
                const dst = db.tables.find(t => t.id === Number(body.targetTableId));
                fromOrd.TableId = Number(body.targetTableId);
                if (src) src.status = 'empty';
                if (dst) dst.status = 'occupied';
                notifySocket();
            }
            return jsonResp({ success: true });
        }
        if (path === '/api/tables/merge' && method === 'POST') {
            const srcOrd = activeOrderForTable(body.sourceTableId);
            const dstOrd = activeOrderForTable(body.targetTableId);
            if (srcOrd && dstOrd) {
                srcOrd.OrderItems.forEach(it => dstOrd.OrderItems.push({ ...it, OrderId: dstOrd.id }));
                srcOrd.status = 'cancelled';
                const src = db.tables.find(t => t.id === Number(body.sourceTableId));
                if (src) src.status = 'empty';
                notifySocket();
            }
            return jsonResp({ success: true });
        }

        // 7. Reports, Expenses, Customers, Couriers, Users
        if (path === '/api/reports/daily') {
            if (method === 'DELETE') {
                emitDemoToast('Demo modunda simüle edildi — veriler sıfırlanmadı');
                return jsonResp({ success: true, message: 'Demo modunda simüle edildi' });
            }
            markProgress('report');
            const paid = db.orders.filter(o => o.status === 'paid').map(hydrateOrder);
            const cancelled = db.orders.filter(o => o.status === 'cancelled').map(hydrateOrder);
            const netOf = (o) => Math.max(0, Number(o.totalAmount || 0) - Number(o.discount || 0));

            let cash = 0, pos = 0, veresiye = 0;
            let hallRevenue = 0, takeawayRevenue = 0, gelAlRevenue = 0;
            let totalCost = 0;
            const prodMap = {};
            const tblMap = {};

            paid.forEach(o => {
                const net = netOf(o);
                const pm = o.paymentMethod || 'cash';
                if (pm === 'credit_card' || pm === 'pos') pos += net;
                else if (pm === 'veresiye' || pm === 'credit') veresiye += net;
                else cash += net;

                const cat = (o.Table?.category || '').toLowerCase();
                if (cat === 'takeaway') takeawayRevenue += net;
                else if (cat === 'gelal') gelAlRevenue += net;
                else hallRevenue += net;

                const tId = o.TableId || 0;
                if (!tblMap[tId]) {
                    tblMap[tId] = { id: tId, name: o.Table?.name || `MASA-${tId}`, zone: o.Table?.category || 'SALON', orderCount: 0, totalRevenue: 0 };
                }
                tblMap[tId].orderCount += 1;
                tblMap[tId].totalRevenue += net;

                (o.OrderItems || []).filter(i => !i.isWaste).forEach(it => {
                    const name = it.Product?.name || 'Ürün';
                    const q = Number(it.quantity || 1);
                    const rev = Number(it.price || 0) * q;
                    const cost = Number(it.Product?.costPrice || 0) * q;
                    totalCost += cost;
                    if (!prodMap[name]) {
                        prodMap[name] = { name, quantity: 0, revenue: 0, category: it.Product?.Category?.name || 'Genel', cost: 0 };
                    }
                    prodMap[name].quantity += q;
                    prodMap[name].revenue += rev;
                    prodMap[name].cost += cost;
                });
            });

            const totalRevenue = cash + pos + veresiye;
            const totalExpenses = db.expenses.reduce((s, e) => s + Number(e.amount || 0), 0);
            const productSales = Object.values(prodMap).sort((a, b) => b.revenue - a.revenue);
            const tableStats = Object.values(tblMap).map(t => ({
                ...t,
                avgOrder: t.orderCount ? Number((t.totalRevenue / t.orderCount).toFixed(2)) : 0
            }));
            const mapOrderRow = (o) => ({
                id: o.id,
                dailyOrderNumber: o.id,
                status: o.status,
                TableId: o.TableId,
                tableName: o.Table?.name || `MASA-${o.TableId}`,
                tableZone: o.Table?.category || 'SALON',
                totalAmount: netOf(o),
                grossAmount: Number(o.totalAmount || 0),
                discount: Number(o.discount || 0),
                paymentMethod: o.paymentMethod || 'cash',
                payments: [],
                customerName: null,
                customerAddress: o.customerAddress || null,
                note: o.note || null,
                lastUpdatedBy: 'demo',
                OrderItems: (o.OrderItems || []).map(it => ({
                    ...it,
                    totalPrice: (Number(it.price || 0) * Number(it.quantity || 1)).toFixed(2)
                })),
                createdAt: o.createdAt,
                updatedAt: o.updatedAt
            });

            return jsonResp({
                date: new Date().toISOString().slice(0, 10),
                totalRevenue: totalRevenue.toFixed(2),
                hallRevenue: hallRevenue.toFixed(2),
                takeawayRevenue: takeawayRevenue.toFixed(2),
                gelAlRevenue: gelAlRevenue.toFixed(2),
                cashRevenue: cash,
                cardRevenue: pos,
                creditRevenue: veresiye,
                totalExpenses: totalExpenses.toFixed(2),
                totalCost: totalCost.toFixed(2),
                netProfit: (totalRevenue - totalExpenses - totalCost).toFixed(2),
                netRevenue: (totalRevenue - totalExpenses).toFixed(2),
                totalOrders: paid.length,
                activeTables: db.tables.filter(t => activeOrderForTable(t.id)).length,
                paymentBreakdown: { cash, pos, veresiye },
                productSales,
                topProducts: productSales.slice(0, 5),
                tableStats,
                ordersList: paid.map(mapOrderRow),
                cancelledOrdersList: cancelled.map(mapOrderRow),
                expenses: db.expenses,
                expensesList: db.expenses,
                ordersPagination: { page: 1, totalPages: 1, totalItems: paid.length },
                cancelledPagination: { page: 1, totalPages: 1, totalItems: cancelled.length }
            });
        }
        if (path === '/api/admin/yearly-revenue') {
            const now = new Date();
            const sampleTotals = [118400, 132600, 127900, 149500, 161200, 174800];
            const series = sampleTotals.map((total, idx) => {
                const d = new Date(now.getFullYear(), now.getMonth() - (sampleTotals.length - 1 - idx), 1);
                const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                return { month: ym, total };
            });
            return jsonResp(series);
        }
        if (path === '/api/courier/orders' && method === 'GET') {
            const takeawayIds = new Set(db.tables.filter(t => t.category === 'takeaway').map(t => t.id));
            const activeTakeaway = db.orders.filter(o => takeawayIds.has(o.TableId) && !['paid', 'cancelled'].includes(o.status)).map(hydrateOrder);
            return jsonResp({
                pool: activeTakeaway.filter(o => !o.CourierId),
                myOrders: activeTakeaway.filter(o => Boolean(o.CourierId))
            });
        }
        if (path === '/api/courier/finances' && method === 'GET') {
            const takeawayIds = new Set(db.tables.filter(t => t.category === 'takeaway').map(t => t.id));
            const delivered = db.orders.filter(o => takeawayIds.has(o.TableId) && o.status === 'paid').map(hydrateOrder);
            const cashTotal = delivered.filter(o => (o.paymentMethod || 'cash') === 'cash').reduce((s, o) => s + Math.max(0, o.totalAmount - (o.discount || 0)), 0);
            const posTotal = delivered.filter(o => ['credit_card', 'pos'].includes(o.paymentMethod)).reduce((s, o) => s + Math.max(0, o.totalAmount - (o.discount || 0)), 0);
            const courierExps = db.expenses.filter(e => e.category === 'Kurye');
            const totalExpenses = courierExps.reduce((s, e) => s + Number(e.amount || 0), 0);
            return jsonResp({ cashTotal, posTotal, totalExpenses, netCash: cashTotal - totalExpenses, deliveredCount: delivered.length, expenses: courierExps });
        }
        const courierTakeMatch = path.match(/^\/api\/courier\/orders\/(\d+)\/take$/);
        if (courierTakeMatch && method === 'POST') {
            const ord = db.orders.find(o => o.id === Number(courierTakeMatch[1]));
            if (ord) { ord.CourierId = 5; notifySocket(); }
            return jsonResp({ success: true });
        }
        const courierDeliverMatch = path.match(/^\/api\/courier\/orders\/(\d+)\/deliver$/);
        if (courierDeliverMatch && method === 'POST') {
            const ord = db.orders.find(o => o.id === Number(courierDeliverMatch[1]));
            if (ord) {
                ord.status = 'paid';
                ord.paymentMethod = body.paymentMethod || 'cash';
                ord.updatedAt = new Date().toISOString();
                const tbl = db.tables.find(t => t.id === ord.TableId);
                if (tbl) tbl.status = 'empty';
                markProgress('payment');
                notifySocket();
            }
            return jsonResp({ success: true });
        }
        if (path === '/api/courier/expenses' && method === 'POST') {
            const exp = { id: db.nextId++, description: body.description || 'Kurye Gideri', amount: Number(body.amount || 0), category: 'Kurye', date: new Date().toISOString().slice(0, 10), createdAt: new Date().toISOString() };
            db.expenses.unshift(exp);
            saveDemoDb();
            return jsonResp({ success: true, expense: exp });
        }
        if (path === '/api/expenses') {
            if (method === 'GET') return jsonResp(db.expenses);
            if (method === 'POST') {
                const exp = { id: db.nextId++, ...body, amount: Number(body.amount || 0), date: body.date || new Date().toISOString().slice(0, 10), createdAt: new Date().toISOString() };
                db.expenses.unshift(exp);
                markProgress('payment');
                saveDemoDb();
                return jsonResp(exp);
            }
        }
        const delExpMatch = path.match(/^\/api\/expenses\/(\d+)$/);
        if (delExpMatch && method === 'DELETE') {
            const eid = Number(delExpMatch[1]);
            db.expenses = db.expenses.filter(e => e.id !== eid);
            saveDemoDb();
            return jsonResp({ success: true });
        }
        if (path === '/api/customers') {
            if (method === 'GET') return jsonResp(db.customers);
            if (method === 'POST') {
                const c = { id: db.nextId++, balance: 0, Transactions: [], ...body };
                db.customers.push(c);
                saveDemoDb();
                return jsonResp(c);
            }
        }
        if (path === '/api/cashier/couriers') {
            return jsonResp([{ id: 5, username: 'kurye', color: '#a855f7', cashTotal: 480, posTotal: 260, deliveredCount: 3 }]);
        }
        if (path === '/api/users') return jsonResp(db.users);
        if (path === '/api/ingredients') return jsonResp([]);
        if (path === '/api/admin/sessions') return jsonResp([{ sid: 'demo-1', username: 'demo', role: 'admin', ip: 'Tarayıcı', lastSeen: new Date().toISOString() }]);

        // Default safe OK for any minor demo endpoints
        return jsonResp({ success: true });
    };
}
