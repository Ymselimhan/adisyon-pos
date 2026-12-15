const { machineIdSync } = require('node-machine-id');
const crypto = require('crypto');
const axios = require('axios');
const { Setting } = require('./database');

// Lisans durumunu global olarak tutuyoruz ki middleware'ler erisebilsin
// Acik kaynak / self-hosted kurulumda LISANS_API_URL tanimli degilse lisans kontrolu otomatik gecerli kabul edilir.
global.LISANS_DURUMU = 'GECERLI'; // KONTROL_EDILIYOR, GECERLI, GECERSIZ, SURESI_DOLDU, LISANS_YOK
global.LISANS_HATA = '';

const LISANS_APIS = process.env.LISANS_API_URL
    ? process.env.LISANS_API_URL.split(',').map((u) => u.trim()).filter(Boolean)
    : [];
const SECRET = process.env.SECRET_KEY || 'default_secret';

// Veriyi kurcalanmaya karsi imzala (Offline guvenligi icin)
function signData(data) {
    return crypto.createHmac('sha256', SECRET).update(data).digest('hex');
}

// Cihaz parmak izini al (ilk calismada generate eder ve donanim degismedikce ayni kalir)
function getCihazID() {
    if (global.CIHAZ_ID) return global.CIHAZ_ID;
    try {
        return machineIdSync();
    } catch (error) {
        console.error('Cihaz ID alinamadi:', error);
        return 'UNKNOWN-DEVICE';
    }
}

// Veritabanindan ayar oku
async function getSetting(key) {
    const s = await Setting.findOne({ where: { key } });
    return s ? s.value : null;
}

// Veritabanina ayar yaz
async function setSetting(key, value) {
    const s = await Setting.findOne({ where: { key } });
    if (s) {
        s.value = value;
        await s.save();
    } else {
        await Setting.create({ key, value });
    }
}

