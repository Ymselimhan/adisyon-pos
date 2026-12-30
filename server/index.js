require('dotenv').config();
const express = require('express');
const AdmZip = require('adm-zip');
const cors = require('cors');
const http = require('http');
const fs = require('fs');
const readline = require('readline');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Server } = require("socket.io");
const webpush = require('web-push');
const { startLicenseCheckInterval, updateLicenseKey, getCihazID } = require('./licenseChecker');

// PostgreSQL araçlarının yolu (Docker/Linux'ta PATH'ten, Windows'ta PG_BIN_PATH'ten)
const isWindows = process.platform === 'win32';
const PG_BIN = process.env.PG_BIN_PATH || '';
const pgDumpExe    = isWindows ? path.join(PG_BIN, 'pg_dump.exe')    : 'pg_dump';
const pgRestoreExe = isWindows ? path.join(PG_BIN, 'pg_restore.exe') : 'pg_restore';
const psqlExe      = isWindows ? path.join(PG_BIN, 'psql.exe')       : 'psql';

// pg_dump / pg_restore / psql promise wrappers
const runPgDump = (args, env) => new Promise((resolve, reject) => {
    execFile(pgDumpExe, args, { env }, (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve(stdout);
    });
});

const runPsql = (args, env) => new Promise((resolve, reject) => {
    execFile(psqlExe, args, { env }, (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve(stdout);
    });
});

// SQL Dump dosyasını bellek dostu stream ile satır satır temizler ve hazırlar
const sanitizeAndPrepareSqlDump = async (sourcePath, targetPath, dbUser) => {
    const fileStream = fs.createReadStream(sourcePath, { encoding: 'utf8' });
    const rl = readline.createInterface({
        input: fileStream,
        crlfDelay: Infinity
    });

    const writeStream = fs.createWriteStream(targetPath, { encoding: 'utf8' });

    try {
        for await (let line of rl) {
            // Güvenlik: COPY ... PROGRAM komutunu engelle
            if (/\bCOPY\b[\s\S]*?\bPROGRAM\b/i.test(line)) {
                throw new Error('Güvenlik hatası: SQL yedek dosyasında izin verilmeyen sistem komutu tespit edildi.');
            }

            // Güvenlik: \. (COPY veri sonu) hariç tüm psql meta-komutlarını engelle/çıkar
            if (/^\s*\\/.test(line) && !/^\s*\\\.\s*$/.test(line)) {
                if (/^\s*\\connect\b/i.test(line) || /^\s*\\(?:un)?restrict\b/i.test(line)) {
                    continue;
                }
                throw new Error('Güvenlik hatası: SQL yedek dosyasında izin verilmeyen psql meta-komutu tespit edildi.');
            }

            // Atlanacak satırlar
            if (/^SET transaction_timeout = 0;/.test(line)) continue;

            // Değiştirilecek kalıplar
            line = line.replace(/OWNER TO \S+/g, `OWNER TO ${dbUser}`);
            line = line.replace(/\bRESTRICT\s*;/gi, ';');
            line = line.replace(/\s+RESTRICT$/gi, '');

            if (!writeStream.write(line + '\n')) {
                await new Promise(resolve => writeStream.once('drain', resolve));
            }
        }
    } finally {
        writeStream.end();
        await new Promise(resolve => writeStream.once('finish', resolve));
    }
};

const {
    initDB,
    sequelize,
    Order,
    OrderItem,
    Transaction,
    PushSubscription,
    Setting,
    Category,
    Product,
    Table,
    User,
    Customer,
    Expense,
    SyncInbox,
    Ingredient,
    ProductIngredient,
    CourierTransaction,
    MenuVisit
} = require('./database');
const { Op } = require('sequelize');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const axios = require('axios');
const {
    getSettingsMap: getCachedSettingsMap,
    invalidateSettingsCache,
    getSettingValue
} = require('./settingsCache');

/** CORS: virgülle ayrılmış origin listesi (boşsa tüm origin'lere izin) */
const corsOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean)
    : null;

// Hibrit Mimari İçin Senkronizasyon Servisi
const SyncService = require('./SyncService');
const syncService = new SyncService({
    sequelize,
    Order,
    OrderItem,
    Transaction,
    Setting,
    Category,
    Product,
    Table,
    User,
    Customer,
    SyncInbox
});

/** Senkron endpoint'leri için basit oran sınırı */
const syncApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Çok fazla senkron isteği, lütfen bekleyin.' }
});

/** S3: Login brute force koruması — 15 dakikada 10 deneme (başarılı girişler sayılmaz) */
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 dakika
    max: 10,
    skipSuccessfulRequests: true, // Başarılı girişler sayaca eklenmez
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Çok fazla başarısız giriş denemesi. 15 dakika sonra tekrar deneyin.' }
});

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Liste endpoint'lerinde büyük limit/OFFSET isteklerinin DB ve Node heap'i
// tüketmesini engelle. Yanıt sözleşmesini değiştirmeden ortak sınır uygula.
const parsePageParams = (query, defaultLimit = 50, maxLimit = 100) => {
    const parsedPage = Number.parseInt(query.page, 10);
    const parsedLimit = Number.parseInt(query.limit, 10);
    const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
    const requestedLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : defaultLimit;
    const limit = Math.min(requestedLimit, maxLimit);
    return { page, limit, offset: (page - 1) * limit };
};

const handleCorsOrigin = (origin, callback) => {
    // 1. origin yoksa (örn: mobil app, curl, server-to-server) izin ver
    if (!origin) return callback(null, true);

    // 2. Eğer .env içinde CORS_ORIGIN tanımlıysa sadece oraya zorla
    if (corsOrigins && corsOrigins.length) {
        if (corsOrigins.includes(origin)) return callback(null, true);
        return callback(new Error('CORS Policy: Bu origin izinsiz.'));
    }

    // 3. Özel bir ayar yoksa -> Localhost ve Local Network IP'lerine (LAN) izin ver
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2[0-9]|3[0-1])\.\d+\.\d+|.*\.trycloudflare\.com|(.*\.)?ymselimhan\.com(\.tr)?)(:\d+)?$/.test(origin);
    
    if (isLocal) return callback(null, true);

    return callback(new Error('CORS Policy: Harici kaynaktan gelen istek engellendi.'));
};

const io = new Server(server, {
    cors: {
        origin: handleCorsOrigin,
        methods: ['GET', 'POST']
    },
    pingInterval: 25000,
    pingTimeout: 60000
});

const ScaleService = require('./ScaleService');
const scaleService = new ScaleService(io);

app.use(cors({ origin: handleCorsOrigin }));

// ====================================================
// WEB PUSH (VAPID) KURULUMU
// ====================================================
if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(
        process.env.VAPID_MAILTO || 'mailto:destek@adisyon.app',
        process.env.VAPID_PUBLIC_KEY,
        process.env.VAPID_PRIVATE_KEY
    );
} else {
    console.warn('[Push] VAPID anahtarlari .env dosyasinda bulunamadi, Web Push devre disi.');
}

/** 
 * TableId string (örn: "masa1") veya integer olabilir. 
 * Integer ise PK olarak, değilse slug olarak doğrudan SQL ile arar (tüm tabloyu belleğe çekmez).
 */
const findTableByParam = async (param) => {
    if (!param) return null;
    const numericId = parseInt(param, 10);
    if (!isNaN(numericId) && String(numericId) === String(param)) {
        // Tam sayı ID geldi → PK ile ara
        return await Table.findByPk(numericId);
    }
    const slug = String(param).replace(/\s+/g, '').toLowerCase();
    return await Table.findOne({
        where: sequelize.where(
            sequelize.fn('LOWER', sequelize.fn('REPLACE', sequelize.col('name'), ' ', '')),
            slug
        )
    });
};

// Sipariş/Adisyon/Mutfak sorgularında ürünlerin devasa Base64 görsellerini (imageUrl)
// gereksiz yere taşımamak için hafifletilmiş Product include tanımları (Pi 5 & x86 RAM/Ağ optimizasyonu)
const productLiteInclude = { model: Product, attributes: { exclude: ['imageUrl'] } };
const productWithCategoryLiteInclude = { model: Product, attributes: { exclude: ['imageUrl'] }, include: [Category] };

/** Belirtilen rollere Web Push bildirimi gonder */
const sendPushToRoles = async (targetRoles, payload) => {
    if (!process.env.VAPID_PUBLIC_KEY) return;
    const payloadStr = JSON.stringify(payload);
    const promises = [];
    const subscriptions = await PushSubscription.findAll({ attributes: ['id', 'endpoint', 'subscription', 'roles'] });
    for (const { id, endpoint, subscription, roles = [] } of subscriptions) {
        if (roles.some(r => targetRoles.includes(r))) {
            promises.push(
                webpush.sendNotification(subscription, payloadStr)
                    .catch(err => {
                        if (err.statusCode === 410 || err.statusCode === 404) {
                            // Geçersiz/süresi dolmuş aboneliği kalıcı olarak temizle
                            console.log('[Push] Geçersiz abonelik silindi:', endpoint.slice(0, 50));
                            return PushSubscription.destroy({ where: { id } });
                        } else {
                            console.warn('[Push] Gonderim hatasi:', err.message);
                        }
                    })
            );
        }
    }
    await Promise.allSettled(promises);
};
// ====================================================

// API ve SPA rotaları no-cache; /assets/* gibi uzantılı dosyalar önbelleklenebilir
app.use((req, res, next) => {
    const ext = path.extname(req.path);
    if (req.path.startsWith('/api') || req.path === '/' || !ext) {
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
    }
    next();
});

app.use(express.json({ limit: '5mb' }));

const { toFiniteAmount, getCourierOrderCashPos } = require('./src/utils/finance');
const {
    validateTextFields,
    createTableQrToken: createTableQrTokenWithSecret,
    hasValidTableQrToken: hasValidTableQrTokenWithSecret,
} = require('./src/middleware/security');
const registerTableRoutes = require('./src/routes/tables');
const registerCustomerRoutes = require('./src/routes/customers');
const registerExpenseRoutes = require('./src/routes/expenses');
const registerOrderRoutes = require('./src/routes/orders');
const registerReportRoutes = require('./src/routes/reports');
const registerCourierRoutes = require('./src/routes/courier');

// ============================================
// LİSANS KİLİT MIDDLEWARE
// ============================================
app.use('/api', (req, res, next) => {
    const whitelist = ['/api/license/status', '/api/license/update', '/api/settings/activate-license'];
    if (whitelist.includes(req.originalUrl.split('?')[0])) return next();

    if (global.LISANS_DURUMU && global.LISANS_DURUMU !== 'GECERLI' && global.LISANS_DURUMU !== 'KONTROL_EDILIYOR') {
        return res.status(402).json({ 
            success: false, 
            error: 'LICENSE_REQUIRED', 
            message: global.LISANS_HATA || 'Lisans dogrulanamadi.' 
        });
    }
    next();
});

// Lisans API'leri
app.get('/api/license/status', async (req, res) => {
    const settingsMap = await getCachedSettingsMap().catch(() => ({}));
    const isValid = global.LISANS_DURUMU === 'GECERLI' || global.LISANS_DURUMU?.valid === true;
    res.json({
        status: global.LISANS_DURUMU,
        valid: isValid,
        message: global.LISANS_HATA,
        ...(isValid ? {} : { cihazID: getCihazID() }),
        licenseExpiry: settingsMap.licenseExpiry || ''
    });
});

app.post('/api/license/update', async (req, res) => {
    if (!(await requireAdminIfLicenseActive(req, res))) return;
    const { key } = req.body;
    if (!key) return res.status(400).json({ success: false, message: 'Lisans anahtari gerekli.' });
    
    const result = await updateLicenseKey(String(key).trim());
    const approved = result.status === 'GECERLI';
    await Setting.upsert({ key: 'lisansOnaylandi', value: approved ? 'true' : 'false' }).catch(() => {});
    invalidateSettingsCache();
    res.json({ success: approved, ...result });
});
// ============================================

/** UPLOADS DIZININI OLUSTUR (Eger yoksa) */
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir);
}
/** Sadece multipart dosya yükleyen rotalarda kullan; global kullanım JSON POST gövdelerini bozabiliyor */
const fileUpload = require('express-fileupload');

// JWT Authentication Setup
const jwt = require('jsonwebtoken');
const SECRET_KEY = process.env.SECRET_KEY;

if (!SECRET_KEY) {
    console.error('HATA: SECRET_KEY ortam değişkeni tanımlı değil! Güvenlik için uygulama başlatılamıyor.');
    process.exit(1);
}

const createTableQrToken = (tableId) => createTableQrTokenWithSecret(tableId, SECRET_KEY);
const hasValidTableQrToken = (tableId, token) => hasValidTableQrTokenWithSecret(tableId, token, SECRET_KEY);

const getTokenFromRequest = (req) => {
    const authHeader = req.headers['authorization'];
    if (authHeader) return authHeader.split(' ')[1];
    // Cookie fallback (PWA session persistence)
    if (req.headers.cookie) {
        const match = req.headers.cookie.match(/(?:^|;\s*)auth_token=([^;]*)/);
        if (match) return decodeURIComponent(match[1]);
    }
    return null;
};

const sanitizeUser = (user) => {
    const plainUser = typeof user?.get === 'function' ? user.get({ plain: true }) : user;
    if (!plainUser) return null;

    const { password, ...safeUser } = plainUser;
    return safeUser;
};

const whitelistedPaths = [
    '/api/auth/login',
    '/api/public/menu',
    '/api/public/menu-visit',
    '/api/public/order',
    '/api/public/waiter-call',
    '/api/push/vapid-key',   // public: tarayici bu key ile SW abone olur
    '/api/sync/receive',
    '/api/sync/pull',
    '/api/settings/activate-license'
];

