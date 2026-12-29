const { Sequelize, DataTypes } = require('sequelize');
const bcrypt = require('bcryptjs');
// pkg için: pg paketi dinamik require ile yüklendiğinden önceden statik olarak çek
try { require('pg'); } catch(e) {}

require('dotenv').config();


// Her zaman PostgreSQL kullan (SQLite desteği kaldırıldı)
const sequelize = new Sequelize(
    process.env.DB_NAME || 'adisyon_veritabani',
    process.env.DB_USER || 'postgres',
    process.env.DB_PASS || 'AdisyonGucluSifre2026',
    {
        host: process.env.DB_HOST || '127.0.0.1',
        port: parseInt(process.env.DB_PORT) || 5432,
        dialect: 'postgres',
        logging: false,
        retry: {
            match: [
                /SequelizeConnectionError/,
                /SequelizeConnectionRefusedError/,
                /SequelizeHostNotFoundError/,
                /SequelizeHostNotReachableError/,
                /SequelizeInvalidConnectionError/,
                /SequelizeConnectionTimedOutError/,
                /TimeoutError/
            ],
            max: 5 // 5 kez yeniden dene
        },
        dialectOptions: {
            statement_timeout: 15000,
            idle_in_transaction_session_timeout: 15000
        },
        pool: {
            max: 20,
            min: 0,
            idle: 10000,
            acquire: 30000,
            evict: 1000 // Bozuk bağlantıları her saniye kontrol et/temizle
        }
    }
);

// MODELLER

// 1. Kategoriler (Örn: İçecekler, Ana Yemekler)
const Category = sequelize.define('Category', {
    name: {
        type: DataTypes.STRING,
        allowNull: false
    },
    sortOrder: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    tone: {
        type: DataTypes.STRING,
        defaultValue: 'none',
        allowNull: false
    }
});

// 2. Ürünler (Örn: Çay, Pizza)
const Product = sequelize.define('Product', {
    name: {
        type: DataTypes.STRING,
        allowNull: false
    },
    barcode: {
        type: DataTypes.STRING,
        allowNull: true
        // NOT: unique index aşağıda initDB içinde manuel oluşturuluyor
        // SQLite ALTER TABLE ile UNIQUE kolon ekleyemiyor
    },
    sortOrder: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    price: {
        type: DataTypes.FLOAT,
        allowNull: false
    },
    description: {
        type: DataTypes.STRING
    },
    ingredientsText: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    stock: {
        type: DataTypes.INTEGER,
        defaultValue: 0,
        allowNull: false
    },
    costPrice: {
        type: DataTypes.FLOAT,
        defaultValue: 0,
        allowNull: false
    },
    unit: {
        type: DataTypes.STRING,
        defaultValue: 'piece' // 'piece', 'kg', 'g', 'l'
    },
    imageUrl: {
        type: DataTypes.TEXT,
        allowNull: true
    },
    isFeatured: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    featuredOrder: {
        type: DataTypes.BIGINT,
        defaultValue: 0
    }
});

// 3. Masalar (Örn: Masa 1, Teras 2)
const Table = sequelize.define('Table', {
    name: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true
    },
    status: {
        type: DataTypes.ENUM('empty', 'occupied'),
        defaultValue: 'empty'
    },
    reservationName: {
        type: DataTypes.STRING,
        allowNull: true
    },
    reservationTime: {
        type: DataTypes.STRING,
        allowNull: true
    },
    reservationPhone: {
        type: DataTypes.STRING,
        allowNull: true
    },
    reservationNote: {
        type: DataTypes.STRING,
        allowNull: true
    },
    zone: {
        type: DataTypes.STRING,
        defaultValue: 'Salon'
    }
});

