import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { getDemoProgress, resetDemoState } from './demoMockApi';

const ROLES = [
    {
        id: 'cashier',
        title: 'Kasa & POS',
        badge: 'Kasiyer',
        desc: 'Masalar, paket & gel-al, parça hesap, iskonto, gider ve termal fiş',
        accent: '#10b981',
        icon: 'point_of_sale',
        route: '/cashier',
        user: { id: 2, username: 'kasa', role: 'cashier', color: '#10b981' }
    },
    {
        id: 'waiter',
        title: 'Mobil Garson',
        badge: 'Garson',
        desc: 'Hızlı masa siparişi, ekstra ürün, sipariş notu ve anlık mutfak aktarımı',
        accent: '#38bdf8',
        icon: 'smartphone',
        route: '/waiter',
        user: { id: 3, username: 'garson', role: 'waiter', color: '#38bdf8' }
    },
    {
        id: 'kitchen',
        title: 'Mutfak Ekranı',
        badge: 'KDS',
        desc: 'Canlı sipariş akışı, hazırlama durumu ve garson bildirimi',
        accent: '#f97316',
        icon: 'skillet',
        route: '/kitchen',
        user: { id: 4, username: 'mutfak', role: 'kitchen', color: '#f97316' }
    },
    {
        id: 'courier',
        title: 'Kurye & Paket',
        badge: 'Kurye',
        desc: 'Aktif paket siparişleri, teslimat adresi ve kapıda nakit/POS tahsilatı',
        accent: '#a855f7',
        icon: 'two_wheeler',
        route: '/courier',
        user: { id: 5, username: 'kurye', role: 'courier', color: '#a855f7' }
    },
    {
        id: 'admin',
        title: 'Yönetici Paneli',
        badge: 'Admin',
        desc: 'Günlük ciro, net nakit, menü, masa, personel ve veresiye yönetimi',
        accent: '#eab308',
        icon: 'admin_panel_settings',
        route: '/admin',
        user: { id: 1, username: 'demo', role: 'admin', color: '#eab308' }
    },
    {
        id: 'qrmenu',
        title: 'QR Menü',
        badge: 'Müşteri',
        desc: 'Fotoğraflı dijital menü ve MASA-1 canlı adisyon takibi',
        accent: '#f59e0b',
        icon: 'qr_code_2',
        route: '/menu/qr?tableId=1&name=MASA-1&token=demo-qr-1',
        openInNewTab: true,
        user: null
    }
];

export const DEMO_TASKS = [
    { key: 'order', label: '1. Sipariş Gir', hint: 'Garson veya Kasa\'dan masaya ürün ekle', roleId: 'waiter' },
    { key: 'kitchen', label: '2. Mutfakta Hazırla', hint: 'Mutfak KDS\'de siparişi hazır işaretle', roleId: 'kitchen' },
    { key: 'payment', label: '3. Ödeme Al / Gider Ekle', hint: 'Kasada hesap kapat veya gider gir', roleId: 'cashier' },
    { key: 'report', label: '4. Ciro & Net Nakdi Gör', hint: 'Yönetici Paneli\'nde günlük özeti incele', roleId: 'admin' }
];

