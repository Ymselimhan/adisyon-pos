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
    CourierTransaction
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
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2[0-9]|3[0-1])\.\d+\.\d+|.*\.trycloudflare\.com)(:\d+)?$/.test(origin);
    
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

// Endpoint bazlı metin doğrulaması. Global payload mutasyonu yerine her
// endpoint yalnızca gerçekten düz metin beklediği alanları doğrular.
const validateTextFields = (fields) => (req, res, next) => {
    for (const field of fields) {
        const value = req.body?.[field];
        if (typeof value === 'string' && /<[^>]*>/.test(value)) {
            return res.status(400).json({ error: `${field} alanı HTML etiketi içeremez.` });
        }
    }
    next();
};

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

const createTableQrToken = (tableId) => crypto
    .createHmac('sha256', SECRET_KEY)
    .update(`table-qr:${tableId}`)
    .digest('hex');

const hasValidTableQrToken = (tableId, token) => {
    if (typeof token !== 'string') return false;
    const expected = createTableQrToken(tableId);
    const provided = Buffer.from(token, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    return provided.length === expectedBuffer.length && crypto.timingSafeEqual(provided, expectedBuffer);
};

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

const toFiniteAmount = (value) => {
    const amount = Number(value);
    return Number.isFinite(amount) ? amount : 0;
};

const getCourierOrderCashPos = (o) => {
    const net = Math.max(0, (parseFloat(o.totalAmount) || 0) - (parseFloat(o.discount) || 0));
    if (o.paymentMethod === 'cash') return { cash: net, pos: 0 };
    if (o.paymentMethod === 'pos' || o.paymentMethod === 'credit_card') return { cash: 0, pos: net };
    if (o.paymentMethod === 'split' && Array.isArray(o.payments)) {
        let cash = 0;
        let pos = 0;
        for (const p of o.payments) {
            const amt = toFiniteAmount(p?.amount);
            if (amt <= 0) continue;
            if (p?.method === 'cash') cash += amt;
            else if (p?.method === 'pos' || p?.method === 'credit_card') pos += amt;
        }
        return { cash, pos };
    }
    return { cash: 0, pos: 0 };
};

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
        offlineLicenseWarning: isTrue(settingsMap.offlineLicenseWarning),
        tableZones: settingsMap.tableZones,
        phoneLandline: settingsMap.phoneLandline || '',
        phoneMobile: settingsMap.phoneMobile || '',
        googleMapsUrl: settingsMap.googleMapsUrl || ''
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

// MASA API'leri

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

        // Hedef masada aktif sipariş var mı kontrol et (boş siparişleri dolu sayma)
        const targetOrder = await Order.findOne({
            where: { TableId: targetTableId, status: ['pending', 'ready', 'served', 'on_the_way', 'delivered'] },
            include: [{ model: OrderItem, attributes: ['id'] }]
        });
        if (targetOrder && ((targetOrder.OrderItems && targetOrder.OrderItems.length > 0) || (parseFloat(targetOrder.totalAmount) || 0) > 0)) {
            return res.status(400).json({ error: 'Hedef masa dolu. Lutfen masa birlestirme islemini kullanin.' });
        }
        // Hedef masadaki boş siparişi temizle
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

// Rezervasyonu İptal Et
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



// Masa Birleştir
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

        // Kaynak sipariş kalemlerini teker teker işle (UniqueConstraint: OrderId+ProductId)
        const sourceItems = await OrderItem.findAll({ where: { OrderId: sourceOrder.id } });
        for (const srcItem of sourceItems) {
            // Hedef siparişte aynı ürün var mı?
            const existingItem = await OrderItem.findOne({
                where: { OrderId: targetOrder.id, ProductId: srcItem.ProductId }
            });
            if (existingItem) {
                // Miktarları ve mutfak hazırlık/teslim durumlarını topla, kaynağı sil
                await existingItem.update({
                    quantity: existingItem.quantity + srcItem.quantity,
                    preparedQuantity: (existingItem.preparedQuantity || 0) + (srcItem.preparedQuantity || 0),
                    deliveredQuantity: (existingItem.deliveredQuantity || 0) + (srcItem.deliveredQuantity || 0)
                });
                await srcItem.destroy();
            } else {
                // Hedefte yoksa direkt taşı
                await srcItem.update({ OrderId: targetOrder.id });
            }
        }

        // Hedef Sipariş Tutarını ve Mutfak Statüsünü Güncelle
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

        // Kaynak Siparişi Sil
        await sourceOrder.destroy();

        // Kaynak Masayı Boşa Çıkar
        await emptyOrDestroyTable(sourceTableId);

        emitUpdate();
        res.json({ success: true });
    } catch (error) {
        console.error('[merge] Hata:', error.message);
        res.status(500).json({ error: error.message });
    }
});

// KULLANICI API'leri

// MÜŞTERİ (VERESİYE) API'leri

// Müşterileri Listele (Bakiyeleriyle Birlikte)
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