// 4. Siparişler (Bir masa için açılan adisyon)
const Order = sequelize.define('Order', {
    status: {
        type: DataTypes.ENUM('pending', 'ready', 'served', 'completed', 'paid', 'cancelled', 'on_the_way', 'delivered'),
        defaultValue: 'pending'
    },
    totalAmount: {
        type: DataTypes.FLOAT,
        defaultValue: 0
    },
    discount: {
        type: DataTypes.FLOAT,
        defaultValue: 0
    },
    paymentMethod: {
        type: DataTypes.STRING, // ENUM yerine STRING yaparak esneklik sağlıyoruz (split, cash, credit...)
        defaultValue: 'cash'
    },
    payments: {
        type: DataTypes.JSONB, // JSON string to store split details: [{ method: 'cash', amount: 50 }, ...]
        allowNull: true
    },
    note: {
        type: DataTypes.STRING,
        defaultValue: ''
    },
    customerAddress: {
        type: DataTypes.STRING,
        allowNull: true
    },
    dailyOrderNumber: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    UserId: { // Siparişi açan/tahsil eden personel
        type: DataTypes.INTEGER,
        allowNull: true
    },
    cancellationReason: {
        type: DataTypes.STRING,
        allowNull: true
    },
    lastUpdatedBy: {
        type: DataTypes.STRING,
        allowNull: true
    },
    isSynced: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    isSeenByWaiter: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    isSeenByCashier: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    isSeenByKitchen: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    CourierId: {
        type: DataTypes.INTEGER,
        allowNull: true
    }
}, {
    indexes: [
        { fields: ['TableId', 'status'] },
        { fields: ['status', 'updatedAt'] },
        { fields: ['isSynced', 'updatedAt'] },
        { fields: ['CustomerId'] },
        { fields: ['CourierId', 'status', 'createdAt'] }
    ]
});

// 5. Sipariş Kalemleri (Hangi üründen kaç tane)
const OrderItem = sequelize.define('OrderItem', {
    quantity: {
        type: DataTypes.INTEGER,
        defaultValue: 1,
        allowNull: false
    },
    price: { // O anki fiyat (fiyat değişirse etkilenmemesi için)
        type: DataTypes.FLOAT,
        allowNull: false
    },
    isWaste: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    },
    preparedQuantity: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    },
    deliveredQuantity: {
        type: DataTypes.INTEGER,
        defaultValue: 0
    }
}, {
    indexes: [
        { fields: ['OrderId'] },
        { fields: ['ProductId'] }
    ]
});

// 6. Kullanıcılar (Admin, Kasiyer, Garson, Mutfak, Kurye)
const User = sequelize.define('User', {
    username: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true
    },
    password: {
        type: DataTypes.STRING,
        allowNull: false
    },
    role: {
        type: DataTypes.ENUM('admin', 'cashier', 'waiter', 'kitchen', 'courier'),
        allowNull: false
    },
    color: {
        type: DataTypes.STRING,
        defaultValue: '#38bdf8'
    },
    tokenVersion: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 1
    }
});

// İLİŞKİLER

// Kategori - Ürün (Bir kategorinin çok ürünü olur)
Category.hasMany(Product);
Product.belongsTo(Category);

// Masa - Sipariş (Bir masanın çok siparişi olabilir ama aktif tek siparişi olur - bu logic kodda yönetilecek)
Table.hasMany(Order);
Order.belongsTo(Table);

// Kullanıcı - Sipariş (Personel Performansı için)
User.hasMany(Order);
Order.belongsTo(User);

// Sipariş - Sipariş Kalemi
Order.hasMany(OrderItem);
OrderItem.belongsTo(Order);

// Kurye - Sipariş
User.hasMany(Order, { as: 'CourierOrders', foreignKey: 'CourierId' });
Order.belongsTo(User, { as: 'Courier', foreignKey: 'CourierId' });

// Ürün - Sipariş Kalemi
Product.hasMany(OrderItem);
OrderItem.belongsTo(Product);