export default function DemoRoleSelect() {
    const navigate = useNavigate();
    const { theme, toggleTheme } = useTheme();
    const isDark = theme === 'dark';
    const [progress, setProgress] = useState(() => getDemoProgress());
    const [resetFeedback, setResetFeedback] = useState(false);

    useEffect(() => {
        const onStateChange = (e) => {
            setProgress(e.detail || getDemoProgress());
        };
        window.addEventListener('demo-state-change', onStateChange);
        setProgress(getDemoProgress());
        return () => window.removeEventListener('demo-state-change', onStateChange);
    }, []);

    const handleSelectRole = (item) => {
        if (item.openInNewTab) {
            window.open(`/demo${item.route}`, '_blank', 'noopener,noreferrer');
            return;
        }
        if (item.user) {
            localStorage.setItem('token', 'demo-jwt-token-local');
            localStorage.setItem('currentUser', JSON.stringify(item.user));
            window.dispatchEvent(new Event('auth-login'));
        }
        navigate(item.route);
    };

    const handleReset = () => {
        resetDemoState();
        setProgress(getDemoProgress());
        setResetFeedback(true);
        setTimeout(() => setResetFeedback(false), 1800);
    };

    const completedCount = DEMO_TASKS.filter((t) => progress[t.key]).length;

    return (
        <div
            className="safe-area-page"
            style={{
                minHeight: '100vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '72px 20px 36px',
                background: isDark
                    ? 'radial-gradient(circle at top, #1b1710 0%, #0a0a0c 60%)'
                    : 'radial-gradient(circle at top, #fff7ed 0%, #f3f4f6 65%)',
                color: isDark ? '#f8fafc' : '#111827',
                fontFamily: "'Inter', sans-serif",
                position: 'relative'
            }}
        >
            <div
                style={{
                    position: 'absolute',
                    top: 'max(18px, env(safe-area-inset-top, 18px))',
                    right: 'max(18px, env(safe-area-inset-right, 18px))',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                    gap: '10px'
                }}
            >
                <button
                    type="button"
                    onClick={handleReset}
                    style={{
                        padding: '8px 14px',
                        borderRadius: '10px',
                        background: resetFeedback ? '#10b98122' : (isDark ? '#16161a' : '#ffffff'),
                        border: `1px solid ${resetFeedback ? '#10b981' : (isDark ? '#2a2a32' : '#e5e7eb')}`,
                        color: resetFeedback ? '#10b981' : (isDark ? '#e5e7eb' : '#374151'),
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px'
                    }}
                >
                    <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
                        {resetFeedback ? 'check' : 'restart_alt'}
                    </span>
                    {resetFeedback ? 'Sıfırlandı' : 'Demoyu Sıfırla'}
                </button>
                <a
                    href="/"
                    style={{
                        padding: '8px 14px',
                        borderRadius: '10px',
                        background: isDark ? '#16161a' : '#ffffff',
                        border: `1px solid ${isDark ? '#2a2a32' : '#e5e7eb'}`,
                        color: isDark ? '#e5e7eb' : '#374151',
                        textDecoration: 'none',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px'
                    }}
                >
                    <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>arrow_back</span>
                    Tanıtıma Dön
                </a>
                <button
                    type="button"
                    onClick={toggleTheme}
                    className="toggle-btn"
                    title="Temayı değiştir"
                    style={{
                        background: isDark ? '#16161a' : '#ffffff',
                        border: `1px solid ${isDark ? '#2a2a32' : '#e5e7eb'}`,
                        color: isDark ? '#fff' : '#000'
                    }}
                >
                    {isDark ? '☀️' : '🌙'}
                </button>
            </div>

            <div style={{ width: '100%', maxWidth: '920px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                        marginBottom: '12px'
                    }}
                >
                    <img
                        src="/demo/logo.png"
                        alt="YMS Adisyon"
                        style={{
                            width: '48px',
                            height: '48px',
                            borderRadius: '12px',
                            objectFit: 'contain',
                            background: isDark ? '#16161a' : '#ffffff',
                            border: `1px solid ${isDark ? '#2a2a32' : '#e5e7eb'}`,
                            padding: '6px'
                        }}
                    />
                    <div>
                        <div style={{ fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.16em', color: '#f59e0b', textTransform: 'uppercase' }}>
                            CANLI İZOLE DEMO • ŞİFRESİZ
                        </div>
                        <h1 style={{ margin: '2px 0 0', fontSize: 'clamp(1.35rem, 2.8vw, 1.9rem)', fontWeight: 800 }}>
                            Girmek İstediğiniz Rolü Seçin
                        </h1>
                    </div>
                </div>

                <p
                    style={{
                        margin: '0 0 22px',
                        textAlign: 'center',
                        maxWidth: '600px',
                        fontSize: '0.93rem',
                        lineHeight: 1.55,
                        color: isDark ? '#9ca3af' : '#4b5563'
                    }}
                >
                    Veriler bu sekme açık olduğu sürece korunur; dilediğiniz rolden <strong>Çıkış Yap</strong> ile dönüp farklı rolleri uçtan uca test edebilirsiniz.
                </p>

                {/* Kompakt 4 Adımlık Demo Rehberi */}
                <div
                    style={{
                        width: '100%',
                        marginBottom: '22px',
                        padding: '14px 18px',
                        borderRadius: '14px',
                        background: isDark ? 'rgba(20, 20, 24, 0.85)' : '#ffffff',
                        border: `1px solid ${isDark ? '#26262e' : '#e5e7eb'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px'
                    }}
                >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', fontWeight: 700 }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '18px', color: '#f59e0b' }}>checklist</span>
                            <span>Önerilen Demo Akışı</span>
                        </div>
                        <span
                            style={{
                                fontSize: '0.78rem',
                                fontWeight: 700,
                                padding: '3px 10px',
                                borderRadius: '999px',
                                background: completedCount === 4 ? '#10b98122' : '#f59e0b1f',
                                color: completedCount === 4 ? '#10b981' : '#f59e0b'
                            }}
                        >
                            {completedCount} / 4 Tamamlandı
                        </span>
                    </div>
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
                            gap: '8px'
                        }}
                    >
                        {DEMO_TASKS.map((task) => {
                            const done = Boolean(progress[task.key]);
                            const roleObj = ROLES.find((r) => r.id === task.roleId);
                            return (
                                <button
                                    key={task.key}
                                    type="button"
                                    onClick={() => roleObj && handleSelectRole(roleObj)}
                                    style={{
                                        textAlign: 'left',
                                        padding: '9px 11px',
                                        borderRadius: '10px',
                                        border: `1px solid ${done ? '#10b98155' : (isDark ? '#2a2a32' : '#e5e7eb')}`,
                                        background: done ? '#10b98114' : (isDark ? '#1a1a20' : '#f9fafb'),
                                        color: 'inherit',
                                        cursor: 'pointer',
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: '8px'
                                    }}
                                >
                                    <span
                                        className="material-symbols-outlined"
                                        style={{
                                            fontSize: '18px',
                                            marginTop: '1px',
                                            color: done ? '#10b981' : (isDark ? '#6b7280' : '#9ca3af')
                                        }}
                                    >
                                        {done ? 'check_circle' : 'radio_button_unchecked'}
                                    </span>
                                    <div style={{ minWidth: 0 }}>
                                        <div style={{ fontSize: '0.82rem', fontWeight: 700, textDecoration: done ? 'line-through' : 'none', opacity: done ? 0.8 : 1 }}>
                                            {task.label}
                                        </div>
                                        <div style={{ fontSize: '0.73rem', color: isDark ? '#9ca3af' : '#6b7280', lineHeight: 1.35 }}>
                                            {task.hint}
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* 6 Rol Kartı */}
                <div
                    style={{
                        width: '100%',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(255px, 1fr))',
                        gap: '16px'
                    }}
                >
                    {ROLES.map((item) => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectRole(item)}
                            style={{
                                textAlign: 'left',
                                padding: '22px',
                                borderRadius: '16px',
                                background: isDark ? '#141418' : '#ffffff',
                                border: `1px solid ${isDark ? '#26262e' : '#e5e7eb'}`,
                                boxShadow: isDark ? '0 8px 24px rgba(0,0,0,0.35)' : '0 6px 20px rgba(0,0,0,0.06)',
                                cursor: 'pointer',
                                display: 'flex',
                                flexDirection: 'column',
                                gap: '12px',
                                transition: 'transform 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease',
                                color: 'inherit'
                            }}
                            onMouseEnter={(e) => {
                                e.currentTarget.style.transform = 'translateY(-3px)';
                                e.currentTarget.style.borderColor = item.accent;
                            }}
                            onMouseLeave={(e) => {
                                e.currentTarget.style.transform = 'translateY(0)';
                                e.currentTarget.style.borderColor = isDark ? '#26262e' : '#e5e7eb';
                            }}
                        >
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                                <div
                                    style={{
                                        width: '44px',
                                        height: '44px',
                                        borderRadius: '12px',
                                        background: `${item.accent}1f`,
                                        color: item.accent,
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center'
                                    }}
                                >
                                    <span className="material-symbols-outlined" style={{ fontSize: '24px' }}>{item.icon}</span>
                                </div>
                                <span
                                    style={{
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        letterSpacing: '0.06em',
                                        textTransform: 'uppercase',
                                        padding: '4px 10px',
                                        borderRadius: '999px',
                                        background: `${item.accent}1f`,
                                        color: item.accent
                                    }}
                                >
                                    {item.badge}
                                </span>
                            </div>

                            <div>
                                <div style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '4px' }}>{item.title}</div>
                                <div style={{ fontSize: '0.86rem', lineHeight: 1.5, color: isDark ? '#9ca3af' : '#6b7280' }}>
                                    {item.desc}
                                </div>
                            </div>

                            <div
                                style={{
                                    marginTop: 'auto',
                                    paddingTop: '6px',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '6px',
                                    fontSize: '0.86rem',
                                    fontWeight: 600,
                                    color: item.accent
                                }}
                            >
                                <span>{item.openInNewTab ? 'Yeni Sekmede Aç' : 'Giriş Yap'}</span>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>
                                    {item.openInNewTab ? 'open_in_new' : 'arrow_forward'}
                                </span>
                            </div>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}