// ====================================================
// AKTİF OTURUMLAR VE ZORLA ÇIKIŞ (IN-MEMORY)
// ====================================================
const activeSessions = new Map(); // sid -> { sid, userId, username, role, device, ip, loginAt, lastSeen, socketIds: Set }
const revokedSessions = new Set(); // Force-logout edilen sid'ler

const parseDeviceName = (ua = '') => {
    let os = 'Bilinmeyen Cihaz';
    if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone/i.test(ua)) os = 'iPhone';
    else if (/iPad/i.test(ua)) os = 'iPad';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Macintosh|Mac OS/i.test(ua)) os = 'Mac';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = '';
    if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/OPR\//i.test(ua)) browser = 'Opera';
    else if (/Chrome\//i.test(ua)) browser = 'Chrome';
    else if (/Firefox\//i.test(ua)) browser = 'Firefox';
    else if (/Safari\//i.test(ua)) browser = 'Safari';

    return browser ? `${os} • ${browser}` : os;
};

const getClientIp = (req) => {
    const fwd = req.headers['x-forwarded-for'];
    const raw = (typeof fwd === 'string' ? fwd.split(',')[0].trim() : '') || req.ip || req.socket?.remoteAddress || '';
    return raw.replace(/^::ffff:/, '');
};

const getSessionId = (user, token) => {
    if (user?.sid) return user.sid;
    if (token) return 'tok_' + crypto.createHash('sha256').update(token).digest('hex').slice(0, 16);
    return null;
};

const touchSession = (user, ua, ip, token) => {
    const sid = getSessionId(user, token);
    if (!sid || revokedSessions.has(sid)) return null;
    const now = new Date().toISOString();
    const existing = activeSessions.get(sid);
    if (existing) {
        existing.lastSeen = now;
        if (ua && existing.device === 'Bilinmeyen Cihaz') existing.device = parseDeviceName(ua);
        if (ip && !existing.ip) existing.ip = ip;
    } else {
        activeSessions.set(sid, {
            sid,
            userId: user.id,
            username: user.username,
            role: user.role,
            device: parseDeviceName(ua),
            ip: ip || '',
            loginAt: now,
            lastSeen: now,
            socketIds: new Set()
        });
    }
    return sid;
};

const userTokenVersionCache = new Map(); // userId -> number | null (silinmiş)

const isUserTokenValid = async (user) => {
    if (!user) return false;
    if (user.id === 0) return true;
    let currentTv = userTokenVersionCache.get(user.id);
    if (currentTv === undefined) {
        const dbUser = await User.findByPk(user.id, { attributes: ['id', 'tokenVersion'] });
        currentTv = dbUser ? (dbUser.tokenVersion || 1) : null;
        userTokenVersionCache.set(user.id, currentTv);
    }
    if (currentTv === null) return false;
    return (user.tv ?? 1) === currentTv;
};

const requireAdminIfLicenseActive = async (req, res) => {
    const settingsMap = await getCachedSettingsMap().catch(() => ({}));
    const licenseActive =
        global.LISANS_DURUMU === 'GECERLI' ||
        global.LISANS_DURUMU?.valid === true ||
        String(settingsMap.lisansOnaylandi || '').toLowerCase() === 'true';
    if (!licenseActive) return true;

    const token = getTokenFromRequest(req);
    if (!token) {
        res.status(403).json({ success: false, error: 'Aktif lisansı değiştirmek için yönetici girişi gereklidir.' });
        return false;
    }
    try {
        const user = jwt.verify(token, SECRET_KEY);
        const sid = getSessionId(user, token);
        if ((sid && revokedSessions.has(sid)) || !(await isUserTokenValid(user))) {
            res.status(403).json({ success: false, error: 'Geçersiz veya sonlandırılmış yönetici oturumu.' });
            return false;
        }
        if (user.role !== 'admin' && user.role !== 'root') {
            res.status(403).json({ success: false, error: 'Bu işlem için yönetici yetkisi gereklidir.' });
            return false;
        }
        req.user = user;
        return true;
    } catch {
        res.status(403).json({ success: false, error: 'Geçersiz yönetici oturumu.' });
        return false;
    }
};

const revokeUserSessions = (userId) => {
    const uid = Number(userId);
    for (const [sid, sess] of activeSessions.entries()) {
        if (sess.userId === uid) {
            revokedSessions.add(sid);
            activeSessions.delete(sid);
            io.to(`session:${sid}`).emit('forceLogout', { message: 'Hesap bilgileriniz güncellendi veya silindi. Lütfen tekrar giriş yapın.' });
        }
    }
};

const authenticateToken = (req, res, next) => {
    // Sadece /api ile başlayan rotalar korunmaya alınır
    if (!req.path.startsWith('/api')) {
        return next();
    }

    // Trailing slash (/) atlatmalarını (bypass) engellemek için path'i temizle
    const normalizedPath = req.path.endsWith('/') && req.path.length > 1 
        ? req.path.slice(0, -1) 
        : req.path;

    // Sabit Public Rotalar
    if (whitelistedPaths.includes(normalizedPath)) {
        return next();
    }

    // Dinamik Public Rotalar
    if (normalizedPath.startsWith('/api/public/bill/')) {
        return next();
    }

    // Dinamik veya koşullu Public Rotalar
    if (normalizedPath === '/api/settings/update' && req.body?.key === 'shopType') {
        return next();
    }

    const token = getTokenFromRequest(req);

    if (req.path === '/api/settings' && req.method === 'GET') {
        if (!token) return next();

        return jwt.verify(token, SECRET_KEY, async (err, user) => {
            if (!err && user) {
                const sid = getSessionId(user, token);
                const isRevoked = sid && revokedSessions.has(sid);
                let valid = false;
                if (!isRevoked) {
                    try { valid = await isUserTokenValid(user); } catch (_) { valid = false; }
                }
                if (valid) req.user = { ...user, sid };
            }
            next();
        });
    }

    if (token == null) return res.status(401).json({ error: 'Token yok, giriş yapmalısınız.' });

    jwt.verify(token, SECRET_KEY, async (err, user) => {
        if (err) return res.status(403).json({ error: 'Geçersiz veya süresi dolmuş Token.' });
        const sid = getSessionId(user, token);
        if (sid && revokedSessions.has(sid)) {
            return res.status(401).json({ error: 'Oturumunuz yönetici tarafından sonlandırıldı.' });
        }
        try {
            const valid = await isUserTokenValid(user);
            if (!valid) {
                return res.status(401).json({ error: 'Oturumunuz geçersiz veya şifreniz değiştirildi. Lütfen tekrar giriş yapın.' });
            }
        } catch (e) {
            return res.status(500).json({ error: 'Oturum doğrulanamadı.' });
        }
        touchSession(user, req.headers['user-agent'], getClientIp(req), token);
        req.user = { ...user, sid };
        next();
    });
};

// YUVARLAMA YARDIMCISI
const applyRounding = (amount, rule = 'none') => {
    let rounded = parseFloat(amount);
    if (isNaN(rounded)) return 0;

    switch (rule) {
        case '0.50':
            // 0.50 Kuruşa yuvarla (Örn: 107.20 -> 107.50, 107.70 -> 108.00)
            rounded = Math.ceil(rounded * 2) / 2;
            break;
        case '1.00':
            // 1 TL'ye yuvarla (Örn: 107.20 -> 108.00)
            rounded = Math.ceil(rounded);
            break;
        case '5.00':
            // 5 TL'ye yuvarla (Örn: 107.20 -> 110.00)
            rounded = Math.ceil(rounded / 5) * 5;
            break;
        case 'none':
        default:
            // Yuvarlama yok ama float hatasını temizle (107.80000001 -> 107.80)
            rounded = Math.round(rounded * 100) / 100;
            break;
    }
    return parseFloat(rounded.toFixed(2));
};

// Aynı sipariş için çift tıklama/tekrar deneme kaynaklı eşzamanlı tahsilatı
// tek sunucu süreci içinde engeller. Kilit, isteğin her çıkış yolunda bırakılır.
const paymentLocks = new Set();
const courierResetLocks = new Set();

// Rol Tabanlı Yetkilendirme Middleware'i (S5: harf duyarsız hale getirildi)
const authorizeRoles = (...allowedRoles) => {
    const allowed = allowedRoles.map(r => String(r).toLowerCase());
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Kimlik doğrulama gerekli.' });
        }
        const userRole = String(req.user.role || '').toLowerCase();
        // root her zaman yetkili (superuser)
        if (userRole === 'root') return next();
        if (!allowed.includes(userRole)) {
            console.warn(`[Auth] Erişim Reddedildi: Rol "${req.user.role}" bu işlem için yetkili değil. Yol: ${req.path}`);
            return res.status(403).json({ error: 'Bu işlem için yetkiniz yok.' });
        }
        next();
    };
};