// 7. Müşteriler (Veresiye için)
const Customer = sequelize.define('Customer', {
    name: {
        type: DataTypes.STRING,
        allowNull: false
    },
    phone: {
        type: DataTypes.STRING
    },
    note: {
        type: DataTypes.STRING
    },
    balance: {
        type: DataTypes.FLOAT,
        defaultValue: 0
    }
});

// 8. İşlem Hareketleri (Borç / Tahsilat)
const Transaction = sequelize.define('Transaction', {
    type: {
        type: DataTypes.ENUM('debt', 'payment'), // debt: Borç, payment: Tahsilat
        allowNull: false
    },
    amount: {
        type: DataTypes.FLOAT,
        allowNull: false
    },
    description: {
        type: DataTypes.STRING
    },
    paymentMethod: {
        type: DataTypes.STRING,
        allowNull: true
    },
    isSynced: {
        type: DataTypes.BOOLEAN,
        defaultValue: false
    }
}, {
    indexes: [
        { fields: ['CustomerId'] },
        { fields: ['type', 'createdAt'] }
    ]
});

// 8. Web Push abonelikleri (process yeniden başlasa da korunur)
const PushSubscription = sequelize.define('PushSubscription', {
    endpoint: {
        type: DataTypes.TEXT,
        allowNull: false,
        unique: true
    },
    subscription: {
        type: DataTypes.JSONB,
        allowNull: false
    },
    roles: {
        type: DataTypes.JSONB,
        allowNull: false,
        defaultValue: []
    }
});

// 10. Ayarlar (Logo, İşletme Adı vb.)
const SyncInbox = sequelize.define('SyncInbox', {
    branchId: {
        type: DataTypes.STRING,
        allowNull: false
    },
    entityType: {
        type: DataTypes.ENUM('order', 'transaction'),
        allowNull: false
    },
    remoteId: {
        type: DataTypes.STRING,
        allowNull: false
    },
    payload: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    status: {
        type: DataTypes.STRING,
        defaultValue: 'received'
    },
    receivedAt: {
        type: DataTypes.DATE,
        defaultValue: DataTypes.NOW
    }
});

const Setting = sequelize.define('Setting', {
    key: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true
    },
    value: {
        type: DataTypes.TEXT
    }
});

// Müşteri - İşlem İlişkisi
Customer.hasMany(Transaction);
Transaction.belongsTo(Customer);

// Müşteri - Sipariş İlişkisi (Hata Düzeltmesi: Rapor için gerekli)
Customer.hasMany(Order);
Order.belongsTo(Customer);

// 9. Giderler (Masraflar)
const Expense = sequelize.define('Expense', {
    description: {
        type: DataTypes.STRING,
        allowNull: false
    },
    amount: {
        type: DataTypes.FLOAT,
        allowNull: false
    },
    category: {
        type: DataTypes.STRING, // Örn: Kira, Malzeme, Fatura
        defaultValue: 'Genel'
    },
    date: {
        type: DataTypes.DATEONLY,
        defaultValue: DataTypes.NOW
    }
});

// Kurye Finans (Bozukluk ve Harcamalar)
const CourierTransaction = sequelize.define('CourierTransaction', {
    type: {
        type: DataTypes.ENUM('cash_in', 'expense'), // cash_in: Bozukluk, expense: Harcama
        allowNull: false
    },
    amount: {
        type: DataTypes.FLOAT,
        allowNull: false
    },
    description: {
        type: DataTypes.STRING
    }
}, {
    indexes: [
        { fields: ['UserId', 'createdAt'] }
    ]
});
User.hasMany(CourierTransaction);
CourierTransaction.belongsTo(User);

// 10. Hammaddeler (Stok Yönetimi için: Örn. Et, Un, Süt)
const Ingredient = sequelize.define('Ingredient', {
    name: {
        type: DataTypes.STRING,
        allowNull: false
    },
    stock: {
        type: DataTypes.FLOAT,
        defaultValue: 0,
        allowNull: false
    },
    unit: {
        type: DataTypes.STRING,
        defaultValue: 'kg' // 'kg', 'g', 'litre', 'ml', 'piece'
    },
    minStock: {
        type: DataTypes.FLOAT,
        defaultValue: 0
    },
    costPerUnit: {
        type: DataTypes.FLOAT,
        defaultValue: 0
    }
});