// Lisansi dogrula (Hem lokal cache hem de uzak sunucu uzerinden)
async function verifyLicense() {
    if (!global.CIHAZ_ID) {
        let savedCihazID = await getSetting('cihazID');
        if (!savedCihazID) {
            try { savedCihazID = machineIdSync(); } catch (e) { savedCihazID = 'UNKNOWN-DEVICE'; }
            await setSetting('cihazID', savedCihazID);
        }
        global.CIHAZ_ID = savedCihazID;
    }
    const cihazID = global.CIHAZ_ID;
    
    // Harici lisans sunucusu (LISANS_API_URL) tanimli degilse self-hosted / acik kaynak modunda calis
    if (LISANS_APIS.length === 0) {
        global.LISANS_DURUMU = 'GECERLI';
        global.LISANS_HATA = '';
        return;
    }

    // .env dosyasindan veya DB'den lisans anahtarini al
    let licenseKey = process.env.LISANS_KEY || await getSetting('licenseKey') || await getSetting('lisansKey');

    if (!licenseKey) {
        global.LISANS_DURUMU = 'LISANS_YOK';
        global.LISANS_HATA = 'Lisans anahtari bulunamadi.';
        return;
    }

    // Eger .env'den okunduysa ama DB'de yoksa, DB'ye kaydet (ilk kurulum)
    await setSetting('licenseKey', licenseKey);
    await setSetting('lisansKey', licenseKey);

    try {
        // Uzak sunucuya dogrulamaya git (once .com, ulasilamazsa .com.tr yedek)
        let response = null;
        let lastError = null;
        for (const apiUrl of LISANS_APIS) {
            try {
                response = await axios.post(apiUrl, {
                    key: licenseKey,
                    cihazID: cihazID
                }, { timeout: 7000 });
                break;
            } catch (err) {
                if (err.response && err.response.status >= 400 && err.response.status < 500) {
                    throw err; // Sunucu acikca reddetti (403 vb.), yedek deneme
                }
                lastError = err;
            }
        }
        if (!response) throw lastError || new Error('Lisans sunucusuna ulasilamadi');

        const data = response.data;

        if (data.success) {
            global.LISANS_DURUMU = 'GECERLI';
            global.LISANS_HATA = '';
            
            // Offline calisma icin bitis tarihini imzala ve kaydet
            const bitis = data.lisans.bitis || 'SINIRSIZ';
            await setSetting('licenseExpiry', bitis);
            await setSetting('licenseSignature', signData(bitis));
            
            console.log(`[LISANS] Dogrulama basarili. Bitis: ${bitis}`);
        } else {
            // Sunucu red cevabi verdi (Iptal edilmis, baska cihazin, suresi dolmus vs)
            global.LISANS_DURUMU = 'GECERSIZ';
            global.LISANS_HATA = data.hata || 'Lisans dogrulanamadi.';
            
            // Lokal cache'i temizle (boylece offline'da da acilmaz)
            await setSetting('licenseExpiry', '');
            await setSetting('licenseSignature', '');
            
            console.warn(`[LISANS RED] ${global.LISANS_HATA}`);
        }
    } catch (error) {
        // Eger sunucu yanit verdiyse (or. 403 Forbidden - lisans iptal) offline mode'a gecmemeli
        if (error.response && error.response.status >= 400 && error.response.status < 500) {
            global.LISANS_DURUMU = 'GECERSIZ';
            global.LISANS_HATA = error.response.data?.hata || 'Lisans dogrulanamadi veya iptal edilmis.';
            
            await setSetting('licenseExpiry', '');
            await setSetting('licenseSignature', '');
            
            console.warn(`[LISANS RED] ${global.LISANS_HATA}`);
            return;
        }

        // INTERNET KESIK VEYA SUNUCU KAPALI (500 hatalari vs dahil)
        console.warn(`[LISANS OFFLINE] Lisans sunucusuna ulasilamadi (${error.message}). Lokal cache kontrol ediliyor...`);
        
        const expiry = await getSetting('licenseExpiry');
        const signature = await getSetting('licenseSignature');
        
        if (expiry && signature && signData(expiry) === signature) {
            if (expiry === 'SINIRSIZ') {
                global.LISANS_DURUMU = 'GECERLI';
                console.log('[LISANS OFFLINE] Lokal dogrulama (Sinirsiz) basarili.');
            } else {
                const bitisTarihi = new Date(expiry);
                const simdi = new Date();
                if (bitisTarihi > simdi) {
                    global.LISANS_DURUMU = 'GECERLI';
                    console.log(`[LISANS OFFLINE] Lokal dogrulama basarili. Bitis: ${expiry}`);
                } else {
                    global.LISANS_DURUMU = 'SURESI_DOLDU';
                    global.LISANS_HATA = 'Lisans suresi dolmus. Lutfen yenileyin ve internete baglanin.';
                    console.warn('[LISANS OFFLINE] Sure dolmus.');
                }
            }
        } else {
            // Cache yok veya bozuk (kurcalanmis)
            global.LISANS_DURUMU = 'GECERSIZ';
            global.LISANS_HATA = 'Cevrimdisi lisans dogrulanamadi. Internete baglanin.';
            console.warn('[LISANS OFFLINE] Gecerli bir cache bulunamadi.');
        }
    }
}

// Background worker: Her 10 dakikada bir dogrula
function startLicenseCheckInterval(io) {
    // Ilk dogrulama (Veritabani baglantisi hazir olmali)
    verifyLicense().then(() => {
        // Eger lisans gecerliyse clientlara haber ver
        if (io) io.emit('licenseStatus', { status: global.LISANS_DURUMU, message: global.LISANS_HATA });
    });

    setInterval(async () => {
        const eskiDurum = global.LISANS_DURUMU;
        await verifyLicense();
        
        // Eger durum gecerliden gecersize donduyse socket ile haberdar et (canli kilitleme)
        if (eskiDurum === 'GECERLI' && global.LISANS_DURUMU !== 'GECERLI') {
            if (io) {
                io.emit('licenseLocked', { hata: global.LISANS_HATA });
                io.emit('licenseStatus', { status: global.LISANS_DURUMU, message: global.LISANS_HATA });
            }
        }
    }, 10 * 60 * 1000); // 10 Dakika
}

// Disaridan lisans key guncellemek icin
async function updateLicenseKey(newKey) {
    await setSetting('licenseKey', newKey);
    await setSetting('lisansKey', newKey);
    process.env.LISANS_KEY = newKey; // Ram'de de guncelle
    await verifyLicense();
    return { status: global.LISANS_DURUMU, message: global.LISANS_HATA };
}

module.exports = {
    startLicenseCheckInterval,
    updateLicenseKey,
    getCihazID
};