// Yardimci: sanal masaysa sil, degilse masayi bosa cikar
const emptyOrDestroyTable = async (tableId, transaction) => {
    const table = await Table.findByPk(tableId, transaction ? { transaction } : undefined);
    if (!table) return;

    // Boş siparişleri temizle (0 TL, item'sız pending siparişler)
    const emptyOrders = await Order.findAll({
        where: { TableId: tableId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
        include: [{ model: OrderItem, attributes: ['id'] }],
        ...(transaction ? { transaction } : {})
    });
    for (const ord of emptyOrders) {
        if ((!ord.OrderItems || ord.OrderItems.length === 0) && (parseFloat(ord.totalAmount) || 0) === 0) {
            await ord.destroy(transaction ? { transaction } : undefined);
        }
    }

    const remainingOrders = await Order.count({
        where: { TableId: tableId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
        ...(transaction ? { transaction } : {})
    });

    if (remainingOrders === 0) {
        await table.update({ status: 'empty' }, transaction ? { transaction } : undefined);
    }
};

// Birim Dönüştürücü (Reçetedeki gram/ml ile Stoktaki kg/litre uyuşması için)
const convertUnitQuantity = (recipeQty, recipeUnit, ingredientUnit) => {
    const rUnit = (recipeUnit || '').toLowerCase();
    const iUnit = (ingredientUnit || '').toLowerCase();
    if (rUnit === iUnit) return recipeQty;
    if ((rUnit === 'g' || rUnit === 'gram') && (iUnit === 'kg')) return recipeQty / 1000;
    if ((rUnit === 'kg') && (iUnit === 'g' || iUnit === 'gram')) return recipeQty * 1000;
    if ((rUnit === 'ml') && (iUnit === 'litre' || iUnit === 'l')) return recipeQty / 1000;
    if ((rUnit === 'litre' || rUnit === 'l') && (iUnit === 'ml')) return recipeQty * 1000;
    return recipeQty;
};

// Reçeteye Bağlı Hammadde Stok Güncellemesi
const updateRecipeStockForProduct = async (productId, productQty, isDeduct = true, transaction = null) => {
    try {
        const recipes = await ProductIngredient.findAll({
            where: { ProductId: productId },
            include: [Ingredient],
            ...(transaction ? { transaction } : {})
        });

        if (recipes && recipes.length > 0) {
            for (const item of recipes) {
                if (item.Ingredient) {
                    const converted = convertUnitQuantity(item.quantity, item.unit, item.Ingredient.unit) * productQty;
                    if (isDeduct) {
                        await item.Ingredient.decrement('stock', { by: converted, ...(transaction ? { transaction } : {}) });
                    } else {
                        await item.Ingredient.increment('stock', { by: converted, ...(transaction ? { transaction } : {}) });
                    }
                }
            }
        }
    } catch (err) {
        console.error('[StockUpdate] Reçete stok güncelleme hatası:', err);
    }
};


/** Dolu görünüp açık siparişi olmayan masalar (GET içinde değil; zamanlayıcı ile) */
const cleanupStaleOccupiedTables = async () => {
    try {
        const tables = await Table.findAll({ 
            where: { status: 'occupied' }, 
            include: [{
                model: Order,
                where: { status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                required: false,
                attributes: ['id'] 
            }] 
        });
        
        const tablesToEmpty = [];
        for (const table of tables) {
            if (!table.Orders || table.Orders.length === 0) tablesToEmpty.push(table.id);
        }

        const emptyTablesWithOrders = await Table.findAll({
            where: { status: 'empty' },
            include: [{
                model: Order,
                where: { status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                required: true,
                attributes: ['id']
            }]
        });
        
        const tablesToOccupy = emptyTablesWithOrders.map(t => t.id);

        let didUpdate = false;

        if (tablesToEmpty.length > 0) {
            await Table.update(
                { status: 'empty' }, 
                { where: { id: tablesToEmpty } }
            );
            didUpdate = true;
        }

        if (tablesToOccupy.length > 0) {
            await Table.update(
                { status: 'occupied' },
                { where: { id: tablesToOccupy } }
            );
            didUpdate = true;
        }

        if (didUpdate && typeof emitUpdate === 'function') {
            // Sadece değişiklik olduğunda güncelleme gönder.
            // (Aksi takdirde sunucu her dakika socket atar, gereksiz yük olur)
            emitUpdate();
        }
    } catch (e) {
        if (e.name === 'SequelizeConnectionRefusedError' || e.message.includes('ECONNREFUSED')) {
            console.warn('[cleanupStaleOccupiedTables] Veritabanı ulaşılamaz durumda, bir sonraki denemede tekrar denenecek.');
        } else {
            console.error('[cleanupStaleOccupiedTables] Beklenmedik hata:', e.message);
        }
    }
};

const emitUpdate = () => io.emit('tablesUpdate');

io.on('connection', (socket) => {
    socket.on('registerSession', ({ token } = {}) => {
        if (!token) return;
        jwt.verify(token, SECRET_KEY, async (err, user) => {
            if (err || !user) return;
            const sid = getSessionId(user, token);
            if (!sid) return;
            if (revokedSessions.has(sid)) {
                socket.emit('forceLogout', { message: 'Oturumunuz yönetici tarafından sonlandırıldı.' });
                return;
            }
            try {
                const valid = await isUserTokenValid(user);
                if (!valid) {
                    socket.emit('forceLogout', { message: 'Hesap bilgileriniz güncellendi veya silindi. Lütfen tekrar giriş yapın.' });
                    return;
                }
            } catch (e) { return; }
            const ua = socket.handshake?.headers?.['user-agent'] || '';
            const rawIp = (socket.handshake?.headers?.['x-forwarded-for']?.split(',')[0]?.trim()) || socket.handshake?.address || '';
            const ip = rawIp.replace(/^::ffff:/, '');
            touchSession(user, ua, ip, token);
            const sess = activeSessions.get(sid);
            if (sess) sess.socketIds.add(socket.id);
            socket.data.sid = sid;
            socket.join(`session:${sid}`);
        });
    });

    socket.on('disconnect', () => {
        const sid = socket.data?.sid;
        if (sid && activeSessions.has(sid)) {
            activeSessions.get(sid).socketIds.delete(socket.id);
        }
    });
});

// ====================================================
// WEB PUSH API ENDPOINT'LERİ
// ====================================================

/** GET /api/push/vapid-key — Tarayıcının abone olması için public VAPID key */
app.get('/api/push/vapid-key', (req, res) => {
    res.json({ publicKey: process.env.VAPID_PUBLIC_KEY || null });
});

/** POST /api/push/subscribe — Garson/Kasiyer rolündeki kullanıcılar subscription gönderir */
app.post('/api/push/subscribe', authenticateToken, async (req, res) => {
    try {
        const { subscription } = req.body;
        if (!subscription || !subscription.endpoint) {
            return res.status(400).json({ error: 'Gecersiz subscription.' });
        }

        const userRole = req.user?.role || 'waiter';
        await PushSubscription.upsert({
            endpoint: subscription.endpoint,
            subscription,
            roles: [userRole]
        });

        console.log(`[Push] Yeni abonelik: ${userRole} — ${subscription.endpoint.slice(0, 50)}...`);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

/** DELETE /api/push/unsubscribe — Kullanıcı bildirimleri devre dışı bırakmak istediğinde */
app.delete('/api/push/unsubscribe', authenticateToken, async (req, res) => {
    try {
        const { endpoint } = req.body;
        if (endpoint) await PushSubscription.destroy({ where: { endpoint } });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ====================================================

app.use(authenticateToken);


const getPublicSettings = (settingsMap) => {
    const isTrue = (val) => val === 'true' || val === true;
    return {
        shopName: settingsMap.shopName,
        shopLogo: settingsMap.shopLogo,
        shopType: settingsMap.shopType,
        allowTakeaway: isTrue(settingsMap.allowTakeaway),
        allowGelAl: isTrue(settingsMap.allowGelAl),
        receiptFooter: settingsMap.receiptFooter,
        roundingRule: settingsMap.roundingRule,
        tableHourlyRate: settingsMap.tableHourlyRate,
        enableTableFee: isTrue(settingsMap.enableTableFee),
        enableStockTracking: isTrue(settingsMap.enableStockTracking),
        lisansOnaylandi: isTrue(settingsMap.lisansOnaylandi),
        showLoginQR: settingsMap.showLoginQR === undefined ? true : isTrue(settingsMap.showLoginQR),
        showSaveButton: isTrue(settingsMap.showSaveButton),
        mergePaymentButtons: isTrue(settingsMap.mergePaymentButtons),
        splitButtonLabel: settingsMap.splitButtonLabel || 'parcali',
        receiptPosition: settingsMap.receiptPosition || 'left',
        enableCashierKitchenPanel: isTrue(settingsMap.enableCashierKitchenPanel),
        showStatusButtons: settingsMap.showStatusButtons === undefined ? true : isTrue(settingsMap.showStatusButtons),
        allowQrOrdering: settingsMap.allowQrOrdering === undefined ? true : isTrue(settingsMap.allowQrOrdering),
        kitchenSoundEnabled: settingsMap.kitchenSoundEnabled === undefined ? true : isTrue(settingsMap.kitchenSoundEnabled),
        kitchenUrgentMinutes: Number(settingsMap.kitchenUrgentMinutes) > 0 ? Number(settingsMap.kitchenUrgentMinutes) : 15,
        allowExtraItem: settingsMap.allowExtraItem === undefined ? true : isTrue(settingsMap.allowExtraItem),
        autoGreenPackageOnServed: settingsMap.autoGreenPackageOnServed === undefined ? true : isTrue(settingsMap.autoGreenPackageOnServed),
        offlineLicenseWarning: isTrue(settingsMap.offlineLicenseWarning),
        tableZones: settingsMap.tableZones,
        phoneLandline: settingsMap.phoneLandline || '',
        phoneMobile: settingsMap.phoneMobile || '',
        googleMapsUrl: settingsMap.googleMapsUrl || '',
        googleMenuPairings: settingsMap.googleMenuPairings || ''
    };
};

app.post('/api/sync/receive', syncApiLimiter, async (req, res) => {
    try {
        const { secret, branchId, orders = [], transactions = [] } = req.body || {};

        if (!(await syncService.validateIncomingSecret(secret))) {
            return res.status(403).json({ success: false, error: 'Geçersiz sync secret.' });
        }

        if (!branchId) {
            return res.status(400).json({ success: false, error: 'branchId zorunludur.' });
        }

        const result = await syncService.storeInboundBatch({
            branchId,
            orders: Array.isArray(orders) ? orders : [],
            transactions: Array.isArray(transactions) ? transactions : []
        });

        res.json({
            success: true,
            syncedOrderIds: result.syncedOrderIds,
            syncedTransactionIds: result.syncedTransactionIds
        });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/sync/pull', syncApiLimiter, async (req, res) => {
    try {
        const { secret, sinceVersion } = req.body || {};

        if (!(await syncService.validateIncomingSecret(secret))) {
            return res.status(403).json({ success: false, error: 'Geçersiz sync secret.' });
        }

        const snapshot = await syncService.buildPullSnapshot({ sinceVersion });
        res.json({ success: true, snapshot });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.get('/api/admin/sync/status', authorizeRoles('admin'), async (req, res) => {
    try {
        const status = await syncService.getStatus();
        res.json({ success: true, ...status });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/admin/sync/now', authorizeRoles('admin'), async (req, res) => {
    try {
        const result = await syncService.syncNow({ manual: true });
        res.status(result.success || result.skipped ? 200 : 400).json(result);
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

app.post('/api/admin/sync/pull-now', authorizeRoles('admin'), async (req, res) => {
    try {
        const result = await syncService.pullNow();
        res.status(result.success || result.skipped ? 200 : 400).json(result);
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

// Modüler Route Kayıtları (Masalar, Müşteriler/Veresiye, Giderler)
registerTableRoutes(app, {
    Table, Order, OrderItem, User,
    authorizeRoles, createTableQrToken, emptyOrDestroyTable, emitUpdate,
});
registerCustomerRoutes(app, {
    sequelize, Op, Customer, Transaction, Order, OrderItem,
    productLiteInclude, parsePageParams, authorizeRoles, validateTextFields,
});
registerExpenseRoutes(app, {
    Op, Expense, parsePageParams, authorizeRoles, validateTextFields,
});

// Giriş Yapma (S3: loginLimiter ile brute force koruması)
app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const { username, password } = req.body;
    try {
        // ── ROOT HESABI: Veritabanına gitmeden .env şifresiyle doğrula ──────────
        if (username === 'root') {
            const rootPassword = process.env.ROOT_PASSWORD;
            if (!rootPassword) {
                return res.status(401).json({ success: false, message: 'Root hesabı yapılandırılmamış.' });
            }
            if (password !== rootPassword) {
                return res.status(401).json({ success: false, message: 'Hatalı kullanıcı adı veya şifre' });
            }
            // Root için özel token: role='root' (admin yetkilerini içerir)
            const sid = crypto.randomUUID();
            const token = jwt.sign({ id: 0, username: 'root', role: 'root', sid }, SECRET_KEY, { expiresIn: '8h' });
            touchSession({ id: 0, username: 'root', role: 'root', sid }, req.headers['user-agent'], getClientIp(req));
            return res.json({ success: true, token, user: { id: 0, username: 'root', role: 'root' } });
        }
        // ─────────────────────────────────────────────────────────────────────────

        const user = await User.findOne({ where: { username } });

        if (user) {
            // Şifre kontrolü (Hash veya düz metin - geçiş süreci için)
            const match = await bcrypt.compare(password, user.password);
            // Geriye dönük uyumluluk: Eğer hash değilse ve düz metin ile eşleşiyorsa (eski şifreler için)
            // Ancak güvenlik için sadece hash kontrolü önerilir. Biz burada hash başarısızsa düz metin kontrolü yapmayacağız.
            // Sadece hash kontrolü.

            if (match) {
                const sid = crypto.randomUUID();
                const tv = user.tokenVersion || 1;
                userTokenVersionCache.set(user.id, tv);
                const token = jwt.sign({ id: user.id, username: user.username, role: user.role, sid, tv }, SECRET_KEY, { expiresIn: '365d' });
                touchSession({ id: user.id, username: user.username, role: user.role, sid }, req.headers['user-agent'], getClientIp(req));
                res.json({ success: true, token, user: { id: user.id, username: user.username, role: user.role } });
            } else {
                res.status(401).json({ success: false, message: 'Hatalı kullanıcı adı veya şifre' });
            }
        } else {
            res.status(401).json({ success: false, message: 'Hatalı kullanıcı adı veya şifre' });
        }
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Aktif Oturumları Listele (Admin)
app.get('/api/admin/sessions', authorizeRoles('admin', 'root'), (req, res) => {
    const list = Array.from(activeSessions.values()).map(s => ({
        sid: s.sid,
        userId: s.userId,
        username: s.username,
        role: s.role,
        device: s.device,
        ip: s.ip,
        loginAt: s.loginAt,
        lastSeen: s.lastSeen,
        online: s.socketIds.size > 0,
        isCurrent: req.user?.sid === s.sid
    }));
    res.json(list);
});

// Zorla Çıkış Yaptır (Admin)
app.post('/api/admin/sessions/:sid/force-logout', authorizeRoles('admin', 'root'), async (req, res) => {
    const { sid } = req.params;
    if (!sid) return res.status(400).json({ error: 'Oturum kimliği eksik' });
    const sess = activeSessions.get(sid);
    if (sess && String(sess.role || '').toLowerCase() === 'root' && String(req.user?.role || '').toLowerCase() !== 'root') {
        return res.status(403).json({ error: 'Root oturumunu sonlandırma yetkiniz yok.' });
    }
    revokedSessions.add(sid);
    activeSessions.delete(sid);
    io.to(`session:${sid}`).emit('forceLogout', { message: 'Oturumunuz yönetici tarafından sonlandırıldı.' });
    if (sess && sess.userId && Number(sess.userId) > 0) {
        try {
            const dbUser = await User.findByPk(sess.userId);
            if (dbUser) {
                dbUser.tokenVersion = (dbUser.tokenVersion || 1) + 1;
                await dbUser.save();
                userTokenVersionCache.set(dbUser.id, dbUser.tokenVersion);
            }
            revokeUserSessions(sess.userId);
        } catch (err) {
            console.error('Force logout tokenVersion update error:', err.message);
        }
    }
    res.json({ success: true });
});

// Tüm Bağlı Cihazlara F5 (Yenile) Gönder (Admin)
app.post('/api/admin/sessions/reload-all', authorizeRoles('admin', 'root'), (req, res) => {
    io.emit('forceReload', { triggeredBy: req.user?.username || 'admin', at: Date.now() });
    res.json({ success: true, count: io.engine.clientsCount });
});

const ALLOWED_USER_ROLES = ['admin', 'cashier', 'waiter', 'kitchen', 'courier'];

// Kullanıcı Ekleme
app.post('/api/users', authorizeRoles('admin'), validateTextFields(['username']), async (req, res) => {
    const { username, password, role } = req.body;
    if (role === 'root') {
        if (req.user?.role !== 'root') {
            return res.status(403).json({ error: 'Root rolü yalnızca root kullanıcı tarafından atanabilir.' });
        }
    } else if (!ALLOWED_USER_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Geçersiz kullanıcı rolü.' });
    }
    if (typeof password !== 'string' || password.length < 4) {
        return res.status(400).json({ error: 'Şifre en az 4 karakter olmalıdır.' });
    }
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        const newUser = await User.create({ username, password: hashedPassword, role });
        res.json(sanitizeUser(newUser));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kullanıcıları Listeleme
app.get('/api/users', authorizeRoles('admin'), async (req, res) => {
    try {
        const users = await User.findAll();
        res.json(users.map(sanitizeUser));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kullanıcı Silme
app.delete('/api/users/:id', authorizeRoles('admin'), async (req, res) => {
    const { id } = req.params;
    try {
        await User.destroy({ where: { id } });
        userTokenVersionCache.set(Number(id), null);
        revokeUserSessions(id);
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kullanıcı Güncelleme (Şifre/Rol)
app.put('/api/users/:id', authorizeRoles('admin'), validateTextFields(['username']), async (req, res) => {
    const { id } = req.params;
    const { username, password, role } = req.body;
    if (role !== undefined && role !== '') {
        if (role === 'root') {
            if (req.user?.role !== 'root') {
                return res.status(403).json({ error: 'Root rolü yalnızca root kullanıcı tarafından atanabilir.' });
            }
        } else if (!ALLOWED_USER_ROLES.includes(role)) {
            return res.status(400).json({ error: 'Geçersiz kullanıcı rolü.' });
        }
    }
    if (password && (typeof password !== 'string' || password.length < 4)) {
        return res.status(400).json({ error: 'Şifre en az 4 karakter olmalıdır.' });
    }
    try {
        const user = await User.findByPk(id);
        if (!user) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
        if (user.role === 'root' && req.user?.role !== 'root') {
            return res.status(403).json({ error: 'Root kullanıcı yalnızca root tarafından düzenlenebilir.' });
        }

        let shouldRevoke = false;
        if (username && username !== user.username) {
            user.username = username;
            shouldRevoke = true;
        }
        if (password) {
            const hashedPassword = await bcrypt.hash(password, 10);
            user.password = hashedPassword;
            shouldRevoke = true;
        }
        if (role && role !== user.role) {
            user.role = role;
            shouldRevoke = true;
        }
        if (shouldRevoke) {
            user.tokenVersion = (user.tokenVersion || 1) + 1;
        }

        await user.save();
        if (shouldRevoke) {
            userTokenVersionCache.set(user.id, user.tokenVersion);
            revokeUserSessions(user.id);
        }
        res.json(sanitizeUser(user));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// MENÜ API'leri (Kategoriler)

// Kategorileri Listele
app.get('/api/categories', async (req, res) => {
    try {
        const categories = await Category.findAll({ order: [['sortOrder', 'ASC'], ['id', 'ASC']] });
        res.json(categories);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kategori Ekle
app.post('/api/categories', authorizeRoles('admin'), validateTextFields(['name']), async (req, res) => {
    const { name } = req.body;
    try {
        const maxSort = await Category.max('sortOrder');
        const newCategory = await Category.create({ name, sortOrder: (maxSort || 0) + 1 });
        res.json(newCategory);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kategorileri Yeniden Sırala
app.post('/api/categories/reorder', authorizeRoles('admin'), async (req, res) => {
    const { orderedIds } = req.body; // e.g. [3, 1, 5, 2]
    if (!Array.isArray(orderedIds)) return res.status(400).json({ error: 'orderedIds dizi olmalıdır.' });
    try {
        await sequelize.transaction(async (transaction) => {
            await Promise.all(
                orderedIds.map((id, i) => Category.update({ sortOrder: i }, { where: { id }, transaction }))
            );
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kategori Sil
app.delete('/api/categories/:id', authorizeRoles('admin'), async (req, res) => {
    const { id } = req.params;
    try {

        // Bu kategorideki ürünleri bul
        const products = await Product.findAll({ where: { CategoryId: id } });
        const productIds = products.map(p => p.id);

        if (productIds.length > 0) {
            // Zorlu Silme: Ürünlere ait sipariş geçmişini temizle (SQLite sınırını aşmamak için 100'lük chunklara bölündü)
            const chunkSize = 100;
            for (let i = 0; i < productIds.length; i += chunkSize) {
                const chunk = productIds.slice(i, i + chunkSize);
                await OrderItem.destroy({ where: { ProductId: chunk } });
            }

            // Ürünleri sil
            await Product.destroy({ where: { CategoryId: id } });
        }

        // Kategoriyi sil
        await Category.destroy({ where: { id } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Kategori Tonu Güncelle
app.patch('/api/categories/:id/tone', authorizeRoles('admin'), async (req, res) => {
    const { id } = req.params;
    const { tone } = req.body;
    if (!['none', 'cold', 'warm'].includes(tone)) {
        return res.status(400).json({ error: 'Geçersiz ton değeri. none | cold | warm olmalı.' });
    }
    try {
        await Category.update({ tone }, { where: { id } });
        res.json({ success: true, tone });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// MENÜ API'leri (Ürünler)

// Popüler Ürünler — Son 30 günün satışlarına göre ürün ID sıralama listesi
app.get('/api/products/popular', async (req, res) => {
    try {
        const since = new Date();
        since.setDate(since.getDate() - 30);

        const rows = await OrderItem.findAll({
            attributes: [
                'ProductId',
                [sequelize.fn('SUM', sequelize.col('quantity')), 'totalSold']
            ],
            include: [{
                model: Order,
                attributes: [],
                where: {
                    status: ['paid', 'completed'],
                    updatedAt: { [Op.gte]: since }
                },
                required: true
            }],
            group: ['ProductId'],
            order: [[sequelize.fn('SUM', sequelize.col('quantity')), 'DESC']],
            raw: true
        });

        // [ { ProductId: 5, totalSold: '42' }, ... ] şeklinde döndür
        res.json(rows.map(r => ({ productId: r.ProductId, totalSold: parseInt(r.totalSold) || 0 })));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ürünleri Listele
app.get('/api/products', async (req, res) => {
    try {
        const hasPage = req.query.page !== undefined;
        const { page, limit, offset } = parsePageParams(req.query);
        const search = req.query.search || '';
        const categoryId = req.query.categoryId;

        let whereClause = {
            [Op.or]: [{ unit: null }, { unit: { [Op.ne]: 'ekstra' } }]
        };
        if (search) whereClause.name = { [Op.like]: `%${search}%` };
        if (categoryId) whereClause.CategoryId = categoryId;

        const productOrder = [
            [{ model: Category }, 'sortOrder', 'ASC NULLS LAST'],
            [{ model: Category }, 'id', 'ASC NULLS LAST'],
            ['sortOrder', 'ASC'],
            ['id', 'ASC']
        ];
        const canViewCost = req.user?.role === 'admin' || req.user?.role === 'root';
        const productAttributes = canViewCost ? undefined : { exclude: ['costPrice'] };

        if (hasPage) {
            const { count, rows } = await Product.findAndCountAll({
                where: whereClause,
                attributes: productAttributes,
                include: Category,
                order: productOrder,
                limit,
                offset
            });
            return res.json({
                products: rows,
                totalItems: count,
                totalPages: Math.ceil(count / limit),
                currentPage: page
            });
        }

        // Sayfa parametresi yokken limit uygulanmaz — tüm ürünler döner
        const products = await Product.findAll({ 
            where: whereClause, 
            attributes: productAttributes,
            include: Category, 
            order: productOrder
        });
        res.json(products);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ürün Ekle
app.post('/api/products', authorizeRoles('admin'), validateTextFields(['name', 'description', 'unit', 'barcode', 'ingredientsText']), async (req, res) => {
    const { name, price, description, ingredientsText, CategoryId, stock, costPrice, unit, barcode, imageUrl } = req.body;
    try {
        const maxSort = await Product.max('sortOrder', { where: { CategoryId } });
        const product = await Product.create({ 
            name, price, description, ingredientsText, CategoryId, stock, costPrice, unit, barcode, imageUrl, sortOrder: (maxSort || 0) + 1
        });
        res.json(product);
    } catch (error) {
        if (error.name === 'SequelizeUniqueConstraintError') {
            return res.status(400).json({ error: 'Bu barkod numarası başka bir üründe kullanılıyor.' });
        }
        res.status(500).json({ error: error.message });
    }
});

// Ürünleri Yeniden Sırala
app.post('/api/products/reorder', authorizeRoles('admin'), async (req, res) => {
    const { orderedIds } = req.body;
    if (!Array.isArray(orderedIds)) return res.status(400).json({ error: 'orderedIds dizi olmalıdır.' });
    try {
        await sequelize.transaction(async (transaction) => {
            await Promise.all(
                orderedIds.map((id, i) => Product.update({ sortOrder: i }, { where: { id }, transaction }))
            );
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ürün Sil
app.delete('/api/products/:id', authorizeRoles('admin'), async (req, res) => {
    const { id } = req.params;
    try {

        // ZORLU SİLME: Sipariş detaylarını temizle
        await OrderItem.destroy({ where: { ProductId: id } });

        await Product.destroy({ where: { id } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ürün Güncelleme (Stok vs)
app.put('/api/products/:id', authorizeRoles('admin'), validateTextFields(['name', 'description', 'unit', 'barcode', 'ingredientsText']), async (req, res) => {
    const { id } = req.params;
    const { name, price, description, ingredientsText, CategoryId, stock, costPrice, unit, barcode, imageUrl } = req.body;
    try {
        const product = await Product.findByPk(id);
        if (!product) return res.status(404).json({ error: 'Ürün bulunamadı' });

        if (name) product.name = name;
        if (price) product.price = price;
        if (description !== undefined) product.description = description;
        if (ingredientsText !== undefined) product.ingredientsText = ingredientsText;
        if (CategoryId) product.CategoryId = CategoryId;
        if (stock !== undefined) product.stock = stock;
        if (costPrice !== undefined) product.costPrice = costPrice;
        if (unit) product.unit = unit;
        if (barcode !== undefined) product.barcode = barcode;
        if (imageUrl !== undefined) product.imageUrl = imageUrl;
        if (req.body.isFeatured !== undefined) product.isFeatured = req.body.isFeatured;
        if (req.body.featuredOrder !== undefined) product.featuredOrder = req.body.featuredOrder;

        await product.save();
        res.json(product);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ürün Resmi Yükle
app.post('/api/products/upload-image', authorizeRoles('admin'), fileUpload({ limits: { fileSize: 5 * 1024 * 1024 }, abortOnLimit: true }), async (req, res) => {
    try {
        if (!req.files || Object.keys(req.files).length === 0) {
            return res.status(400).json({ error: 'Dosya yüklenmedi.' });
        }

        const imageFile = req.files.image;
        
        const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        if (!allowedMimeTypes.includes(imageFile.mimetype)) {
            return res.status(400).json({ error: 'Güvenlik hatası: Sadece resim dosyaları yüklenebilir (JPG, PNG, GIF, WEBP).' });
        }

        // Resmi base64'e çevir ve doğrudan veritabanına kaydet (dosya sistemi kullanılmaz)
        const base64Data = imageFile.data.toString('base64');
        const imageUrl = `data:${imageFile.mimetype};base64,${base64Data}`;
        
        res.json({ success: true, imageUrl });
    } catch (error) {
        console.error('PRODUCT_IMAGE_UPLOAD_HATA:', error);
        res.status(500).json({ error: error.message });
    }
});


// ─── HAMMADDE & REÇETE APİ'LERİ ─────────────────────────────────────────────

// Hammaddeleri Listele
app.get('/api/ingredients', authorizeRoles('admin', 'cashier'), async (req, res) => {
    try {
        const ingredients = await Ingredient.findAll({ order: [['name', 'ASC']] });
        res.json(ingredients);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Hammadde Ekle
app.post('/api/ingredients', authorizeRoles('admin'), validateTextFields(['name', 'unit']), async (req, res) => {
    try {
        const { name, stock, unit, minStock, costPerUnit } = req.body;
        const ingredient = await Ingredient.create({
            name,
            stock: parseFloat(stock) || 0,
            unit: unit || 'kg',
            minStock: parseFloat(minStock) || 0,
            costPerUnit: parseFloat(costPerUnit) || 0
        });
        res.json(ingredient);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Hammadde Güncelle
app.put('/api/ingredients/:id', authorizeRoles('admin'), validateTextFields(['name', 'unit']), async (req, res) => {
    try {
        const { id } = req.params;
        const { name, stock, unit, minStock, costPerUnit } = req.body;
        const ingredient = await Ingredient.findByPk(id);
        if (!ingredient) return res.status(404).json({ error: 'Hammadde bulunamadı' });

        if (name !== undefined) ingredient.name = name;
        if (stock !== undefined) ingredient.stock = parseFloat(stock);
        if (unit !== undefined) ingredient.unit = unit;
        if (minStock !== undefined) ingredient.minStock = parseFloat(minStock);
        if (costPerUnit !== undefined) ingredient.costPerUnit = parseFloat(costPerUnit);

        await ingredient.save();
        res.json(ingredient);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Hammadde Sil
app.delete('/api/ingredients/:id', authorizeRoles('admin'), async (req, res) => {
    try {
        const { id } = req.params;
        await Ingredient.destroy({ where: { id } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Tüm Reçeteleri Getir
app.get('/api/recipes', authorizeRoles('admin', 'cashier'), async (req, res) => {
    try {
        const recipes = await ProductIngredient.findAll({
            include: [Ingredient, productLiteInclude]
        });
        res.json(recipes);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ürünün Reçetesini Getir
app.get('/api/products/:id/recipe', authorizeRoles('admin', 'cashier'), async (req, res) => {
    try {
        const { id } = req.params;
        const recipe = await ProductIngredient.findAll({
            where: { ProductId: id },
            include: [Ingredient]
        });
        res.json(recipe);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Reçeteye Hammadde Ekle / Güncelle
app.post('/api/products/:id/recipe', authorizeRoles('admin'), async (req, res) => {
    try {
        const { id } = req.params;
        const { IngredientId, quantity, unit } = req.body;

        let item = await ProductIngredient.findOne({
            where: { ProductId: id, IngredientId }
        });

        if (item) {
            item.quantity = parseFloat(quantity) || 0;
            if (unit) item.unit = unit;
            await item.save();
        } else {
            item = await ProductIngredient.create({
                ProductId: parseInt(id),
                IngredientId: parseInt(IngredientId),
                quantity: parseFloat(quantity) || 0,
                unit: unit || 'g'
            });
        }

        const fullItem = await ProductIngredient.findByPk(item.id, { include: [Ingredient] });
        res.json(fullItem);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Reçeteden Hammadde Çıkar
app.delete('/api/products/:id/recipe/:ingredientId', authorizeRoles('admin'), async (req, res) => {
    try {
        const { id, ingredientId } = req.params;
        await ProductIngredient.destroy({
            where: { ProductId: id, IngredientId: ingredientId }
        });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

const publicMenuLimiter = rateLimit({
    windowMs: 60_000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Çok fazla menü isteği, lütfen biraz bekleyin.' }
});

// PUBLIC (QR MENÜ) API'si — Maliyet (costPrice, costPerUnit) ve depo stok bilgileri dış dünyaya kapatıldı
app.get('/api/public/menu', publicMenuLimiter, async (req, res) => {
    try {
        const menu = await Category.findAll({
            where: { name: { [Op.ne]: 'Sistem' } },
            order: [['sortOrder', 'ASC'], ['id', 'ASC']],
            include: [{
                model: Product,
                as: 'Products',
                required: false,
                where: { [Op.or]: [{ unit: null }, { unit: { [Op.ne]: 'ekstra' } }] },
                attributes: { exclude: ['costPrice', 'stock', 'barcode'] },
                include: [{
                    model: ProductIngredient,
                    as: 'recipe',
                    attributes: ['id', 'quantity', 'unit'],
                    include: [{
                        model: Ingredient,
                        attributes: ['id', 'name']
                    }]
                }]
            }]
        });
        
        // Ürünleri kendi içinde sırala
        menu.forEach(cat => {
            if (cat.Products) {
                cat.Products.sort((a, b) => {
                    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
                    return a.id - b.id;
                });
            }
        });
        
        res.json(menu);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// ====================================================
// QR / GOOGLE MENÜ ZİYARET TAKİP & İSTATİSTİK API
// ====================================================
const menuGeoCache = new Map();

function parseMenuVisitorUA(ua = '') {
    const isBot = /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|lighthouse/i.test(ua);
    let deviceType = 'Masaüstü';
    if (isBot) deviceType = 'Bot';
    else if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) deviceType = 'Tablet';
    else if (/Mobile|iPhone|iPod|Android.*Mobile|BlackBerry|IEMobile|Opera Mini/i.test(ua)) deviceType = 'Mobil';

    let os = 'Diğer';
    if (/Android/i.test(ua)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
    else if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Macintosh|Mac OS/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';

    let browser = 'Diğer';
    if (/SamsungBrowser/i.test(ua)) browser = 'Samsung';
    else if (/Edg\//i.test(ua)) browser = 'Edge';
    else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
    else if (/Firefox|FxiOS/i.test(ua)) browser = 'Firefox';
    else if (/Chrome|CriOS/i.test(ua)) browser = 'Chrome';
    else if (/Safari/i.test(ua)) browser = 'Safari';

    return { deviceType, os, browser };
}

function isPrivateIp(ip = '') {
    return !ip || ip === '::1' || ip === '127.0.0.1' || ip.startsWith('10.') || ip.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || ip.startsWith('fc') || ip.startsWith('fd');
}

async function resolveVisitorGeo(req, clientIp) {
    let country = (req.headers['cf-ipcountry'] || '').toString().trim().toUpperCase();
    let city = (req.headers['cf-ipcity'] || '').toString().trim();
    if (country === 'XX' || country === 'T1') country = '';

    if (city && country) return { country, city };

    if (!isPrivateIp(clientIp)) {
        const cached = menuGeoCache.get(clientIp);
        if (cached) return { country: country || cached.country, city: city || cached.city };

        try {
            const resp = await axios.get(`http://ip-api.com/json/${encodeURIComponent(clientIp)}?fields=status,country,countryCode,city&lang=tr`, { timeout: 1500 });
            if (resp.data && resp.data.status === 'success') {
                const resolved = {
                    country: country || resp.data.country || resp.data.countryCode || '',
                    city: city || resp.data.city || ''
                };
                if (menuGeoCache.size >= 2000) {
                    const firstKey = menuGeoCache.keys().next().value;
                    menuGeoCache.delete(firstKey);
                }
                menuGeoCache.set(clientIp, resolved);
                return resolved;
            }
        } catch (_) {}
    }

    return { country: country || (isPrivateIp(clientIp) ? 'Yerel Ağ' : ''), city: city || '' };
}

app.post('/api/public/menu-visit', publicMenuLimiter, (req, res) => {
    res.status(204).end();

    (async () => {
        try {
            const rawIp = (req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.ip || '').toString().split(',')[0].trim().replace(/^::ffff:/, '');
            const ua = (req.headers['user-agent'] || '').toString().slice(0, 512);
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const source = body.source === 'qr' ? 'qr' : 'google';
            const tableId = Number.isInteger(Number(body.tableId)) && Number(body.tableId) > 0 ? Number(body.tableId) : null;
            let referrer = '';
            if (typeof body.referrer === 'string' && body.referrer.trim()) {
                try {
                    referrer = new URL(body.referrer.trim()).hostname.slice(0, 255);
                } catch (_) {
                    referrer = body.referrer.trim().slice(0, 255);
                }
            }

            const ipHash = crypto.createHash('sha256').update(rawIp || ua || 'unknown').digest('hex').slice(0, 32);
            const { deviceType, os, browser } = parseMenuVisitorUA(ua);
            const { country, city } = await resolveVisitorGeo(req, rawIp);

            await MenuVisit.create({
                source,
                tableId,
                ipHash,
                deviceType,
                os,
                browser,
                country: country || null,
                city: city || null,
                referrer: referrer || null,
                userAgent: ua || null
            });
        } catch (err) {
            console.error('[MenuVisit] log error:', err.message);
        }
    })();
});

app.get('/api/admin/menu-visits', async (req, res) => {
    try {
        if (!req.user || !['admin', 'root'].includes(req.user.role)) {
            return res.status(403).json({ error: 'Yetkisiz erişim' });
        }

        const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 7));
        const sourceFilter = ['google', 'qr'].includes(req.query.source) ? req.query.source : 'all';

        const formatTrDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d);
        const todayStr = formatTrDate(new Date());
        const startDate = new Date();
        startDate.setDate(startDate.getDate() - (days - 1));
        const startStr = formatTrDate(startDate);
        const queryStart = new Date(`${startStr}T00:00:00+03:00`);

        const where = { createdAt: { [Op.gte]: queryStart } };
        if (sourceFilter !== 'all') where.source = sourceFilter;

        const visits = await MenuVisit.findAll({
            where,
            order: [['createdAt', 'DESC']],
            limit: 5000,
            raw: true
        });

        const dailyMap = new Map();
        for (let i = days - 1; i >= 0; i--) {
            const d = new Date();
            d.setDate(d.getDate() - i);
            dailyMap.set(formatTrDate(d), { date: formatTrDate(d), total: 0, ips: new Set() });
        }

        const todayIps = new Set();
        const rangeIps = new Set();
        let todayTotal = 0;

        const typeCounts = new Map();
        const osCounts = new Map();
        const browserCounts = new Map();
        const locMap = new Map();

        for (const v of visits) {
            const dStr = formatTrDate(new Date(v.createdAt));
            if (dStr === todayStr) {
                todayTotal++;
                todayIps.add(v.ipHash);
            }
            rangeIps.add(v.ipHash);

            const dayEntry = dailyMap.get(dStr);
            if (dayEntry) {
                dayEntry.total++;
                dayEntry.ips.add(v.ipHash);
            }

            typeCounts.set(v.deviceType, (typeCounts.get(v.deviceType) || 0) + 1);
            osCounts.set(v.os, (osCounts.get(v.os) || 0) + 1);
            browserCounts.set(v.browser, (browserCounts.get(v.browser) || 0) + 1);

            const locLabel = v.city && v.country
                ? `${v.city}, ${v.country}`
                : (v.city || v.country || 'Bilinmiyor');
            if (!locMap.has(locLabel)) locMap.set(locLabel, { location: locLabel, count: 0, ips: new Set() });
            const locEntry = locMap.get(locLabel);
            locEntry.count++;
            locEntry.ips.add(v.ipHash);
        }

        const toSortedArr = (map) => Array.from(map.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count);

        res.json({
            today: { date: todayStr, total: todayTotal, unique: todayIps.size },
            range: { days, total: visits.length, unique: rangeIps.size },
            daily: Array.from(dailyMap.values()).map(d => ({ date: d.date, total: d.total, unique: d.ips.size })),
            devices: {
                byType: toSortedArr(typeCounts),
                byOs: toSortedArr(osCounts),
                byBrowser: toSortedArr(browserCounts)
            },
            locations: Array.from(locMap.values())
                .map(l => ({ location: l.location, count: l.count, unique: l.ips.size }))
                .sort((a, b) => b.count - a.count)
                .slice(0, 20),
            recent: visits.slice(0, 30).map(v => ({
                id: v.id,
                createdAt: v.createdAt,
                source: v.source,
                tableId: v.tableId,
                deviceType: v.deviceType,
                os: v.os,
                browser: v.browser,
                country: v.country,
                city: v.city,
                referrer: v.referrer
            }))
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

app.delete('/api/admin/menu-visits', async (req, res) => {
    try {
        if (!req.user || !['admin', 'root'].includes(req.user.role)) {
            return res.status(403).json({ error: 'Yetkisiz erişim' });
        }
        await MenuVisit.destroy({ where: {}, truncate: true, restartIdentity: true });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// PUBLIC: MÜŞTERİNİN MASA HESABINI GÖR (adisyon/fatura)
app.get('/api/public/bill/:tableId', async (req, res) => {
    try {
        const { tableId: paramId } = req.params;

        const table = await findTableByParam(paramId);
        if (!table) {
            return res.status(404).json({ error: 'Masa bulunamadı.' });
        }
        const realTableId = table.id;
        if (!hasValidTableQrToken(realTableId, req.query.token)) {
            return res.status(403).json({ error: 'Geçersiz masa QR kodu.' });
        }

        const order = await Order.findOne({
            where: { TableId: realTableId, status: ['pending', 'ready', 'served'] },
            include: [{
                model: OrderItem,
                include: [{ model: Product, attributes: ['id', 'name', 'price'] }]
            }, {
                model: Table,
                attributes: ['id', 'name']
            }],
            order: [[OrderItem, 'createdAt', 'ASC']]
        });
        if (!order) {
            return res.json({ hasOrder: false });
        }
        const items = (order.OrderItems || [])
            .filter(i => i.Product && i.Product.name !== 'Kısmi Tahsilat')
            .map(i => ({
                name: i.Product.name,
                quantity: i.quantity,
                unitPrice: i.price,
                lineTotal: i.price * i.quantity
            }));
        const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
        const discount = parseFloat(order.discount) || 0;
        const total = Math.max(0, subtotal - discount);
        res.json({ hasOrder: true, tableName: order.Table?.name, items, subtotal, discount, total });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// PUBLIC: QR MENÜ ÜZERİNDEN SİPARİŞ EKLEME
// Basit rate-limit: aynı IP'den 60 saniyede 30 istek
const qrOrderLimiter = rateLimit({ windowMs: 60_000, max: 120, standardHeaders: true, legacyHeaders: false });

app.post('/api/public/order', qrOrderLimiter, validateTextFields(['note', 'customerAddress']), async (req, res) => {
    let committedOrder = null;
    let committedTable = null;
    let committedTotal = 0;

    try {
        const { tableId: paramId, items, qrToken } = req.body;
        // items: [{ productId, quantity }]

        if (!paramId || !Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ error: 'tableId ve items zorunludur.' });
        }
        if (items.length > 100) {
            return res.status(400).json({ error: 'Tek seferde en fazla 100 ürün gönderilebilir.' });
        }

        const table = await findTableByParam(paramId);
        if (!table) return res.status(404).json({ error: 'Masa bulunamadı.' });
        const realTableId = table.id;
        if (!hasValidTableQrToken(realTableId, qrToken)) {
            return res.status(403).json({ error: 'Geçersiz masa QR kodu.' });
        }

        const [allowQrOrdering, stockEnabled, roundingRule] = await Promise.all([
            getSettingValue('allowQrOrdering').then(
                value => value === undefined ? true : value === 'true'
            ),
            getSettingValue('enableStockTracking').then(
                value => value === undefined ? true : value === 'true'
            ),
            getSettingValue('roundingRule').then(value => value || '5.00')
        ]);

        if (!allowQrOrdering) {
            return res.status(403).json({ error: 'QR menü üzerinden sipariş alımı şu an kapalıdır.' });
        }

        // Aynı masaya gelen QR isteklerini sıraya al. Böylece aktif order
        // bulma/oluşturma ve item güncelleme arasında yarış oluşmaz.
        const result = await sequelize.transaction(async (transaction) => {
            const lockedTable = await Table.findByPk(realTableId, {
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            if (!lockedTable) return null;

            // Aynı productId tekrar geldiyse miktarları tek satırda birleştir.
            const requestedQuantities = new Map();
            for (const item of items) {
                const productId = Number(item?.productId);
                const quantity = Number(item?.quantity);
                if (!Number.isInteger(productId) || !Number.isInteger(quantity) || quantity <= 0) continue;
                const nextQuantity = (requestedQuantities.get(productId) || 0) + quantity;
                if (nextQuantity <= 1000) requestedQuantities.set(productId, nextQuantity);
            }

            if (requestedQuantities.size === 0) {
                throw new Error('Geçerli ürün bulunamadı.');
            }

            // Ürünleri tek sorguda al; ürün başına findByPk yapma.
            const products = await Product.findAll({
                where: { id: [...requestedQuantities.keys()] },
                attributes: ['id', 'price', 'stock'],
                order: [['id', 'ASC']],
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            const productById = new Map(products.map(product => [product.id, product]));

            let order = await Order.findOne({
                where: { TableId: realTableId, status: ['pending', 'ready', 'served'] },
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            if (!order) {
                order = await Order.create({ TableId: realTableId, status: 'pending', totalAmount: 0 }, { transaction });
            }

            const existingItems = await OrderItem.findAll({
                where: { OrderId: order.id },
                attributes: ['id', 'ProductId', 'quantity'],
                transaction,
                lock: transaction.LOCK.UPDATE
            });
            const existingQuantityByProduct = new Map(
                existingItems.map(item => [item.ProductId, Number(item.quantity) || 0])
            );
            const existingItemByProduct = new Map(
                existingItems.map(item => [item.ProductId, item])
            );

            // Ürün başına ayrı findOne/create/increment yerine mevcut item'ları
            // tek okumadan güncelle; yeni item'ları toplu oluştur.
            const itemRows = [];
            const itemUpdates = [];
            const stockUpdates = [];
            for (const [productId, quantity] of requestedQuantities) {
                const product = productById.get(productId);
                if (!product) continue;
                const nextQuantity = (existingQuantityByProduct.get(productId) || 0) + quantity;
                const existingItem = existingItemByProduct.get(productId);
                if (existingItem) {
                    itemUpdates.push({ existingItem, nextQuantity });
                } else {
                    itemRows.push({ OrderId: order.id, ProductId: productId, quantity: nextQuantity, price: product.price });
                }
                if (stockEnabled) {
                    stockUpdates.push({ product, productId, quantity });
                }
            }
            if (itemRows.length === 0 && itemUpdates.length === 0) {
                throw new Error('Geçerli ürün bulunamadı.');
            }

            for (const { existingItem, nextQuantity } of itemUpdates) {
                await existingItem.update({ quantity: nextQuantity }, { transaction });
            }
            for (const { product, productId, quantity } of stockUpdates) {
                await product.decrement('stock', { by: quantity, transaction });
                await updateRecipeStockForProduct(productId, quantity, true, transaction);
            }
            if (itemRows.length > 0) {
                await OrderItem.bulkCreate(itemRows, { transaction });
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
            await order.update({
                totalAmount: total,
                ...(order.status === 'ready' || order.status === 'served' ? { status: 'pending' } : {}),
                isSeenByWaiter: false,
                isSeenByCashier: false,
                isSeenByKitchen: false
            }, { transaction });
            await lockedTable.update({ status: 'occupied' }, { transaction });

            return { order, table: lockedTable, total };
        });

        if (!result) return res.status(404).json({ error: 'Masa bulunamadı.' });
        committedOrder = result.order;
        committedTable = result.table;
        committedTotal = result.total;

        emitUpdate();

        // Web Push: garson ve kasiyere yeni sipariş bildirimi
        sendPushToRoles(['waiter', 'cashier', 'admin', 'kitchen'], {
            title: '🛒 Yeni Sipariş!',
            body: `${committedTable.name} masasından yeni sipariş geldi. Toplam: ${committedTotal.toFixed(2)} TL`,
            tag: `qr-order-${committedTable.id}`,
            data: { tableId: committedTable.id }
        }).catch(e => console.warn('[Push] Sipariş bildirim hatası:', e.message));

        res.json({ success: true, orderId: committedOrder.id });
    } catch (error) {
        console.error('[QR ORDER]', error.message);
        res.status(500).json({ error: error.message });
    }
});

// PUBLIC: GARSON ÇAĞIRMA (Socket.io event yayını + Web Push)
app.post('/api/public/waiter-call', qrOrderLimiter, async (req, res) => {
    try {
        const { tableId: paramId, qrToken } = req.body;
        if (!paramId) return res.status(400).json({ error: 'tableId zorunludur.' });

        // Masayı doğrula
        const table = await findTableByParam(paramId);
        if (!table) return res.status(404).json({ error: 'Masa bulunamadı.' });
        if (!hasValidTableQrToken(table.id, qrToken)) {
            return res.status(403).json({ error: 'Geçersiz masa QR kodu.' });
        }

        const name = table.name;

        // 1. Socket.io: tüm bağlı panellere anlık
        io.emit('waiterCall', { tableId: table.id, tableName: name, calledAt: new Date().toISOString() });

        // 2. Web Push: garson ve kasiyer rolündeki abonelere cihaz bildirimi
        sendPushToRoles(['waiter', 'cashier', 'admin', 'kitchen'], {
            title: '🔔 Garson Çağrıldı!',
            body: `${name} masasından garson çağrısı geldi.`,
            tag: `waiter-call-${table.id}`,
            requireInteraction: true,
            data: { tableId: table.id }
        }).catch(e => console.warn('[Push] Garson bildirim hatası:', e.message));

        res.json({ success: true });
    } catch (error) {
        console.error('[WAITER CALL]', error.message);
        res.status(500).json({ error: error.message });
    }
});

// SİPARİŞ API'leri

// Modüler Route Kayıtları (Siparişler/Ödeme & Raporlar)
registerOrderRoutes(app, {
    sequelize, Op, Order, OrderItem, Table, Product, Category, User, Customer, Transaction, Setting,
    productLiteInclude, productWithCategoryLiteInclude, parsePageParams,
    authorizeRoles, validateTextFields, emitUpdate, emptyOrDestroyTable,
    paymentLocks, getCachedSettingsMap, getSettingValue, applyRounding, updateRecipeStockForProduct,
});
registerReportRoutes(app, {
    sequelize, Op, Order, OrderItem, Table, Product, Category, User, Customer, Transaction, Expense,
    productLiteInclude, authorizeRoles,
});
app.get('/api/admin/backup', authorizeRoles('admin'), async (req, res) => {
    const dateStr = new Date().toISOString().slice(0, 10);
    const sqlFileName = `adisyon_yedek_${dateStr}.sql`;
    const zipFileName = `adisyon_yedek_${dateStr}.zip`;
    const sqlTmpPath = path.join(__dirname, 'yedek', sqlFileName);
    const zipTmpPath = path.join(__dirname, 'yedek', zipFileName);

    try {
        if (!fs.existsSync(path.dirname(sqlTmpPath))) {
            fs.mkdirSync(path.dirname(sqlTmpPath), { recursive: true });
        }
        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'AdisyonGucluSifre2026' };
        await runPgDump([
            '-h', process.env.DB_HOST || '127.0.0.1',
            '-p', String(process.env.DB_PORT || 5432),
            '-U', process.env.DB_USER || 'postgres',
            '-d', process.env.DB_NAME || 'adisyon_veritabani',
            '-f', sqlTmpPath,
            '-c',
            '--no-password'
        ], env);

        const zip = new AdmZip();
        zip.addLocalFile(sqlTmpPath);
        
        const uploadsPath = path.join(__dirname, 'uploads');
        if (fs.existsSync(uploadsPath)) {
            zip.addLocalFolder(uploadsPath, 'uploads');
        }

        zip.writeZip(zipTmpPath);

        res.download(zipTmpPath, zipFileName, () => {
            if(fs.existsSync(sqlTmpPath)) fs.unlinkSync(sqlTmpPath);
            if(fs.existsSync(zipTmpPath)) fs.unlinkSync(zipTmpPath);
        });
    } catch (error) {
        console.error('BACKUP_DOWNLOAD_ERROR:', error);
        res.status(500).json({ error: 'Yedek alınamadı: ' + error.message });
    }
});


const isUnsafeBackupPath = (rawPath) => {
    if (!rawPath || typeof rawPath !== 'string') return false;
    const resolved = path.resolve(rawPath.trim());
    const forbiddenDirs = [
        path.resolve(__dirname, 'public'),
        path.resolve(__dirname, 'uploads')
    ];
    return forbiddenDirs.some((dir) => resolved === dir || resolved.startsWith(dir + path.sep));
};

// BULUT YEDEKLEME TRIGGER API (PostgreSQL pg_dump)
app.post('/api/admin/backup-to-cloud', authorizeRoles('admin'), async (req, res) => {
    try {
        const backupSetting = await Setting.findOne({ where: { key: 'cloudBackupPath' } });
        if (!backupSetting || !backupSetting.value) {
            return res.status(400).json({ error: 'Lütfen önce ayarlardan yedekleme yolunu (Google Drive, vb.) belirtin.' });
        }

        const rawTargetDir = backupSetting.value;
        const targetDir = path.resolve(rawTargetDir);

        if (!path.isAbsolute(targetDir)) {
            return res.status(400).json({ error: 'Geçersiz yedekleme yolu. Lütfen mutlak bir yol girin.' });
        }
        if (isUnsafeBackupPath(targetDir)) {
            return res.status(400).json({ error: 'Güvenlik hatası: Yedekleme yolu public veya uploads dizini altında olamaz.' });
        }
        if (!fs.existsSync(targetDir)) {
            return res.status(400).json({ error: `Belirtilen klasör bulunamadı: ${targetDir}` });
        }

        const fileName = `adisyon_yedek_${new Date().toISOString().replace(/[:.]/g, '-')}.sql`;
        const targetPath = path.join(targetDir, fileName);

        if (!targetPath.startsWith(targetDir + path.sep)) {
            return res.status(400).json({ error: 'Güvenlik hatası: Yedekleme yolu sınır dışı.' });
        }

        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'AdisyonGucluSifre2026' };
        await runPgDump([
            '-h', process.env.DB_HOST || '127.0.0.1',
            '-p', String(process.env.DB_PORT || 5432),
            '-U', process.env.DB_USER || 'postgres',
            '-d', process.env.DB_NAME || 'adisyon_veritabani',
            '-f', targetPath,
            '--no-password'
        ], env);

        res.json({ success: true, message: `Yedek başarıyla oluşturuldu:\n${targetPath}` });
    } catch (error) {
        console.error('BACKUP_ERROR:', error);
        res.status(500).json({ error: 'Yedekleme sırasında hata: ' + error.message });
    }
});

// YEDEK GERI YUKLEME API (Hibrit: SQL veya SQLite)

// SON 12 AYLIK CIRO API
app.get('/api/admin/yearly-revenue', authorizeRoles('admin'), async (req, res) => {
    try {
        const query = `
            SELECT 
                TO_CHAR(DATE_TRUNC('month', "updatedAt"), 'YYYY-MM') AS month,
                SUM(GREATEST(COALESCE("totalAmount", 0) - COALESCE("discount", 0), 0)) AS total
            FROM "Orders"
            WHERE status = 'paid'
              AND "updatedAt" >= DATE_TRUNC('month', CURRENT_DATE - INTERVAL '11 months')
            GROUP BY DATE_TRUNC('month', "updatedAt")
            ORDER BY DATE_TRUNC('month', "updatedAt") ASC;
        `;
        
        const [results] = await sequelize.query(query);
        
        // Ensure we have 12 months data even if some months have 0
        const last12Months = [];
        for(let i=11; i>=0; i--) {
            const d = new Date();
            d.setMonth(d.getMonth() - i);
            const m = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
            last12Months.push({ month: m, total: 0 });
        }
        
        results.forEach(row => {
            const existing = last12Months.find(m => m.month === row.month);
            if(existing) {
                existing.total = parseFloat(row.total || 0);
            }
        });

        res.json(last12Months);
    } catch (error) {
        console.error('YEARLY_REVENUE_ERROR:', error);
        res.status(500).json({ error: 'Yıllık ciro alınamadı' });
    }
});

app.post('/api/admin/restore', authorizeRoles('admin'), fileUpload({ limits: { fileSize: 250 * 1024 * 1024 }, abortOnLimit: true }), async (req, res) => {
    try {
        if (!req.files || Object.keys(req.files).length === 0) {
            return res.status(400).json({ error: 'Dosya yüklenmedi.' });
        }

        const backupFile = req.files.backup;
        if (!backupFile || !backupFile.name) {
            return res.status(400).json({ error: 'backup alanında geçerli bir dosya bulunamadı.' });
        }
        const extension = path.extname(backupFile.name).toLowerCase();
        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'AdisyonGucluSifre2026' };

        if (extension === '.sql' || extension === '.zip') {
            const isZip = extension === '.zip';
            const tmpUploadPath = path.join(__dirname, 'yedek', `restore_upload_${Date.now()}${extension}`);
            
            if (!fs.existsSync(path.dirname(tmpUploadPath))) fs.mkdirSync(path.dirname(tmpUploadPath), { recursive: true });
            await backupFile.mv(tmpUploadPath);

            try {
                let sqlPath = tmpUploadPath;
                let extractDir = null;

                if (isZip) {
                    extractDir = path.join(__dirname, 'yedek', `extracted_${Date.now()}`);
                    const zip = new AdmZip(tmpUploadPath);
                    const zipEntries = zip.getEntries();

                    // Zip Slip (Path Traversal) güvenlik kontrolü
                    const resolvedExtractDir = path.resolve(extractDir);
                    for (const entry of zipEntries) {
                        const targetPath = path.resolve(resolvedExtractDir, entry.entryName);
                        if (!targetPath.startsWith(resolvedExtractDir + path.sep) && targetPath !== resolvedExtractDir) {
                            throw new Error('Güvenlik hatası: ZIP arşivinde geçersiz dosya yolu tespit edildi.');
                        }
                    }

                    zip.extractAllTo(extractDir, true);
                    
                    const sqlEntry = zipEntries.find(e => e.entryName.endsWith('.sql') && !e.entryName.includes('/'));
                    
                    if (!sqlEntry) throw new Error("ZIP içerisinde kök dizinde .sql dosyası bulunamadı.");
                    sqlPath = path.join(extractDir, sqlEntry.entryName);
                    
                    // Copy uploads if exists (sadece güvenli resim uzantıları)
                    const extractedUploads = path.join(extractDir, 'uploads');
                    if (fs.existsSync(extractedUploads)) {
                        const targetUploads = path.join(__dirname, 'uploads');
                        if (!fs.existsSync(targetUploads)) fs.mkdirSync(targetUploads, { recursive: true });
                        const allowedImageExt = /\.(jpe?g|png|webp|gif)$/i;
                        fs.cpSync(extractedUploads, targetUploads, {
                            recursive: true,
                            force: true,
                            filter: (src) => {
                                const stat = fs.lstatSync(src);
                                if (stat.isSymbolicLink()) return false;
                                if (stat.isDirectory()) return true;
                                return allowedImageExt.test(src);
                            }
                        });
                    }
                }

                const dbHost = process.env.DB_HOST || '127.0.0.1';
                const dbPort = String(process.env.DB_PORT || 5432);
                const dbUser = process.env.DB_USER || 'postgres';
                const dbName = process.env.DB_NAME || 'adisyon_veritabani';

                const fixedTmpPath = path.join(__dirname, 'yedek', `restore_fixed_${Date.now()}.sql`);
                await sanitizeAndPrepareSqlDump(sqlPath, fixedTmpPath, dbUser);

                const commonArgs = ['-h', dbHost, '-p', dbPort, '-U', dbUser, '--no-password'];
                const safetyPath = path.join(__dirname, 'yedek', `pre_restore_safety_${Date.now()}.sql`);
                await runPgDump([...commonArgs, '-d', dbName, '-f', safetyPath, '--no-owner'], env);

                const dropTablesSQL = `DO $$ DECLARE r RECORD; BEGIN FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP EXECUTE 'DROP TABLE IF EXISTS "' || r.tablename || '" CASCADE'; END LOOP; END $$; DO $$ DECLARE r RECORD; BEGIN FOR r IN (SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public') LOOP EXECUTE 'DROP SEQUENCE IF EXISTS "' || r.sequence_name || '" CASCADE'; END LOOP; END $$;`;
                const dropTmpPath = path.join(__dirname, 'yedek', `drop_tmp_${Date.now()}.sql`);
                fs.writeFileSync(dropTmpPath, dropTablesSQL, 'utf8');

                try {
                    try {
                        await runPsql([...commonArgs, '-d', dbName, '-f', dropTmpPath], env);
                    } catch (dropErr) {
                        throw new Error(`Mevcut veritabanı temizlenemedi: ${dropErr.message}`);
                    } finally {
                        if (fs.existsSync(dropTmpPath)) fs.unlinkSync(dropTmpPath);
                    }

                    await runPsql([...commonArgs, '-d', dbName, '-f', fixedTmpPath, '-v', 'ON_ERROR_STOP=1'], env);
                    userTokenVersionCache.clear();
                    activeSessions.clear();
                    invalidateSettingsCache();

                    res.json({
                        success: true,
                        message: 'Yedek başarıyla geri yüklendi (Görseller dahil). Değişikliklerin görünmesi için sayfayı yenileyin.',
                        safetyBackup: path.basename(safetyPath)
                    });
                } catch (restoreError) {
                    console.error('RESTORE_APPLY_ERROR:', restoreError.message);
                    
                    try {
                        console.log('Hata oluştu, güvenlik yedeğine dönülüyor...');
                        // dropTmpPath already deleted in finally above — recreate drop SQL inline
                        const rollbackDropSQL = `DO $$ DECLARE r RECORD; BEGIN FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP EXECUTE 'DROP TABLE IF EXISTS "' || r.tablename || '" CASCADE'; END LOOP; END $$; DO $$ DECLARE r RECORD; BEGIN FOR r IN (SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public') LOOP EXECUTE 'DROP SEQUENCE IF EXISTS "' || r.sequence_name || '" CASCADE'; END LOOP; END $$;`;
                        const rollbackDropPath = path.join(__dirname, 'yedek', `rollback_drop_${Date.now()}.sql`);
                        fs.writeFileSync(rollbackDropPath, rollbackDropSQL, 'utf8');
                        try {
                            await runPsql([...commonArgs, '-d', dbName, '-f', rollbackDropPath], env);
                        } finally {
                            if (fs.existsSync(rollbackDropPath)) fs.unlinkSync(rollbackDropPath);
                        }
                        await runPsql([...commonArgs, '-d', dbName, '-f', safetyPath], env);
                        return res.status(500).json({ error: 'Geri yükleme sırasında hata oluştu. Eski verilere geri dönüldü: ' + restoreError.message });
                    } catch (rollbackErr) {
                        return res.status(500).json({ error: 'KRİTİK HATA! Geri yükleme başarısız ve güvenlik yedeğine dönülemedi.' });
                    }
                } finally {
                    if (fs.existsSync(fixedTmpPath)) fs.unlinkSync(fixedTmpPath);
                    if (fs.existsSync(tmpUploadPath)) fs.unlinkSync(tmpUploadPath);
                    if (extractDir && fs.existsSync(extractDir)) fs.rmSync(extractDir, { recursive: true, force: true });
                }
            } catch (error) {
                console.error('PRE_RESTORE_ERROR:', error);
                res.status(500).json({ error: 'Yedek hazırlığı sırasında hata: ' + error.message });
            }
        } else {
            return res.status(400).json({ error: 'Sadece .zip veya .sql uzantılı yedek dosyaları kabul edilmektedir.' });
        }
    } catch (error) {
        console.error('RESTORE_ERROR:', error);
        res.status(500).json({ error: 'Geri yükleme hatası: ' + error.message });
    }
});

// GARSON PERFORMANS RAPORU
// Garson performans raporu src/routes/reports.js içinde kayıtlı
app.get('/api/settings', async (req, res) => {
    try {
        // DB'ye her seferinde gitmek yerine önbelleği kullan (TTL: 60s, güncelleme sonrası otomatik sıfırlanır)
        const settingsMap = await getCachedSettingsMap();

        const userRole = String(req.user?.role || '').toLowerCase();
        if (userRole === 'admin' || userRole === 'root') {
            return res.json(settingsMap);
        }

        res.json(getPublicSettings(settingsMap));
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Lisans Aktivasyonu (Lisans geçersizken token gerektirmez — aktifken admin/root JWT zorunlu)
app.post('/api/settings/activate-license', async (req, res) => {
    try {
        if (!(await requireAdminIfLicenseActive(req, res))) return;
        const { key } = req.body || {};
        if (typeof key !== 'string' || !key.trim()) {
            return res.status(400).json({ success: false, error: 'Lisans anahtarı gerekli.' });
        }

        // Anahtarı doğrudan ayara yazmak yerine denetleyici üzerinden güncelle.
        // Böylece hem doğru `licenseKey` ayarı kullanılır hem de aktivasyon anında
        // cihaz/lisans doğrulaması gerçekleştirilir.
        const result = await updateLicenseKey(key.trim());
        const approved = result.status === 'GECERLI';
        await Setting.upsert({ key: 'lisansOnaylandi', value: approved ? 'true' : 'false' });
        invalidateSettingsCache();
        res.status(approved ? 200 : 400).json({ success: approved, ...result });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// Ayar Güncelle
app.post('/api/settings/update', validateTextFields(['value']), async (req, res, next) => {
    // shopType ayarı kurulum sırasında admin girişi olmadan yapılabilmeli
    if (req.body?.key === 'shopType') return next();
    // Diğer tüm ayarlar için admin yetkisi şart
    return authorizeRoles('admin')(req, res, next);
}, async (req, res) => {
    const { key, value } = req.body || {};
    if (key == null || key === '') {
        return res.status(400).json({ error: 'Ayar anahtarı (key) gerekli.' });
    }
    if (key === 'cloudBackupPath' && isUnsafeBackupPath(value)) {
        return res.status(400).json({ error: 'Güvenlik hatası: Yedekleme yolu public veya uploads dizini altında olamaz.' });
    }
    try {
        // Güvenlik: Eğer kullanıcı admin değilse ve shopType güncelleniyorsa, 
        // dükkan tipinin veritabanında henüz ayarlanmamış (null/boş) olması gerekir.
        if (key === 'shopType' && !['admin', 'root'].includes(String(req.user?.role || '').toLowerCase())) {
            const currentShopType = await getSettingValue('shopType');
            if (currentShopType && currentShopType !== '') {
                return res.status(403).json({ error: 'Dükkan tipi zaten ayarlanmış. Değiştirmek için admin girişi yapmalısınız.' });
            }
            if (req.user) {
                return res.status(403).json({ error: 'Bu işlem için yetkiniz yok.' });
            }
        }

        await Setting.upsert({ key, value: value == null ? '' : String(value) });
        invalidateSettingsCache();
        if (typeof emitUpdate === 'function') emitUpdate();
        res.json({ success: true });
    } catch (error) {
        console.error("Settings Update Error:", error);
        res.status(500).json({ error: error.message });
    }
});

// Toplu Ayar Güncelle
app.post('/api/settings/update-bulk', authorizeRoles('admin'), async (req, res) => {
    try {
        const rawBody = req.body || {};
        const settings = (rawBody.settings && typeof rawBody.settings === 'object' && !Array.isArray(rawBody.settings)) ? rawBody.settings : rawBody;
        const entries = Object.entries(settings);
        
        if (entries.length === 0) {
            return res.json({ success: true, message: 'Güncellenecek ayar yok.' });
        }
        if (settings.cloudBackupPath && isUnsafeBackupPath(settings.cloudBackupPath)) {
            return res.status(400).json({ error: 'Güvenlik hatası: Yedekleme yolu public veya uploads dizini altında olamaz.' });
        }

        // Tüm ayarları döngüyle kaydet (Sequelize transaction da kullanılabilir ama upsert güvenlidir)
        for (const [key, value] of entries) {
            await Setting.upsert({ key, value: value == null ? '' : String(value) });
        }
        
        invalidateSettingsCache();
        if (typeof emitUpdate === 'function') emitUpdate();
        res.json({ success: true });
    } catch (error) {
        console.error('BULK_UPDATE_ERROR:', error);
        res.status(500).json({ error: error.message });
    }
});

// Logo Yükle (Kalıcı Klasöre)
app.post('/api/settings/upload-logo', authorizeRoles('admin'), fileUpload({ limits: { fileSize: 5 * 1024 * 1024 }, abortOnLimit: true }), async (req, res) => {
    try {
        if (!req.files || Object.keys(req.files).length === 0) {
            return res.status(400).json({ error: 'Dosya yüklenmedi.' });
        }

        const logoFile = req.files.logo;
        
        // Security checks
        const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        if (!allowedMimeTypes.includes(logoFile.mimetype)) {
            return res.status(400).json({ error: 'Güvenlik hatası: Sadece resim dosyaları yüklenebilir (JPG, PNG, GIF, WEBP).' });
        }

        // Logo'yu base64'e çevir ve doğrudan veritabanına kaydet (dosya sistemi kullanılmaz)
        const base64Data = logoFile.data.toString('base64');
        const logoDataUrl = `data:${logoFile.mimetype};base64,${base64Data}`;
        
        await Setting.upsert({ key: 'shopLogo', value: logoDataUrl });
        invalidateSettingsCache();

        res.json({ success: true, logoPath: logoDataUrl });
    } catch (error) {
        console.error('LOGO_UPLOAD_HATA:', error);
        res.status(500).json({ error: error.message });
    }
});


// FABRIKA AYARLARINA SIFIRLAMA
app.post('/api/settings/factory-reset', authorizeRoles('admin'), async (req, res) => {
    try {
        console.log('Fabrika ayarlarına dönülüyor...');

        // PostgreSQL CASCADE ile ilişkili kayıtları sil
        await OrderItem.destroy({ where: {}, truncate: true, cascade: true });
        await Order.destroy({ where: {}, truncate: true, cascade: true });
        await Table.destroy({ where: {}, truncate: true, cascade: true });
        await Product.destroy({ where: {}, truncate: true, cascade: true });
        await Category.destroy({ where: {}, truncate: true, cascade: true });
        await Customer.destroy({ where: {}, truncate: true, cascade: true });
        await Transaction.destroy({ where: {}, truncate: true, cascade: true });
        await Expense.destroy({ where: {}, truncate: true, cascade: true });
        await Setting.destroy({ where: {}, truncate: true, cascade: true });
        invalidateSettingsCache();

        // Varsayılan Kategoriler
        const drinkCat = await Category.create({ name: 'İçecekler' });
        const foodCat = await Category.create({ name: 'Ana Yemekler' });

        // Varsayılan Ürünler
        await Product.create({ name: 'Çay', price: 15, CategoryId: drinkCat.id });
        await Product.create({ name: 'Kahve', price: 40, CategoryId: drinkCat.id });
        await Product.create({ name: 'Hamburger', price: 150, CategoryId: foodCat.id });

        // Varsayılan Masalar
        for (let i = 1; i <= 5; i++) {
            await Table.create({ name: `Masa ${i}` });
        }

        // Varsayılan Ayarlar
        await Setting.create({ key: 'shopName', value: 'LOKANTA' });
        await Setting.create({ key: 'shopLogo', value: '/logo.png' });
        await Setting.create({ key: 'allowTakeaway', value: 'true' });
        await Setting.create({ key: 'allowGelAl', value: 'true' });
        await Setting.create({ key: 'cancelPassword', value: '123' });
        await Setting.create({ key: 'receiptFooter', value: 'Afiyet Olsun!\nBizi tercih ettiğiniz için teşekkürler.' });

        res.json({ success: true, message: 'Fabrika ayarlarına dönüldü.' });

    } catch (error) {
        console.error('RESET_ERROR:', error);
        res.status(500).json({ error: 'Sıfırlama hatası: ' + error.message });
    }
});

// OTOMATİK YEDEKLEME SİSTEMİ (PostgreSQL pg_dump - Tekilleştirilmiş & Pi 5 SD Kart Dostu)
let backupInProgress = false;
const performBackup = async () => {
    if (backupInProgress) {
        console.warn('[YEDEK] Önceki yedek hâlâ devam ediyor, bu çalışma atlandı.');
        return;
    }
    backupInProgress = true;
    try {
        const backupSetting = await Setting.findOne({ where: { key: 'cloudBackupPath' } });
        const defaultYedekDir = path.join(__dirname, 'yedek');
        let targetDir = defaultYedekDir;

        if (backupSetting && backupSetting.value) {
            const resolved = path.resolve(backupSetting.value);
            if (isUnsafeBackupPath(resolved)) {
                console.error('[OTOMATIK YEDEK] Güvenlik hatası: Yedekleme yolu public/uploads altında olamaz, varsayılan dizin kullanılacak:', backupSetting.value);
            } else if (path.isAbsolute(resolved)) {
                targetDir = resolved;
            } else {
                console.error('[OTOMATIK YEDEK] Geçersiz hedef dizin (mutlak yol olmalı):', backupSetting.value);
            }
        }

        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }

        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const backupPath = path.join(targetDir, `auto_backup_${timestamp}.sql`);

        if (!backupPath.startsWith(targetDir + path.sep)) {
            console.error('[OTOMATIK YEDEK] Hedef yol sınır dışı:', backupPath);
            return;
        }

        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'AdisyonGucluSifre2026' };
        await runPgDump([
            '-h', process.env.DB_HOST || '127.0.0.1',
            '-p', String(process.env.DB_PORT || 5432),
            '-U', process.env.DB_USER || 'postgres',
            '-d', process.env.DB_NAME || 'adisyon_veritabani',
            '-f', backupPath,
            '--no-password'
        ], env);
        console.log('[OTOMATIK YEDEK] Yedek başarıyla alındı:', backupPath);
        await cleanOldBackups(targetDir, '.sql');
    } catch (err) {
        console.error('[OTOMATIK YEDEK HATASI]:', err.message);
    } finally {
        backupInProgress = false;
    }
};

const cleanOldBackups = async (dir, ext = '.sql') => {
    try {
        if (!fs.existsSync(dir)) return;
        
        const files = await fs.promises.readdir(dir);
        // Sadece sistemin kendi oluşturduğu yedek dosyalarını temizle
        const backupFiles = files.filter(f =>
            f.endsWith(ext) && (f.startsWith('backup_') || f.startsWith('auto_backup_') || f.startsWith('adisyon_yedek_'))
        );
        
        const fileStats = await Promise.all(backupFiles.map(async file => {
            const filePath = path.join(dir, file);
            const stat = await fs.promises.stat(filePath);
            return { filePath, mtime: stat.mtimeMs, file };
        }));

        fileStats.sort((a, b) => b.mtime - a.mtime);
        const filesToDelete = fileStats.slice(5);

        for (const fToDel of filesToDelete) {
            await fs.promises.unlink(fToDel.filePath);
            console.log('Eski yedek silindi (kota aşıldı):', fToDel.file);
        }
    } catch (err) {
        console.error('Yedek temizleme hatası:', err);
    }
};

// OTOMATİK YEDEKLEME ZAMANLAYICISI (6 saatte bir çalışır — Pi 5 SD kart ömrünü korur)
setInterval(performBackup, 6 * 60 * 60 * 1000);

// Modüler Route Kaydı (Kurye & Kasiyer-Kurye)
registerCourierRoutes(app, {
    sequelize, Op, Order, OrderItem, Table, User, Customer, Transaction, Expense, CourierTransaction,
    productLiteInclude, authorizeRoles, emitUpdate, emptyOrDestroyTable,
    toFiniteAmount, getCourierOrderCashPos, paymentLocks, courierResetLocks,
});

// Veritabanını Başlat
initDB().then(async () => {
    // START: Başlangıç Lisans Doğrulaması (Cihaz kitlemeli ve Offline destekli)
    startLicenseCheckInterval(io);
    // END: Başlangıç Lisans Doğrulaması

    // Statik Uploads Klasörü (Kalıcı Dosyalar için)
    app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
        setHeaders: (res) => {
            // Upload isimleri yeni dosyada değiştiği için tekrar indirmeleri azalt.
            res.set('Cache-Control', 'public, max-age=86400');
        }
    }));

    // Statik dosya serving (Production için)
    app.use(express.static(path.join(__dirname, 'public'), {
        setHeaders: (res, filePath) => {
            // Vite hash'li dosyalar içerik değişince isim değiştirir.
            if (filePath.includes(`${path.sep}assets${path.sep}`)) {
                res.set('Cache-Control', 'public, max-age=31536000, immutable');
            } else {
                // index.html ve hash'siz dosyalar deploy sonrası hemen güncellenmeli.
                res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
            }
        }
    }));



    // MUTFAK API
    app.get('/api/kitchen/orders', authorizeRoles('admin', 'kitchen', 'cashier'), async (req, res) => {
        try {

            const orders = await Order.findAll({
                where: { status: ['pending', 'ready'] },
                include: [
                    { model: Table },
                    { model: OrderItem, include: [productWithCategoryLiteInclude] }
                ],
                order: [
                    ['createdAt', 'DESC'],
                    [OrderItem, 'createdAt', 'ASC']
                ]
            });
            const filteredOrders = orders
                .map(o => {
                    const plain = o.toJSON();
                    plain.OrderItems = (plain.OrderItems || []).filter(
                        it => !(it.Product && (it.Product.unit === 'ekstra' || it.Product.name === 'Kısmi Tahsilat'))
                    );
                    return plain;
                })
                .filter(o => o.OrderItems.length > 0);
            res.json(filteredOrders);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });

    // Kasiyer + Garson "+ Ekstra" Özel Ürün Girişi (Mutfağa ve stoğa dokunmaz; alış maliyeti varsa Expense yazar)
    app.post('/api/orders/add-extra', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), async (req, res) => {
        try {
            const tableId = Number(req.body?.tableId);
            const cleanName = String(req.body?.name || '').trim().slice(0, 120);
            const qty = parseInt(req.body?.quantity, 10) || 1;
            const salePrice = Number(req.body?.price);
            const costPrice = req.body?.costPrice !== undefined && req.body?.costPrice !== '' && req.body?.costPrice !== null
                ? Number(req.body.costPrice)
                : 0;

            if (!Number.isInteger(tableId) || tableId <= 0) {
                return res.status(400).json({ error: 'Geçerli bir masa seçilmelidir.' });
            }
            if (!cleanName) {
                return res.status(400).json({ error: 'Ürün adı boş olamaz.' });
            }
            if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
                return res.status(400).json({ error: 'Adet 1 ile 999 arasında tam sayı olmalıdır.' });
            }
            if (!Number.isFinite(salePrice) || salePrice < 0) {
                return res.status(400).json({ error: 'Satış fiyatı geçerli bir sayı olmalıdır.' });
            }
            if (!Number.isFinite(costPrice) || costPrice < 0) {
                return res.status(400).json({ error: 'Alış maliyeti geçerli bir sayı olmalıdır.' });
            }

            const result = await sequelize.transaction(async (transaction) => {
                const lockedTable = await Table.findByPk(tableId, { transaction, lock: transaction.LOCK.UPDATE });
                if (!lockedTable) return { error: 'Masa bulunamadı.', status: 404 };

                let order = await Order.findOne({
                    where: { TableId: lockedTable.id, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
                    transaction,
                    lock: transaction.LOCK.UPDATE
                });

                if (!order) {
                    let validUserId = null;
                    if (req.user?.id) {
                        const u = await User.findByPk(req.user.id, { transaction });
                        if (u) validUserId = u.id;
                    }
                    order = await Order.create({
                        TableId: lockedTable.id,
                        status: 'served',
                        UserId: validUserId,
                        isSeenByWaiter: true,
                        isSeenByCashier: true,
                        isSeenByKitchen: true
                    }, { transaction });
                }

                if (['paid', 'cancelled', 'completed'].includes(order.status)) {
                    return { error: 'Kapatılmış veya iptal edilmiş siparişe ekstra eklenemez.', status: 400 };
                }

                let [sysCat] = await Category.findOrCreate({
                    where: { name: 'Sistem' },
                    defaults: { name: 'Sistem', sortOrder: 9999 },
                    transaction
                });

                let extraProd = await Product.findOne({
                    where: { name: cleanName, CategoryId: sysCat.id, unit: 'ekstra' },
                    transaction
                });
                if (!extraProd) {
                    extraProd = await Product.create({
                        name: cleanName,
                        price: salePrice,
                        costPrice: costPrice,
                        stock: 0,
                        unit: 'ekstra',
                        CategoryId: sysCat.id,
                        sortOrder: 9999
                    }, { transaction });
                } else {
                    await extraProd.update({ price: salePrice, costPrice: costPrice }, { transaction });
                }

                const createdItem = await OrderItem.create({
                    OrderId: order.id,
                    ProductId: extraProd.id,
                    quantity: qty,
                    price: salePrice,
                    preparedQuantity: qty,
                    deliveredQuantity: qty,
                    isWaste: false
                }, { transaction });

                const [sumRow] = await sequelize.query(
                    'SELECT COALESCE(SUM(price * quantity), 0) AS total FROM "OrderItems" WHERE "OrderId" = :orderId',
                    { replacements: { orderId: order.id }, type: sequelize.QueryTypes.SELECT, transaction }
                );
                const newTotal = parseFloat(sumRow?.total) || 0;
                await order.update({ totalAmount: newTotal }, { transaction });

                if (lockedTable.status !== 'occupied') {
                    await lockedTable.update({ status: 'occupied' }, { transaction });
                }

                let expenseCreated = false;
                if (costPrice > 0) {
                    const expenseAmt = Number((costPrice * qty).toFixed(2));
                    const todayISO = new Date().toISOString().slice(0, 10);
                    await Expense.create({
                        description: `Ekstra Alış: ${cleanName} (${qty}x) [${lockedTable.name}]`,
                        amount: expenseAmt,
                        category: 'Ekstra Alış',
                        date: todayISO
                    }, { transaction });
                    expenseCreated = true;
                }

                return { success: true, orderId: order.id, item: createdItem, totalAmount: newTotal, expenseCreated };
            });

            if (result.error) {
                return res.status(result.status || 400).json({ error: result.error });
            }

            if (typeof emitUpdate === 'function') emitUpdate();
            res.json(result);
        } catch (error) {
            console.error('[add-extra] error:', error);
            res.status(500).json({ error: error.message });
        }
    });

    // Mutfak Geçmişi (Son 24 saat)
    app.get('/api/kitchen/completed', authorizeRoles('admin', 'kitchen', 'cashier'), async (req, res) => {
        try {

            const yesterday = new Date(new Date() - 24 * 60 * 60 * 1000);

            const orders = await Order.findAll({
                where: {
                    status: ['served', 'completed'],
                    updatedAt: { [Op.gte]: yesterday }
                },
                include: [
                    { model: Table },
                    { model: OrderItem, include: [productWithCategoryLiteInclude] }
                ],
                order: [
                    ['updatedAt', 'DESC'],
                    [OrderItem, 'createdAt', 'ASC']
                ],
                limit: 50
            });
            res.json(orders);
        } catch (error) {
            res.status(500).json({ error: error.message });
        }
    });


    // --- TERAZİ API ---
    app.post('/api/scale/connect', authorizeRoles('admin'), (req, res) => {
        const { path } = req.body; // e.g., "COM3"
        scaleService.connect(path);
        res.json({ success: true, message: 'Connecting...' });
    });

    app.post('/api/scale/simulate', authorizeRoles('admin', 'cashier', 'waiter', 'courier'), (req, res) => {
        const { enable } = req.body;
        scaleService.toggleSimulation(enable);
        res.json({ success: true, mode: enable ? 'simulation' : 'stopped' });
    });

    // Tüm diğer istekleri index.html'e yönlendir (Client-side routing için) - EN SONDA OLMALI
    app.get(/(.*)/, (req, res) => {
        res.sendFile(path.join(__dirname, 'public/index.html'));
    });

    const serverPort = process.env.PORT || 3000;
    server.listen(serverPort, () => {
        console.log(`Server API is running on port ${serverPort}`);
        // Eşitleme (Sync) Servisini Başlat (Örn: Her 2 Dakikada Bir)
        syncService.startAutoSync(2 * 60 * 1000);
    });
    // İlk açılışta yedek al (5 saniye sonra al ki DB init bitsin; periyodik yedek yukarıdaki tekil zamanlayıcı ile çalışır)
    setTimeout(performBackup, 5000);

    // Tutarsız masa durumlarını periyodik temizle (GET /api/tables artık bunu yapmıyor)
    let cleanupInProgress = false;
    const runStaleTableCleanup = async () => {
        if (cleanupInProgress) return;
        cleanupInProgress = true;
        try {
            await cleanupStaleOccupiedTables();
        } finally {
            cleanupInProgress = false;
        }
    };
    setTimeout(runStaleTableCleanup, 15000);
    setInterval(runStaleTableCleanup, 60 * 1000);
}).catch(err => {
    console.error('SERVER BASLATILAMADI:', err);
    process.exit(1);
});