// 11. Ürün Reçeteleri (Ürün - Hammadde Bağlantısı)
const ProductIngredient = sequelize.define('ProductIngredient', {
    quantity: {
        type: DataTypes.FLOAT,
        allowNull: false,
        defaultValue: 0
    },
    unit: {
        type: DataTypes.STRING,
        defaultValue: 'g' // 'kg', 'g', 'litre', 'ml', 'piece'
    }
});

Product.hasMany(ProductIngredient, { as: 'recipe', foreignKey: 'ProductId', onDelete: 'CASCADE' });
ProductIngredient.belongsTo(Product, { foreignKey: 'ProductId' });
Ingredient.hasMany(ProductIngredient, { foreignKey: 'IngredientId', onDelete: 'CASCADE' });
ProductIngredient.belongsTo(Ingredient, { foreignKey: 'IngredientId' });

// 12. QR / Google Menü Ziyaret İstatistikleri
const MenuVisit = sequelize.define('MenuVisit', {
    source: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'google' // 'google' (/menu) | 'qr' (/menu/qr)
    },
    tableId: {
        type: DataTypes.INTEGER,
        allowNull: true
    },
    ipHash: {
        type: DataTypes.STRING(64),
        allowNull: false
    },
    deviceType: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'Bilinmiyor'
    },
    os: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'Bilinmiyor'
    },
    browser: {
        type: DataTypes.STRING(32),
        allowNull: false,
        defaultValue: 'Bilinmiyor'
    },
    country: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    city: {
        type: DataTypes.STRING(64),
        allowNull: true
    },
    referrer: {
        type: DataTypes.STRING(255),
        allowNull: true
    },
    userAgent: {
        type: DataTypes.STRING(512),
        allowNull: true
    }
});


