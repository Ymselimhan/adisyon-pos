import React, { createContext, useContext, useState, useEffect } from 'react';
import { authFetch } from '../utils/authFetch';

const SettingsContext = createContext();

export function SettingsProvider({ children }) {
    const [settings, setSettings] = useState({
        shopName: localStorage.getItem('cachedShopName') || 'LOKANTA',
        shopLogo: localStorage.getItem('cachedShopLogo') || '/logo.png',
        allowTakeaway: true,
        allowGelAl: true,
        receiptFooter: 'Afiyet Olsun!\nBizi tercih ettiğiniz için teşekkürler.',
        cloudBackupPath: '',
        allowRevenueReset: false,
        enableExperimental: false,
        roundingRule: '5.00',
        shopType: null,
        tableHourlyRate: '0',
        enableTableFee: false,
        syncRole: 'branch',
        syncServerUrl: '',
        syncBranchId: '',
        syncSecret: '',
        syncAutoEnabled: false,
        syncLastStatus: 'idle',
        syncLastMessage: '',
        syncLastRunAt: '',
        syncLastSuccessAt: '',
        syncLastPullStatus: 'idle',
        syncLastPullMessage: '',
        syncLastPullAt: '',
        enableStockTracking: true,
        receiptPosition: 'left',
        mergePaymentButtons: false,
        splitButtonLabel: 'parcali',
        lisansOnaylandi: false,
        showSaveButton: false,
        showLoginQR: true,
        enableCashierKitchenPanel: false,
        showStatusButtons: true,
        allowQrOrdering: true,
        kitchenSoundEnabled: true,
        kitchenUrgentMinutes: 15,
        allowExtraItem: true,
        autoGreenPackageOnServed: true,
        offlineLicenseWarning: false,
        tableZones: ['Salon']
    });
    const [loading, setLoading] = useState(true);

    const fetchSettings = async () => {
        try {
            const res = await authFetch('/api/settings');
            const data = await res.json();
            if (data.shopName) {
                // Cache logo and name to prevent UI flashing on reload (QuotaExceededError korumalı)
                try {
                    if (data.shopLogo && data.shopLogo.length < 500_000) {
                        localStorage.setItem('cachedShopLogo', data.shopLogo);
                    } else if (data.shopLogo) {
                        localStorage.removeItem('cachedShopLogo');
                    }
                    localStorage.setItem('cachedShopName', data.shopName);
                } catch (storageErr) {
                    console.warn('localStorage önbellek sınırı aşıldı:', storageErr.message);
                }
                
                setSettings({
                    shopName: data.shopName,
                    shopLogo: data.shopLogo || '/logo.png',
                    allowTakeaway: String(data.allowTakeaway).toLowerCase() === 'true',
                    allowGelAl: String(data.allowGelAl).toLowerCase() === 'true',
                    receiptFooter: data.receiptFooter || 'Afiyet Olsun!\nBizi tercih ettiğiniz için teşekkürler.',
                    cloudBackupPath: data.cloudBackupPath || '',
                    allowRevenueReset: data.allowRevenueReset === 'true',
                    enableExperimental: data.enableExperimental === 'true',
                    roundingRule: data.roundingRule || '5.00',
                    shopType: data.shopType || null,
                    tableHourlyRate: data.tableHourlyRate || '0',
                    enableTableFee: String(data.enableTableFee).toLowerCase() === 'true',
                    syncRole: data.syncRole || 'branch',
                    syncServerUrl: data.syncServerUrl || '',
                    syncBranchId: data.syncBranchId || '',
                    syncSecret: data.syncSecret || '',
                    syncAutoEnabled: data.syncAutoEnabled === 'true',
                    syncLastStatus: data.syncLastStatus || 'idle',
                    syncLastMessage: data.syncLastMessage || '',
                    syncLastRunAt: data.syncLastRunAt || '',
                    syncLastSuccessAt: data.syncLastSuccessAt || '',
                    syncLastPullStatus: data.syncLastPullStatus || 'idle',
                    syncLastPullMessage: data.syncLastPullMessage || '',
                    syncLastPullAt: data.syncLastPullAt || '',
                    enableStockTracking: data.enableStockTracking === undefined ? true : String(data.enableStockTracking).toLowerCase() === 'true',
                    receiptPosition: data.receiptPosition || 'left',
                    mergePaymentButtons: String(data.mergePaymentButtons).toLowerCase() === 'true',
                    splitButtonLabel: data.splitButtonLabel || 'parcali',
                    lisansOnaylandi: String(data.lisansOnaylandi).toLowerCase() === 'true',
                    showSaveButton: String(data.showSaveButton).toLowerCase() === 'true',
                    showLoginQR: data.showLoginQR === undefined ? true : String(data.showLoginQR).toLowerCase() === 'true',
                    enableCashierKitchenPanel: String(data.enableCashierKitchenPanel).toLowerCase() === 'true',
                    showStatusButtons: data.showStatusButtons === undefined ? true : String(data.showStatusButtons).toLowerCase() === 'true',
                    allowQrOrdering: data.allowQrOrdering === undefined ? true : String(data.allowQrOrdering).toLowerCase() === 'true',
                    kitchenSoundEnabled: data.kitchenSoundEnabled === undefined ? true : String(data.kitchenSoundEnabled).toLowerCase() === 'true',
                    kitchenUrgentMinutes: Number(data.kitchenUrgentMinutes) > 0 ? Number(data.kitchenUrgentMinutes) : 15,
                    allowExtraItem: data.allowExtraItem === undefined ? true : String(data.allowExtraItem).toLowerCase() === 'true',
                    autoGreenPackageOnServed: data.autoGreenPackageOnServed === undefined ? true : String(data.autoGreenPackageOnServed).toLowerCase() === 'true',
                    offlineLicenseWarning: String(data.offlineLicenseWarning).toLowerCase() === 'true',
                    tableZones: (() => {
                        if (!data.tableZones) return ['Salon'];
                        if (Array.isArray(data.tableZones)) return data.tableZones;
                        try { return JSON.parse(data.tableZones); } catch(e) { return ['Salon']; }
                    })(),
                    phoneLandline: data.phoneLandline || '',
                    phoneMobile: data.phoneMobile || '',
                    googleMapsUrl: data.googleMapsUrl || '',
                    googleMenuPairings: data.googleMenuPairings || ''
                });
            }
        } catch (error) {
            console.error('Ayarlar yüklenemedi:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchSettings();
    }, []);

    // Dinamik Başlık ve İkon Güncelleme
    useEffect(() => {
        if (settings.shopName) {
            document.title = `${settings.shopName} - Adisyon POS`;
        }
        
        const logoUrl = settings.shopLogo || '/logo.png';
        const faviconLink = document.querySelector("link[rel~='icon']");
        const appleIconLink = document.querySelector("link[rel~='apple-touch-icon']");
        
        if (faviconLink) faviconLink.href = logoUrl;
        if (appleIconLink) appleIconLink.href = logoUrl;
    }, [settings.shopName, settings.shopLogo]);

    const updateShopName = async (newName) => {
        await authFetch('/api/settings/update', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ key: 'shopName', value: newName })
        });
        await fetchSettings();
    };

    const updateToggle = async (key, value) => {
        await authFetch('/api/settings/update', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ key, value: String(value) })
        });
        await fetchSettings();
    };

    const uploadLogo = async (file) => {
        const formData = new FormData();
        formData.append('logo', file);

        const res = await authFetch('/api/settings/upload-logo', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: formData
        });
        const data = await res.json();
        if (data.success) {
            await fetchSettings();
            return { success: true };
        }

        return { success: false, error: data.error };
    };

    const updateBulkSettings = async (settingsObj) => {
        const res = await authFetch('/api/settings/update-bulk', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(settingsObj)
        });
        const data = await res.json();
        if (data.success) {
            await fetchSettings();
            return { success: true };
        }
        return { success: false, error: data.error };
    };

    return (
        <SettingsContext.Provider value={{ ...settings, loading, updateShopName, uploadLogo, updateToggle, updateBulkSettings, refreshSettings: fetchSettings }}>
            {children}
        </SettingsContext.Provider>
    );
}

export const useSettings = () => useContext(SettingsContext);
