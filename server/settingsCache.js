/**
 * Ayarlar için bellek içi önbellek (TTL). Sık okunan key'lerde DB yükünü azaltır.
 * Ayar yazıldığında invalidateSettingsCache() çağrılmalıdır.
 *
 * ⚠️  MULTI-WORKER UYARISI
 * Bu cache process-local'dır. PM2 cluster mode veya birden fazla worker
 * kullanılmamalıdır — her worker ayrı cache tutar ve invalidation diğerlerine
 * yansımaz. Deployment için ecosystem.config.js'deki instances:1 ayarına bakın.
 */

const TTL_MS = 60 * 1000;

let map = null;
let loadedAt = 0;

function getSettingModel() {
    return require('./database').Setting;
}

async function loadAll() {
    const Setting = getSettingModel();
    const rows = await Setting.findAll();
    const out = {};
    for (const r of rows) {
        out[r.key] = r.value;
    }
    return out;
}

async function getSettingsMap(forceReload = false) {
    const now = Date.now();
    if (!forceReload && map && now - loadedAt < TTL_MS) {
        return map;
    }
    map = await loadAll();
    loadedAt = now;
    return map;
}

function invalidateSettingsCache() {
    map = null;
    loadedAt = 0;
}

/** Tek bir ayar değeri (cache üzerinden) */
async function getSettingValue(key, defaultValue = undefined) {
    const m = await getSettingsMap();
    return m[key] !== undefined ? m[key] : defaultValue;
}

module.exports = {
    getSettingsMap,
    invalidateSettingsCache,
    getSettingValue
};