// VERİTABANI BAŞLATMA VE SENKRONİZASYON
async function initDB() {
    try {
        await sequelize.authenticate();
        console.log('Veritabanı bağlantısı başarılı (PostgreSQL).');

        // Postgres JSONB ve ENUM migration (Mevcut veritabanlarında eksik kurye statü/rollerini güvenle ekle)
        try {
            await sequelize.query(
                `ALTER TABLE "Orders" ALTER COLUMN "payments" TYPE JSONB USING "payments"::jsonb;`
            );
        } catch(e) {}
        try {
            await sequelize.query(`ALTER TYPE "enum_Orders_status" ADD VALUE IF NOT EXISTS 'on_the_way';`);
            await sequelize.query(`ALTER TYPE "enum_Orders_status" ADD VALUE IF NOT EXISTS 'delivered';`);
            await sequelize.query(`ALTER TYPE "enum_Users_role" ADD VALUE IF NOT EXISTS 'courier';`);
        } catch(e) {}
        try {
            await sequelize.query(`ALTER TABLE "Transactions" ADD COLUMN IF NOT EXISTS "paymentMethod" VARCHAR(16);`);
        } catch(e) {}
        try {
            await sequelize.query(`ALTER TABLE "Users" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 1;`);
        } catch(e) {}

        // Production startup'ında otomatik ALTER pahalı ve risklidir.
        // Geliştirme ortamında açıkça DB_SYNC_ALTER=true verilirse çalışır;
        // production şema değişiklikleri migration ile uygulanmalıdır.
        const allowAlter = process.env.DB_SYNC_ALTER === 'true';
        console.log(`[DB] Sequelize schema alter: ${allowAlter ? 'enabled' : 'disabled'}`);
        await sequelize.sync({ alter: allowAlter });

        // PostgreSQL için Unique Index'leri manuel zorlama (IF NOT EXISTS hata vermez)
        try {
            await sequelize.query(
                `CREATE UNIQUE INDEX IF NOT EXISTS products_barcode_unique ON "Products" ("barcode") WHERE "barcode" IS NOT NULL;`
            );
            await sequelize.query(
                `CREATE UNIQUE INDEX IF NOT EXISTS sync_inbox_unique ON "SyncInboxes" ("branchId", "entityType", "remoteId");`
            );
            await sequelize.query(
                `CREATE UNIQUE INDEX IF NOT EXISTS order_items_order_product_unique ON "OrderItems" ("OrderId", "ProductId");`
            );
            await sequelize.query(
                `CREATE INDEX IF NOT EXISTS orders_courier_status_created_at ON "Orders" ("CourierId", "status", "createdAt");`
            );
            await sequelize.query(
                `CREATE INDEX IF NOT EXISTS courier_transactions_user_created_at ON "CourierTransactions" ("UserId", "createdAt");`
            );
            await sequelize.query(
                `CREATE INDEX IF NOT EXISTS menu_visits_created_at ON "MenuVisits" ("createdAt");`
            );
            await sequelize.query(
                `CREATE INDEX IF NOT EXISTS menu_visits_source_created_at ON "MenuVisits" ("source", "createdAt");`
            );

            // Mükerrer constraint ve fazla indeksleri otomatik temizle (PostgreSQL)
            await sequelize.query(`
                DO $$
                DECLARE
                    r RECORD;
                BEGIN
                    FOR r IN (
                        SELECT conrelid::regclass AS tbl, conname
                        FROM pg_constraint
                        WHERE connamespace = 'public'::regnamespace
                          AND conname ~ '_key[0-9]+$'
                    ) LOOP
                        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT IF EXISTS %I;', r.tbl, r.conname);
                    END LOOP;
                    DROP INDEX IF EXISTS push_subscriptions_endpoint;
                    DROP INDEX IF EXISTS order_items__order_id__product_id;
                    DROP INDEX IF EXISTS orders_is_synced;
                END $$;
            `);
        } catch(e) {}

        // Performans için kritik PostgreSQL indeksleri (her biri bağımsız try/catch ile güvenli)
        const criticalIndexes = [
            `CREATE INDEX IF NOT EXISTS idx_orders_courier_status_updated ON "Orders" ("CourierId", "status", "updatedAt")`,
            `CREATE INDEX IF NOT EXISTS idx_orders_active_table_status ON "Orders" ("TableId", "status") WHERE "status" NOT IN ('paid', 'cancelled')`,
            `CREATE INDEX IF NOT EXISTS idx_orders_kitchen_active ON "Orders" ("status", "createdAt") WHERE "status" IN ('pending', 'ready')`,
            `CREATE INDEX IF NOT EXISTS idx_orders_user_status ON "Orders" ("UserId", "status")`,
            `CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON "Orders" ("CustomerId", "createdAt")`,
            `CREATE INDEX IF NOT EXISTS idx_expenses_date ON "Expenses" ("date")`,
            `CREATE INDEX IF NOT EXISTS idx_product_ingredients_product ON "ProductIngredients" ("ProductId")`,
            `CREATE INDEX IF NOT EXISTS idx_products_category ON "Products" ("CategoryId")`,
            `CREATE INDEX IF NOT EXISTS idx_transactions_customer_created ON "Transactions" ("CustomerId", "createdAt")`
        ];
        for (const indexSql of criticalIndexes) {
            try {
                await sequelize.query(indexSql);
            } catch (e) {}
        }

        console.log('Veritabanı modelleri senkronize edildi.');

        // Varsayılan verileri ekle
        await seedDefaults();

    } catch (error) {
        console.error('Veritabanı başlatılamadı:', error);
        throw error;
    }
}