// Müşteri Ekle
app.post('/api/customers', authorizeRoles('admin', 'cashier', 'courier'), validateTextFields(['name', 'phone', 'note']), async (req, res) => {
    try {
        const { name, phone, note, initialBalance } = req.body;
        const startBalance = (initialBalance && parseFloat(initialBalance) > 0) ? parseFloat(initialBalance) : 0;

        const customer = await Customer.create({ name, phone, note, balance: startBalance });

        // Eğer devir bakiyesi varsa işlem olarak ekle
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

// Müşteri Detayı (Sadece Müşteri Bilgileri)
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

// Müşteri İşlemleri (Transactions) - Sayfalı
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

// Müşteri Siparişleri (Orders) - Sayfalı
app.get('/api/customers/:id/orders', authorizeRoles('admin', 'cashier'), async (req, res) => {
    const { id } = req.params;
    const { page, limit, offset } = parsePageParams(req.query);

    try {
        const { count, rows } = await Order.findAndCountAll({
            where: { CustomerId: id },
            include: [{ model: OrderItem, include: [productLiteInclude] }],
            order: [['createdAt', 'DESC']],
            distinct: true, // OrderItem'lar yüzünden count'un yanlış hesaplanmasını engeller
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

// İşlem Ekle (Tahsilat veya Manuel Borç) — S8: input validation
app.post('/api/transactions', authorizeRoles('admin', 'cashier'), validateTextFields(['description']), async (req, res) => {
    const { customerId, type, amount, description, paymentMethod } = req.body;

    // S8: Tip kontrolü — sadece izin verilen değerler
    if (!['debt', 'payment'].includes(type)) {
        return res.status(400).json({ error: 'Geçersiz işlem tipi. "debt" veya "payment" olmalı.' });
    }

    // S8: Tutar kontrolü — pozitif, sonlu sayı zorunlu
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || !isFinite(parsedAmount) || parsedAmount <= 0) {
        return res.status(400).json({ error: 'Geçersiz tutar. Pozitif bir sayı girilmeli.' });
    }

    // S8: Makul üst sınır (tek işlemde 1 milyon TL üzeri muhtemelen hata)
    if (parsedAmount > 1_000_000) {
        return res.status(400).json({ error: 'Tutar çok yüksek (max 1.000.000).' });
    }

    // S8: customerId zorunlu
    if (!customerId) {
        return res.status(400).json({ error: 'Müşteri ID zorunludur.' });
    }

    // S8: description uzunluk sınırı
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

            // OPTIMIZASYON: İşlem eklendiğinde müşterinin bakiyesini güncelleyelim. (debt = arttırır, payment = azaltır)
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


// Müşteri Güncelle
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

// Müşteri Sil
app.delete('/api/customers/:id', authorizeRoles('admin', 'cashier'), async (req, res) => {
    const { id } = req.params;
    try {

        // Önce işlemleri sil (Opsiyonel: Eğer cascade yoksa manuel temizlik)
        await Transaction.destroy({ where: { CustomerId: id } });

        // Müşteriyi sil
        await Customer.destroy({ where: { id } });

        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// GİDER (MASRAF) API'leri

// Giderleri Listele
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

// Gider Ekle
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

// Gider Sil
app.delete('/api/expenses/:id', authorizeRoles('admin', 'cashier'), async (req, res) => {
    const { id } = req.params;
    try {
        await Expense.destroy({ where: { id } });
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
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

        const [stockEnabled, roundingRule] = await Promise.all([
            getSettingValue('enableStockTracking').then(
                value => value === undefined ? true : value === 'true'
            ),
            getSettingValue('roundingRule').then(value => value || '5.00')
        ]);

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
                if (!['cash', 'pos', 'credit_card', 'veresiye'].includes(payment?.method)) {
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
    if (!['cash', 'pos', 'credit_card', 'credit', 'veresiye'].includes(paymentMethod)) {
        return res.status(400).json({ error: 'Ürün bazlı ödemede yalnızca nakit, POS veya veresiye kullanılabilir.' });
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

        // 2. Yeni "Ödenmiş" Sipariş Oluştur (Aynı masaya bağlı ama paid)
        const paidOrder = await Order.create({
            TableId: sourceOrder.TableId,
            CourierId: isCourier ? sourceOrder.CourierId : null,
            status: 'paid',
            paymentMethod: isCredit ? 'veresiye' : paymentMethod, // 'cash', 'pos', 'veresiye'
            CustomerId: isCredit ? customerId : null,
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
            SELECT
                COALESCE(SUM(CASE WHEN o.status = 'paid'
                    THEN GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)
                    ELSE 0 END), 0) AS "totalRevenue",
                COALESCE(SUM(CASE WHEN o.status = 'paid'
                    AND LOWER(COALESCE(t.name, '')) NOT LIKE 'paket%'
                    AND LOWER(COALESCE(t.name, '')) NOT LIKE 'gel-al%'
                    AND LOWER(COALESCE(t.name, '')) NOT LIKE 'gel al%'
                    THEN GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)
                    ELSE 0 END), 0) AS "hallRevenue",
                COALESCE(SUM(CASE WHEN o.status = 'paid'
                    AND LOWER(COALESCE(t.name, '')) LIKE 'paket%'
                    THEN GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)
                    ELSE 0 END), 0) AS "takeawayRevenue",
                COALESCE(SUM(CASE WHEN o.status = 'paid'
                    AND (LOWER(COALESCE(t.name, '')) LIKE 'gel-al%'
                         OR LOWER(COALESCE(t.name, '')) LIKE 'gel al%')
                    THEN GREATEST(COALESCE(o."totalAmount", 0) - COALESCE(o.discount, 0), 0)
                    ELSE 0 END), 0) AS "gelAlRevenue"
            FROM "Orders" o
            LEFT JOIN "Tables" t ON t.id = o."TableId"
            WHERE o.status IN ('paid', 'cancelled')
              AND o."updatedAt" BETWEEN :start AND :end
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
        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'adisyon_dev_password' };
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

        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'adisyon_dev_password' };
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
        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'adisyon_dev_password' };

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
        const settings = req.body || {};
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

        const env = { ...process.env, PGPASSWORD: process.env.DB_PASS || 'adisyon_dev_password' };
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
                res.set('Cache-Control', 'no-cache');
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
