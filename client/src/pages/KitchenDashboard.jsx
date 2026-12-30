import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useSettings } from '../contexts/SettingsContext';
import { useSocket } from '../contexts/SocketContext';
import { useTheme } from '../contexts/ThemeContext';
import ConfirmationModal from '../components/ConfirmationModal';
import { authFetch } from '../utils/authFetch';
import LanguageSelector from '../components/LanguageSelector';

export default function KitchenDashboard({ isEmbedded = false }) {
    const [orders, setOrders] = useState([]);
    const [historyOrders, setHistoryOrders] = useState([]);
    const [selectedCategories, setSelectedCategories] = useState([]);
    const [showHistory, setShowHistory] = useState(false);
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => { },
        onCancel: () => { },
        singleButton: false
    });
    const { t } = useLanguage();
    const { shopName, kitchenSoundEnabled, kitchenUrgentMinutes } = useSettings();
    const { socket, isConnected } = useSocket();
    const { theme, toggleTheme } = useTheme();
    const isDark = theme === 'dark';

    // Ses kontrolü için referans
    const prevOrdersRef = useRef(0);

    // Sipariş sayısı arttığında ses çal (Admin ayarından kapatılabilir)
    useEffect(() => {
        if (orders.length > prevOrdersRef.current) {
            if ((prevOrdersRef.current !== 0 || orders.length > 0) && kitchenSoundEnabled !== false) {
                playDing();
            }
        }
        prevOrdersRef.current = orders.length;
    }, [orders, kitchenSoundEnabled]);

    useEffect(() => {
        fetchOrders();
        const interval = !isConnected ? setInterval(fetchOrders, 60000) : null;
        if (socket) {
            socket.on('tablesUpdate', fetchOrders);
        }
        return () => {
            if (interval) clearInterval(interval);
            if (socket) {
                socket.off('tablesUpdate', fetchOrders);
            }
        };
    }, [socket, isConnected]);

    const markAsSeen = (orderId, e) => {
        if (e) { e.stopPropagation(); e.preventDefault(); }
        fetch(`/api/orders/${orderId}/mark-seen`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ role: 'kitchen' })
        }).catch(err => console.error(err));
    };

    const fetchOrders = () => {
        authFetch('/api/kitchen/orders')
            .then(res => res.json())
            .then(data => {
                const validOrders = Array.isArray(data) ? data.filter(o => o.OrderItems && o.OrderItems.length > 0) : [];
                const sortedOrders = validOrders.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
                setOrders(sortedOrders);
            })
            .catch(err => console.error('Kitchen fetch error:', err));
    };

    const fetchHistory = () => {
        authFetch('/api/kitchen/completed')
            .then(res => res.json())
            .then(data => setHistoryOrders(data))
            .catch(err => console.error('History fetch error:', err));
    };

    const playDing = () => {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(800, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(400, ctx.currentTime + 0.5);
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
            osc.start();
            osc.stop(ctx.currentTime + 0.5);
        } catch (error) {
            console.log('Audio error', error);
        }
    };

    const activeCategory = selectedCategories.length === 1 ? selectedCategories[0] : null;

    const markAsReady = (orderId) => {
        const catText = activeCategory ? `"${activeCategory}" kategorisindeki` : 'Tüm';
        setConfirmModal({
            isOpen: true,
            title: t('confirm') || 'Onay',
            message: `${catText} ürünlerin hazır olduğunu onaylıyor musunuz?`,
            onConfirm: () => {
                const payload = { status: 'ready' };
                if (activeCategory) payload.category = activeCategory;

                authFetch(`/api/orders/${orderId}/status`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                })
                    .then(res => res.json())
                    .then(() => {
                        fetchOrders();
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    });
            },
            singleButton: false
        });
    };

    const markAsDelivered = (orderId, isTakeaway = false) => {
        const catText = activeCategory ? `"${activeCategory}" kategorisindeki` : 'Siparişin';
        const actionText = isTakeaway ? 'kurye/pakete çıktığını' : 'masaya servis edildiğini (gittiğini)';
        setConfirmModal({
            isOpen: true,
            title: t('confirm') || 'Onay',
            message: `${catText} ürünlerin ${actionText} onaylıyor musunuz?`,
            onConfirm: () => {
                const payload = { status: 'served' };
                if (activeCategory) payload.category = activeCategory;

                authFetch(`/api/orders/${orderId}/status`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                })
                    .then(res => res.json())
                    .then(() => {
                        fetchOrders();
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    });
            },
            singleButton: false
        });
    };

    const handleUndo = (orderId) => {
        if (!confirm(t('undoPendingConfirm'))) return;
        const payload = { status: 'pending' };
        if (activeCategory) payload.category = activeCategory;
        authFetch(`/api/orders/${orderId}/status`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        })
            .then(res => res.json())
            .then(() => {
                fetchOrders();
                fetchHistory();
            });
    };

    const [tick, setTick] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setTick(t => t + 1), 30000);
        return () => clearInterval(timer);
    }, []);

    const getElapsedMinutes = (dateString) => {
        void tick;
        const start = new Date(dateString);
        const now = new Date();
        return Math.max(0, Math.floor((now - start) / 60000));
    };

    const allCategories = useMemo(() => {
        const categories = new Set();
        orders.forEach(o => {
            if (o.OrderItems) {
                o.OrderItems.forEach(item => {
                    const catName = item.Product?.Category?.name;
                    if (catName) categories.add(catName);
                });
            }
        });
        return Array.from(categories).sort();
    }, [orders]);

    const toggleCategory = (cat) => {
        if (selectedCategories.includes(cat) && selectedCategories.length === 1) {
            setSelectedCategories([]);
        } else {
            setSelectedCategories([cat]);
        }
    };

    const filteredOrders = useMemo(() => {
        return orders.map(order => {
            if (!order.OrderItems) return null;

            const filteredItems = order.OrderItems.reduce((acc, item) => {
                if (selectedCategories.length > 0) {
                    const catName = item.Product?.Category?.name;
                    if (!selectedCategories.includes(catName)) return acc;
                }

                const pQty = item.preparedQuantity || 0;
                const dQty = item.deliveredQuantity || 0;

                // Masaya/kuryeye zaten teslim edilmiş ürünleri mutfak ekranında gösterme
                if (dQty >= item.quantity) return acc;

                const isReady = pQty >= item.quantity;

                // Gösterilecek miktar:
                // Hazırsa masaya gitmeyi bekleyen adet (pQty - dQty)
                // Henüz hazır değilse pişirilmeyi bekleyen adet (quantity - pQty)
                const showQty = isReady ? (pQty - dQty) : (item.quantity - pQty);

                if (showQty <= 0) return acc;
                acc.push({ ...item, _isItemReady: isReady, _displayQuantity: showQty });
                return acc;
            }, []);

            if (filteredItems.length === 0) return null;

            // Filtrelenen bu kalemlerin hepsi hazırlandı mı?
            const allItemsReady = filteredItems.every(it => it._isItemReady);

            // Bekleyen kalemlerin eklenme/güncellenme zamanını baz al (sonradan eklenen ürünlerde 0 dk'dan başlar)
            const itemTimestamps = filteredItems
                .map(it => new Date(it.updatedAt || it.createdAt || order.updatedAt || order.createdAt).getTime())
                .filter(ts => Number.isFinite(ts));
            const effectiveTime = itemTimestamps.length > 0
                ? new Date(Math.min(...itemTimestamps)).toISOString()
                : (order.updatedAt || order.createdAt);

            return {
                ...order,
                OrderItems: filteredItems,
                _allItemsReady: allItemsReady,
                _effectiveTime: effectiveTime
            };
        }).filter(Boolean);
    }, [orders, selectedCategories]);

    // ─────────────────────────────────────────
    // RENDER
    // ─────────────────────────────────────────
    return (
        <div className="safe-area-page" style={{
            minHeight: isEmbedded ? 'auto' : '100vh',
            background: isDark ? '#131313' : '#f3f4f6',
            color: 'var(--text-main)',
            fontFamily: "'Inter', sans-serif",
            display: 'flex',
            flexDirection: 'column'
        }}>

            {/* ── Saray TopNav ── */}
            {!isEmbedded && (
                <nav className="saray-topbar">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <span className="material-symbols-outlined" style={{ color: '#f2ca50', fontSize: '28px' }}>restaurant</span>
                        <span style={{ fontWeight: 700, fontSize: '20px', color: '#f2ca50', letterSpacing: '-0.01em' }}>
                            {shopName || 'Saray Etli Pide'} — Mutfak
                        </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div>
                            <LanguageSelector />
                        </div>
                        <button onClick={toggleTheme} className="saray-btn-secondary" style={{ padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px', border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : '#d1d5db'}`, background: isDark ? 'rgba(255,255,255,0.05)' : '#ffffff', color: isDark ? '#ffffff' : '#374151' }} title="Tema Değiştir">
                            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{isDark ? 'light_mode' : 'dark_mode'}</span>
                        </button>
                        <button
                            onClick={() => { setShowHistory(true); fetchHistory(); }}
                            className="glass-panel"
                            style={{
                                display: 'flex', alignItems: 'center', gap: '8px',
                                padding: '8px 16px', borderRadius: '8px', cursor: 'pointer',
                                color: isDark ? 'var(--text-main)' : '#374151', fontSize: '14px', fontWeight: 600,
                                border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`
                            }}
                        >
                            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>history</span>
                            {t('historyOrCancel') || 'Geçmiş / İptal'}
                        </button>
                        <button
                            onClick={() => { localStorage.removeItem('token'); localStorage.removeItem('currentUser'); window.location.href = '/login'; }}
                            className="saray-btn-danger"
                            style={{ fontSize: '13px', padding: '7px 14px' }}
                        >
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>logout</span>
                            {t('logout') || 'Çıkış'}
                        </button>
                    </div>
                </nav>
            )}

            {/* Embedded header */}
            {isEmbedded && (
                <div style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    padding: '12px 16px',
                    borderBottom: `1px solid ${isDark ? 'rgba(77,70,53,0.2)' : '#e5e7eb'}`
                }}>
                    <h3 style={{ margin: 0, fontWeight: 600, color: '#f2ca50', fontSize: '16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>restaurant</span>
                        {t('kitchenPanel') || 'Mutfak Paneli'}
                    </h3>
                    <button
                        onClick={() => { setShowHistory(true); fetchHistory(); }}
                        style={{
                            background: isDark ? 'rgba(53,53,52,0.5)' : '#ffffff',
                            border: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                            color: isDark ? 'var(--text-muted)' : '#374151',
                            padding: '5px 12px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 600
                        }}
                    >
                        <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>history</span>
                        {t('historyOrCancel') || 'Geçmiş'}
                    </button>
                </div>
            )}

            {/* ── Main Canvas ── */}
            <main style={{ padding: isEmbedded ? '12px' : '32px', minHeight: isEmbedded ? 'auto' : 'calc(100vh - 64px)' }}>
                {/* Section Header */}
                {!isEmbedded && (
                    <div className="saray-section-header" style={{ marginBottom: '16px' }}>
                        <h1 className="saray-section-title">{t('activeOrders') || 'Aktif Siparişler'}</h1>
                        {filteredOrders.length > 0 && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="badge-live" style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#4edea3', display: 'inline-block' }}></span>
                                <span style={{ color: '#4edea3', fontSize: '13px', fontWeight: 600 }}>
                                    {filteredOrders.length} {t('activeOrder') || 'aktif sipariş'}
                                </span>
                            </div>
                        )}
                    </div>
                )}

                {/* Categories Filter */}
                {allCategories.length > 0 && (
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'nowrap', overflowX: 'auto', marginBottom: '24px', paddingBottom: '8px', scrollbarWidth: 'none' }}>
                        <button
                            onClick={() => setSelectedCategories([])}
                            style={{
                                whiteSpace: 'nowrap', flexShrink: 0, padding: '6px 14px', borderRadius: '20px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s',
                                background: selectedCategories.length === 0 ? '#f2ca50' : (isDark ? 'rgba(255,255,255,0.05)' : '#ffffff'),
                                color: selectedCategories.length === 0 ? '#3c2f00' : (isDark ? 'var(--text-main)' : '#374151'),
                                border: `1px solid ${selectedCategories.length === 0 ? '#f2ca50' : (isDark ? 'rgba(255,255,255,0.1)' : '#d1d5db')}`
                            }}
                        >
                            Tümü
                        </button>
                        {allCategories.map(cat => {
                            const isSelected = selectedCategories.includes(cat);
                            return (
                                <button
                                    key={cat}
                                    onClick={() => toggleCategory(cat)}
                                    style={{
                                        whiteSpace: 'nowrap', flexShrink: 0, padding: '6px 14px', borderRadius: '20px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s',
                                        background: isSelected ? '#f2ca50' : (isDark ? 'rgba(255,255,255,0.05)' : '#ffffff'),
                                        color: isSelected ? '#3c2f00' : (isDark ? 'var(--text-main)' : '#374151'),
                                        border: `1px solid ${isSelected ? '#f2ca50' : (isDark ? 'rgba(255,255,255,0.1)' : '#d1d5db')}`
                                    }}
                                >
                                    {cat}
                                </button>
                            );
                        })}
                    </div>
                )}

                {/* Empty State */}
                {filteredOrders.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: isEmbedded ? '200px' : '60vh', color: 'var(--text-muted)', gap: '16px' }}>
                        <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: 'rgba(78,222,163,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '1px solid rgba(78,222,163,0.2)' }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '36px', color: '#4edea3' }}>check_circle</span>
                        </div>
                        <h2 style={{ fontWeight: 600, fontSize: isEmbedded ? '16px' : '20px', color: 'var(--text-main)', margin: 0 }}>{t('noPendingOrders') || 'Bekleyen sipariş yok'}</h2>
                        <p style={{ color: 'var(--text-muted)', fontSize: '14px', margin: 0 }}>{t('allOrdersReady') || 'Tüm siparişler hazır!'}</p>
                    </div>
                ) : (
                    /* Orders Grid */
                    <div style={{
                        display: 'grid',
                        gridTemplateColumns: isEmbedded ? '1fr' : 'repeat(auto-fill, minmax(280px, 1fr))',
                        gap: isEmbedded ? '12px' : '24px'
                    }}>
                        {filteredOrders.map(order => {
                            const minutes = getElapsedMinutes(order._effectiveTime || order.createdAt);
                            const urgentThreshold = Number(kitchenUrgentMinutes) > 0 ? Number(kitchenUrgentMinutes) : 15;
                            const isUrgent = minutes > urgentThreshold;

                            return (
                                <div key={order.id} className={`saray-order-card ${isUrgent ? 'saray-order-urgent' : 'saray-order-normal'}`}>
                                    {/* Card Header */}
                                    <div style={{
                                        padding: isEmbedded ? '10px 14px' : '12px 16px',
                                        background: isUrgent
                                            ? (isDark ? 'rgba(147,0,10,0.25)' : 'rgba(220,38,38,0.08)')
                                            : (isDark ? 'rgba(212,175,55,0.12)' : 'rgba(217,119,6,0.08)'),
                                        borderBottom: `1px solid ${isUrgent
                                            ? (isDark ? 'rgba(255,180,171,0.2)' : 'rgba(220,38,38,0.2)')
                                            : (isDark ? 'rgba(212,175,55,0.2)' : 'rgba(217,119,6,0.2)')}`,
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center'
                                    }}>
                                        <div>
                                            <h2 style={{ fontWeight: 700, fontSize: isEmbedded ? '16px' : '20px', color: isUrgent ? (isDark ? '#ffb4ab' : '#dc2626') : '#f2ca50', margin: 0 }}>
                                                {order.Table ? order.Table.name : t('unknownTable')}
                                                {order.customerAddress && <span style={{ fontSize: '14px', fontWeight: 500, color: 'var(--text-muted)' }}> - {order.customerAddress}</span>}
                                            </h2>
                                            <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>
                                                #{order.id} • {new Date(order.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
                                                {order.updatedAt && new Date(order.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) !== new Date(order.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) ? ` - ${new Date(order.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}
                                            </span>
                                        </div>
                                        <div style={{
                                            background: isUrgent
                                                ? (isDark ? '#ffb4ab' : '#dc2626')
                                                : (isDark ? 'rgba(42,42,42,0.9)' : '#f3f4f6'),
                                            color: isUrgent
                                                ? (isDark ? '#690005' : '#ffffff')
                                                : (isDark ? 'var(--text-main)' : '#374151'),
                                            padding: '4px 10px',
                                            borderRadius: '6px',
                                            fontWeight: 700,
                                            fontSize: '14px',
                                            border: isUrgent ? 'none' : `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`
                                        }}>
                                            {minutes >= 1440
                                                ? `${Math.floor(minutes / 1440)}g ${Math.floor((minutes % 1440) / 60)}sa`
                                                : minutes >= 60
                                                    ? `${Math.floor(minutes / 60)}sa ${minutes % 60}dk`
                                                    : `${minutes} ${t('minAbbr') || 'dk'}`}
                                        </div>
                                    </div>

                                    {/* Order Items */}
                                    <div style={{ padding: isEmbedded ? '10px 14px' : '12px 16px', flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                        {order.OrderItems.map((item, idx) => (
                                            <div key={idx} style={{
                                                display: 'flex',
                                                justifyContent: 'space-between',
                                                alignItems: 'center',
                                                background: isDark ? 'rgba(42,42,42,0.6)' : '#ffffff',
                                                padding: '8px 12px',
                                                borderRadius: '6px',
                                                border: isDark ? 'none' : '1px solid #e5e7eb',
                                                boxShadow: isDark ? 'none' : '0 1px 3px rgba(0,0,0,0.05)'
                                            }}>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0 }}>
                                                    <span style={{ fontSize: isEmbedded ? '13px' : '15px', fontWeight: 500, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                                        {item.Product ? item.Product.name : '???'}
                                                    </span>
                                                    {item._isItemReady && (
                                                        <span style={{ fontSize: '11px', background: 'rgba(78,222,163,0.15)', color: '#4edea3', border: '1px solid rgba(78,222,163,0.3)', padding: '1px 6px', borderRadius: '4px', fontWeight: 700, flexShrink: 0 }}>
                                                            Hazır
                                                        </span>
                                                    )}
                                                </div>
                                                <span style={{ background: item._isItemReady ? '#4edea3' : '#f2ca50', color: item._isItemReady ? '#003920' : '#3c2f00', padding: '2px 10px', borderRadius: '9999px', fontWeight: 700, fontSize: '12px', flexShrink: 0 }}>
                                                    x{item._displayQuantity || item.quantity}
                                                </span>
                                            </div>
                                        ))}
                                        {order.note && (
                                            <div style={{
                                                marginTop: '4px', padding: '8px 12px',
                                                background: isDark ? 'rgba(247,160,15,0.1)' : 'rgba(217,119,6,0.06)',
                                                border: `1px dashed ${isDark ? 'rgba(255,195,123,0.4)' : 'rgba(217,119,6,0.4)'}`,
                                                borderRadius: '6px',
                                                color: isDark ? '#ffc37b' : '#d97706',
                                                fontSize: '13px'
                                            }}>
                                                📝 {order.note}
                                            </div>
                                        )}
                                    </div>

                                    {/* HAZIR ve GİTTİ Buttons */}
                                    {(() => {
                                        const isTakeaway = (order.Table && (order.Table.name.toLowerCase().startsWith('paket') || order.Table.name.toLowerCase().includes('gel')));
                                        const catLabel = activeCategory ? activeCategory.toUpperCase() : null;

                                        const readyText = catLabel
                                            ? (order._allItemsReady ? `✓ ${catLabel} HAZIR` : `${catLabel} HAZIR`)
                                            : (order._allItemsReady ? '✓ TÜMÜ HAZIR' : 'TÜMÜ HAZIR');

                                        const deliveredText = catLabel
                                            ? (isTakeaway ? `${catLabel} ÇIKTI` : `${catLabel} GİTTİ`)
                                            : (isTakeaway ? 'KURYE/PAKET ÇIKTI' : 'MASAYA GİTTİ');

                                        return (
                                            <div style={{ display: 'flex', width: '100%' }}>
                                                <button
                                                    onClick={() => markAsReady(order.id)}
                                                    disabled={order._allItemsReady}
                                                    className="saray-order-ready-btn"
                                                    style={{ 
                                                         flex: 1, 
                                                         fontSize: isEmbedded ? '12px' : (catLabel ? '15px' : '18px'), 
                                                         padding: isEmbedded ? '10px' : '14px',
                                                         borderTopRightRadius: 0,
                                                         borderBottomRightRadius: 0,
                                                         borderRight: '1px solid rgba(255,255,255,0.2)',
                                                         opacity: order._allItemsReady ? 0.6 : 1,
                                                         background: order._allItemsReady ? 'rgba(78,222,163,0.2)' : undefined,
                                                         cursor: order._allItemsReady ? 'default' : 'pointer'
                                                     }}
                                                >
                                                    <span className="material-symbols-outlined" style={{ fontSize: isEmbedded ? '16px' : '20px' }}>
                                                        {order._allItemsReady ? 'task_alt' : 'check_circle'}
                                                    </span>
                                                    {readyText}
                                                </button>
                                                <button
                                                    onClick={() => markAsDelivered(order.id, isTakeaway)}
                                                    className="saray-order-ready-btn"
                                                    style={{ 
                                                         flex: 1, 
                                                         fontSize: isEmbedded ? '12px' : (catLabel ? '15px' : '18px'), 
                                                         padding: isEmbedded ? '10px' : '14px',
                                                         background: 'var(--success-color)',
                                                         borderTopLeftRadius: 0,
                                                         borderBottomLeftRadius: 0
                                                     }}
                                                >
                                                    <span className="material-symbols-outlined" style={{ fontSize: isEmbedded ? '16px' : '20px' }}>local_shipping</span>
                                                    {deliveredText}
                                                </button>
                                            </div>
                                        );
                                    })()}
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* ── HISTORY MODAL ── */}
                {showHistory && (
                    <div onClick={() => setShowHistory(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', backdropFilter: 'blur(8px)' }} className="modal-backdrop">
                        <div onClick={(e) => e.stopPropagation()} className="glass-panel-elevated modal-content" style={{ width: '90%', maxWidth: '800px', height: '80vh', borderRadius: '16px', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                            <div style={{
                                padding: '20px 24px',
                                borderBottom: `1px solid ${isDark ? 'rgba(77,70,53,0.3)' : '#e5e7eb'}`,
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                            }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                    <span className="material-symbols-outlined" style={{ color: '#f2ca50', fontSize: '22px' }}>history</span>
                                    <h3 style={{ fontWeight: 600, fontSize: '20px', color: 'var(--text-main)', margin: 0 }}>{t('recentlyPrepared') || 'Yakın Zamanda Hazırlananlar'}</h3>
                                </div>
                                <button
                                    onClick={() => setShowHistory(false)}
                                    style={{
                                        background: isDark ? 'rgba(53,53,52,0.5)' : '#f3f4f6',
                                        border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`,
                                        borderRadius: '8px',
                                        color: isDark ? 'var(--text-muted)' : '#374151',
                                        cursor: 'pointer', width: '36px', height: '36px',
                                        display: 'flex', alignItems: 'center', justifyContent: 'center'
                                    }}
                                >
                                    <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>close</span>
                                </button>
                            </div>
                            <div style={{ flex: 1, overflowY: 'auto', padding: '24px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                {historyOrders.length === 0 ? (
                                    <p style={{ textAlign: 'center', color: isDark ? '#99907c' : '#9ca3af', marginTop: '2rem' }}>{t('noCompletedOrdersYet') || 'Henüz tamamlanmış sipariş yok'}</p>
                                ) : (
                                    historyOrders.map(order => (
                                        <div key={order.id} style={{
                                            background: isDark ? 'rgba(32,31,31,0.7)' : '#ffffff',
                                            padding: '16px 20px', borderRadius: '10px',
                                            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                            border: `1px solid ${isDark ? 'rgba(77,70,53,0.2)' : '#e5e7eb'}`,
                                            boxShadow: isDark ? 'none' : '0 2px 8px rgba(0,0,0,0.06)'
                                        }}>
                                            <div>
                                                <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: '4px' }}>
                                                    {order.Table ? order.Table.name : t('unknownTable')}
                                                    {order.customerAddress && <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--text-muted)' }}> - {order.customerAddress}</span>}
                                                    <span style={{ fontSize: '12px', color: 'var(--text-muted)', marginLeft: '10px', fontWeight: 400 }}>
                                                        ({new Date(order.updatedAt).toLocaleTimeString()})
                                                    </span>
                                                </div>
                                                <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                                                    {order.OrderItems.map(i => `${i.Product?.name} x${i._displayQuantity || i.quantity}`).join(', ')}
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => handleUndo(order.id)}
                                                style={{
                                                    background: isDark ? 'rgba(247,160,15,0.15)' : 'rgba(217,119,6,0.08)',
                                                    border: `1px solid ${isDark ? 'rgba(247,160,15,0.3)' : 'rgba(217,119,6,0.3)'}`,
                                                    color: isDark ? '#ffc37b' : '#d97706',
                                                    padding: '7px 14px', borderRadius: '8px', fontWeight: 600,
                                                    cursor: 'pointer', fontSize: '13px',
                                                    display: 'flex', alignItems: 'center', gap: '6px'
                                                }}
                                            >
                                                <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>undo</span>
                                                {t('undoBtn') || 'Geri Al'}
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    </div>
                )}

                <ConfirmationModal
                    isOpen={confirmModal.isOpen}
                    title={confirmModal.title}
                    message={confirmModal.message}
                    onConfirm={confirmModal.onConfirm}
                    onCancel={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                    singleButton={confirmModal.singleButton}
                />
            </main>
        </div>
    );
}