async function seedDefaults() {
    const ensureSetting = async (key, value) => {
        const existing = await Setting.findOne({ where: { key } });
        if (!existing) {
            await Setting.create({ key, value });
        }
    };

    const catCount = await Category.count();
    if (catCount === 0) {
        console.log('Varsayılan veriler ekleniyor...');
        const drinkCat = await Category.create({ name: 'İçecekler' });
        const foodCat = await Category.create({ name: 'Ana Yemekler' });

        await Product.create({ name: 'Çay', price: 15, CategoryId: drinkCat.id });
        await Product.create({ name: 'Kahve', price: 40, CategoryId: drinkCat.id });
        await Product.create({ name: 'Hamburger', price: 150, CategoryId: foodCat.id });

        // 5 Tane Masa Oluştur
        for (let i = 1; i <= 5; i++) {
            await Table.create({ name: `Masa ${i}` });
        }

        // Varsayılan Admin Kullanıcısı
        const hashedPassword = await bcrypt.hash('123', 10);
        await User.create({ username: 'admin', password: hashedPassword, role: 'admin' });
        console.log('Admin kullanıcısı oluşturuldu: admin / 123 (Hashed)');
    }

    // Başlangıç ayarlarını yap
    const shopName = await Setting.findOne({ where: { key: 'shopName' } });
    if (!shopName) {
        await Setting.create({ key: 'shopName', value: 'LOKANTA' });
        await Setting.create({ key: 'shopLogo', value: '/logo.png' });
        await Setting.create({ key: 'allowTakeaway', value: 'true' });
        await Setting.create({ key: 'allowGelAl', value: 'true' });
        await Setting.create({ key: 'receiptFooter', value: 'Afiyet Olsun!\nBizi tercih ettiğiniz için teşekkürler.' });
        await Setting.create({ key: 'roundingRule', value: 'none' });
        await Setting.create({ key: 'enableStockTracking', value: 'true' });
        await Setting.create({ key: 'splitButtonLabel', value: 'parcali' });
    }

    // Saatlik masa ücreti (yeni kurulan veya güncellenen sistemler için)
    const tableHourlyRate = await Setting.findOne({ where: { key: 'tableHourlyRate' } });
    if (!tableHourlyRate) {
        await Setting.create({ key: 'tableHourlyRate', value: '50' }); // Varsayılan 50 TL/saat
    }

    await ensureSetting('enableStockTracking', 'true');
    await ensureSetting('receiptPosition', 'left');
    await ensureSetting('enableCashierKitchenPanel', 'false');

    // POSTGRESQL SEQUENCE SYNC FIX
    try {
        await sequelize.query(`
            DO $$
            DECLARE
                seq RECORD;
                max_val BIGINT;
            BEGIN
                FOR seq IN (
                    SELECT s.relname AS seq_name, t.relname AS tbl_name, a.attname AS col_name
                    FROM pg_class s
                    JOIN pg_depend d ON d.objid = s.oid
                    JOIN pg_class t ON d.refobjid = t.oid
                    JOIN pg_attribute a ON (d.refobjid, d.refobjsubid) = (a.attrelid, a.attnum)
                    WHERE s.relkind = 'S'
                ) LOOP
                    EXECUTE format('SELECT COALESCE(MAX(%I), 0) FROM %I', seq.col_name, seq.tbl_name) INTO max_val;
                    IF max_val > 0 THEN
                        EXECUTE format('SELECT setval(%L, %s)', quote_ident(seq.seq_name), max_val);
                    END IF;
                END LOOP;
            END $$;
        `);
        console.log('[DB] PostgreSQL sequences synchronized successfully.');
    } catch (err) {
        console.error('[DB] Failed to synchronize sequences:', err.message);
    }
}

module.exports = {
    sequelize,
    Category,
    Product,
    Table,
    Order,
    OrderItem,
    User,
    Customer,
    Transaction,
    CourierTransaction,
    PushSubscription,
    SyncInbox,
    Expense,
    Setting,
    Ingredient,
    ProductIngredient,
    MenuVisit,
    initDB
};
