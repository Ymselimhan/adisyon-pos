/* eslint-disable */
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useLanguage } from '../contexts/LanguageContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTheme } from '../contexts/ThemeContext';
import LanguageSelector from '../components/LanguageSelector';
import { authFetch } from '../utils/authFetch';
import DashboardHeader from '../components/DashboardHeader';
import '../sidebar.css';
import ConfirmationModal from '../components/ConfirmationModal';
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    BarElement,
    Title,
    Tooltip,
    Legend,
    ArcElement
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';

// ChartJS bileşenlerini kaydet
ChartJS.register(
    CategoryScale,
    LinearScale,
    BarElement,
    Title,
    Tooltip,
    Legend,
    ArcElement
);

const LISANS_SUNUCULAR = ["https://lisans.ymselimhan.com", "https://lisans.ymselimhan.com.tr"];
const LISANS_SUNUCU = LISANS_SUNUCULAR[0];

const escapeHtml = (val) => String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export default function AdminDashboard() {
    const { t } = useLanguage();
    const settings = useSettings();
    const { theme, toggleTheme } = useTheme();
    const isDark = theme === 'dark';
    const shopName = settings?.shopName || t('restaurant');
    const shopLogo = settings?.shopLogo;
    const enableStockTracking = settings?.enableStockTracking ?? true;
    const navigate = useNavigate();
    const location = useLocation();

    // Root kullanıcı tespiti: JWT token'ı çözümle
    const parseToken = () => {
        try {
            const token = localStorage.getItem('token');
            if (!token) return {};
            const payload = JSON.parse(atob(token.split('.')[1]));
            return payload;
        } catch { return {}; }
    };
    const tokenPayload = parseToken();
    const isRoot = tokenPayload.role === 'root';

    const handleLogout = async () => {
        await authFetch('/api/auth/logout', { method: 'POST', credentials: 'include' }, 0).catch(() => {});
        localStorage.removeItem('token');
        localStorage.removeItem('currentUser');
        navigate('/login');
    };

    // URL'den aktif tabı belirle (örn: /admin/users -> users)
    const getTabFromPath = () => {
        const parts = location.pathname.split('/').filter(Boolean);
        const lastPart = parts[parts.length - 1];
        if (lastPart === 'admin' || !lastPart) return 'overview';
        const validTabs = ['users', 'menu', 'ingredients', 'tables', 'reports', 'expenses', 'qrmenu', 'secret', 'settings'];
        return validTabs.includes(lastPart) ? lastPart : 'overview';
    };

    const [activeTab, setActiveTab] = useState(getTabFromPath());
    const [users, setUsers] = useState([]);
    const [sessions, setSessions] = useState([]);
    const [sessionsUpdatedAt, setSessionsUpdatedAt] = useState(null);
    const [registerModal, setRegisterModal] = useState(false);

    // State for User Management
    const [newUser, setNewUser] = useState({ username: '', password: '', role: 'waiter' });
    const [editingUser, setEditingUser] = useState(null); // For password change
    const [editingUsernameUser, setEditingUsernameUser] = useState(null); // For username change
    const [editingRoleUser, setEditingRoleUser] = useState(null); // For role change
    const [newRoleInput, setNewRoleInput] = useState('waiter');
    const [newPassword, setNewPassword] = useState('');
    const [newUsernameInput, setNewUsernameInput] = useState('');

    // New user form for the register modal
    const [newUserForm, setNewUserForm] = useState({ username: '', password: '', role: 'waiter' });

    // Responsive State
    const [isMobile, setIsMobile] = useState(window.innerWidth < 768);
    const [isCompactSidebar, setIsCompactSidebar] = useState(window.innerWidth < 1100);
    const isDarkMode = isDark;
    const [isSidebarOpen, setIsSidebarOpen] = useState(window.innerWidth >= 1100);

    // Confirmation Modal State
    const [confirmModal, setConfirmModal] = useState({
        isOpen: false,
        title: '',
        message: '',
        onConfirm: null,
        singleButton: false
    });

    // Lisans Modal State (Ctrl+Shift+M)
    const [showLicenseModal, setShowLicenseModal] = useState(false);
    const [licModalKey, setLicModalKey] = useState('');
    const [licModalLoading, setLicModalLoading] = useState(false);
    const [licModalMsg, setLicModalMsg] = useState({ type: '', text: '' });
    const [licModalCurrentKey, setLicModalCurrentKey] = useState('');
    const [licModalStatus, setLicModalStatus] = useState('GECERLI');
    const [licModalExpiry, setLicModalExpiry] = useState('');
    const [licModalCihazId, setLicModalCihazId] = useState('');
    const [licModalCopied, setLicModalCopied] = useState(false);
    const [licModalChecking, setLicModalChecking] = useState(false);

    function licFormatKey(val) {
        const temiz = val.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20);
        return (temiz.match(/.{1,4}/g) || []).join('-');
    }

    async function handleLicModalCheck() {
        setLicModalChecking(true);
        try {
            const r = await fetch('/api/license/status');
            const d = await r.json();
            await new Promise(res => setTimeout(res, 450));
            if (d) {
                if (d.licenseKey) setLicModalCurrentKey(d.licenseKey);
                if (d.status) setLicModalStatus(d.status);
                if (d.licenseExpiry) setLicModalExpiry(d.licenseExpiry);
                if (d.cihazID) setLicModalCihazId(d.cihazID);
                setLicModalMsg({
                    type: d.status === 'GECERLI' ? 'success' : 'error',
                    text: d.status === 'GECERLI'
                        ? `✅ Lisans aktif ve doğrulandı (${new Date().toLocaleTimeString('tr-TR')})`
                        : (d.message || 'Lisans doğrulanamadı.')
                });
            }
        } catch {
            setLicModalMsg({ type: 'error', text: 'Sunucu kontrolü başarısız.' });
        } finally {
            setLicModalChecking(false);
        }
    }

    async function handleLicModalUpdate(e) {
        e.preventDefault();
        const FORMAT = /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
        if (!FORMAT.test(licModalKey)) {
            setLicModalMsg({ type: 'error', text: 'Geçersiz format. XXXX-XXXX-XXXX-XXXX-XXXX şeklinde girin.' });
            return;
        }
        setLicModalLoading(true);
        setLicModalMsg({ type: '', text: '' });
        try {
            const res = await authFetch('/api/settings/activate-license', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key: licModalKey })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                localStorage.setItem('lisansKey', licModalKey);
                localStorage.setItem('lisansOnaylandi', 'true');
                setLicModalCurrentKey(licModalKey);
                setLicModalStatus('GECERLI');
                setLicModalMsg({ type: 'success', text: '✅ Lisans başarıyla doğrulandı ve kaydedildi!' });
                setLicModalKey('');
            } else {
                setLicModalMsg({ type: 'error', text: data.message || data.error || 'Lisans doğrulanamadı.' });
            }
        } catch {
            setLicModalMsg({ type: 'error', text: 'Sunucu ile bağlantı kurulamadı.' });
        } finally {
            setLicModalLoading(false);
        }
    }

    useEffect(() => {
        const handleResize = () => {
            const mobile = window.innerWidth < 768;
            const compact = window.innerWidth < 1100;
            setIsMobile(mobile);
            setIsCompactSidebar(compact);
            if (!compact) setIsSidebarOpen(true);
            else setIsSidebarOpen(false);
        };

        const handleKeyDown = (e) => {
            // Ctrl + Shift + U
            if (e.ctrlKey && e.shiftKey && (e.key === 'U' || e.key === 'u')) {
                e.preventDefault();
                navigate('/admin/secret');
            }
            // Ctrl + Shift + M → Lisans Modal
            if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
                e.preventDefault();
                const currentKey = localStorage.getItem('lisansKey') || '';
                setLicModalCurrentKey(currentKey);
                setLicModalKey('');
                setLicModalMsg({ type: '', text: '' });
                setShowLicenseModal(true);
                fetch('/api/license/status')
                    .then(r => r.json())
                    .then(d => {
                        if (d) {
                            if (d.licenseKey) {
                                setLicModalCurrentKey(d.licenseKey);
                                localStorage.setItem('lisansKey', d.licenseKey);
                            }
                            if (d.status) setLicModalStatus(d.status);
                            if (d.licenseExpiry) setLicModalExpiry(d.licenseExpiry);
                            if (d.cihazID) setLicModalCihazId(d.cihazID);
                        }
                    })
                    .catch(() => {});
                authFetch('/api/settings')
                    .then(r => r.json())
                    .then(d => {
                        const dbKey = d?.licenseKey || d?.lisansKey;
                        if (dbKey) {
                            setLicModalCurrentKey(dbKey);
                            localStorage.setItem('lisansKey', dbKey);
                        }
                    })
                    .catch(() => {});
            }
            // ESC → Lisans Modalını kapat
            if (e.key === 'Escape') {
                setShowLicenseModal(false);
            }
        };

        window.addEventListener('resize', handleResize);
        window.addEventListener('keydown', handleKeyDown);
        return () => {
            window.removeEventListener('resize', handleResize);
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [navigate]);

    useEffect(() => {
        const tab = getTabFromPath();
        setActiveTab(tab);
        if (tab === 'users') {
            fetchUsers();
            fetchSessions();
        }
        if (isCompactSidebar) setIsSidebarOpen(false);
    }, [location.pathname]);

    const fetchUsers = () => {
        fetch('/api/users', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(res => res.json())
            .then(data => setUsers(Array.isArray(data) ? data : []))
            .catch(err => console.error(err));
    };

    const fetchSessions = () => {
        fetch('/api/admin/sessions', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(res => res.json())
            .then(data => {
                setSessions(Array.isArray(data) ? data : []);
                setSessionsUpdatedAt(new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
            })
            .catch(err => console.error(err));
    };

    const handleForceLogout = (sid, username, device) => {
        setConfirmModal({
            isOpen: true,
            title: 'Zorla Çıkış Yaptır',
            message: `${username} (${device}) oturumunu sonlandırmak istediğinize emin misiniz?`,
            onConfirm: () => {
                fetch(`/api/admin/sessions/${sid}/force-logout`, {
                    method: 'POST',
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
                })
                    .then(res => res.json())
                    .then(() => {
                        setSessions(prev => prev.filter(s => s.sid !== sid));
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    })
                    .catch(err => console.error(err));
            }
        });
    };

    const handleRegister = (e) => {
        e.preventDefault();
        fetch('/api/users', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(newUserForm)
        })
            .then(res => res.json())
            .then(data => {
                if (data.id) {
                    setUsers(prev => [...prev, data]);
                    setNewUserForm({ username: '', password: '', role: 'waiter' });
                    setRegisterModal(false);
                    setConfirmModal({ isOpen: true, title: t('success'), message: t('success'), onConfirm: () => setConfirmModal(p => ({ ...p, isOpen: false })), singleButton: true });
                } else {
                    setConfirmModal({ isOpen: true, title: t('error'), message: (data.error || t('unknownError')), onConfirm: () => setConfirmModal(p => ({ ...p, isOpen: false })), singleButton: true });
                }
            });
    };

    const handleAddUser = (e) => {
        e.preventDefault();
        fetch('/api/users', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(newUser)
        })
            .then(res => res.json())
            .then(data => {
                if (data.id) {
                    setUsers([...users, data]);
                    setNewUser({ username: '', password: '', role: 'waiter' });
                    setConfirmModal({
                        isOpen: true,
                        title: t('success'),
                        message: t('success'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: (data.error || t('unknownError')),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                }
            });
    };

    const handleDeleteUser = (id) => {
        fetch(`/api/users/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(() => {
                fetchUsers();
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
            });
    };

    const handleUpdatePassword = (e) => {
        e.preventDefault();
        if (!editingUser) return;

        authFetch(`/api/users/${editingUser.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password: newPassword })
        })
            .then(res => res.json())
            .then(data => {
                if (data.id) {
                    setConfirmModal({
                        isOpen: true,
                        title: t('success'),
                        message: t('passwordUpdated'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                    setEditingUser(null);
                    setNewPassword('');
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: data.error || t('error'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                }
            });
    };

    const handleUpdateUsername = (e) => {
        e.preventDefault();
        if (!editingUsernameUser) return;

        authFetch(`/api/users/${editingUsernameUser.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: newUsernameInput })
        })
            .then(res => res.json())
            .then(data => {
                if (data.id) {
                    setConfirmModal({
                        isOpen: true,
                        title: t('success'),
                        message: t('usernameUpdated'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                    setEditingUsernameUser(null);
                    setNewUsernameInput('');
                    fetchUsers();
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: data.error || t('usernameInUseError'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                }
            });
    };

    const handleUpdateRole = (e) => {
        e.preventDefault();
        if (!editingRoleUser) return;

        authFetch(`/api/users/${editingRoleUser.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ role: newRoleInput })
        })
            .then(res => res.json())
            .then(data => {
                if (data.id) {
                    setConfirmModal({
                        isOpen: true,
                        title: t('success'),
                        message: 'Rol başarıyla güncellendi.',
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                    setEditingRoleUser(null);
                    fetchUsers();
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: data.error || t('error'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                }
            });
    };

    const mobileNavItems = [
        { id: 'overview', icon: 'dashboard', label: 'Ana' },
        { id: 'menu', icon: 'restaurant_menu', label: 'Menü' },
        { id: 'reports', icon: 'analytics', label: 'Rapor' },
        { id: 'qrmenu', icon: 'qr_code_2', label: 'QR' },
        { id: 'secret', icon: 'settings', label: 'Ayar' },
    ];

    // ── ROOT GİRİŞİ: Şifre sıfırlama ekranı ─────────────────────────────────────
    if (isRoot) {
        return <RootPasswordReset onLogout={handleLogout} isDark={isDark} />;
    }
    // ─────────────────────────────────────────────────────────────────────────────

    const DRAWER_WIDTH = 280;
    const [drawerDragX, setDrawerDragX] = useState(null);
    const drawerSwipeRef = useRef(null);

    const hasHorizontalScrollParent = (el) => {
        let node = el;
        while (node && node !== document.body) {
            if (node.scrollWidth > node.clientWidth + 2) {
                const ox = window.getComputedStyle(node).overflowX;
                if (ox === 'auto' || ox === 'scroll') return true;
            }
            node = node.parentElement;
        }
        return false;
    };

    const handleDrawerTouchStart = (e) => {
        if (!isCompactSidebar || e.touches.length !== 1) return;
        const touch = e.touches[0];
        if (!isSidebarOpen && touch.clientX > 48 && (e.target.closest('input, textarea, select') || hasHorizontalScrollParent(e.target))) {
            return;
        }
        drawerSwipeRef.current = {
            startX: touch.clientX,
            startY: touch.clientY,
            startTime: Date.now(),
            wasOpen: isSidebarOpen,
            locked: null // 'horizontal' | 'vertical'
        };
    };

    const handleDrawerTouchMove = (e) => {
        const swipe = drawerSwipeRef.current;
        if (!swipe || !isCompactSidebar || e.touches.length !== 1) return;
        const touch = e.touches[0];
        const dx = touch.clientX - swipe.startX;
        const dy = touch.clientY - swipe.startY;

        if (!swipe.locked) {
            if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
            if (Math.abs(dx) > Math.abs(dy) * 1.25) {
                if (!swipe.wasOpen && dx <= 0) { drawerSwipeRef.current = null; return; }
                if (swipe.wasOpen && dx >= 0) { drawerSwipeRef.current = null; return; }
                swipe.locked = 'horizontal';
            } else {
                swipe.locked = 'vertical';
                drawerSwipeRef.current = null;
                return;
            }
        }

        if (swipe.locked === 'horizontal') {
            const base = swipe.wasOpen ? 0 : -DRAWER_WIDTH;
            const nextX = Math.max(-DRAWER_WIDTH, Math.min(0, base + dx));
            setDrawerDragX(nextX);
        }
    };

    const handleDrawerTouchEnd = (e) => {
        const swipe = drawerSwipeRef.current;
        drawerSwipeRef.current = null;
        if (!swipe || swipe.locked !== 'horizontal') {
            setDrawerDragX(null);
            return;
        }
        const touch = e.changedTouches?.[0];
        const dx = touch ? touch.clientX - swipe.startX : 0;
        const dt = Math.max(1, Date.now() - swipe.startTime);
        const velocity = dx / dt; // px/ms

        if (!swipe.wasOpen) {
            setIsSidebarOpen(dx > 75 || (velocity > 0.35 && dx > 25));
        } else {
            setIsSidebarOpen(!(dx < -65 || (velocity < -0.35 && dx < -25)));
        }
        setDrawerDragX(null);
    };

    const drawerTranslateX = drawerDragX !== null ? drawerDragX : (isSidebarOpen ? 0 : -DRAWER_WIDTH);
    const drawerBackdropOpacity = Math.max(0, Math.min(1, (DRAWER_WIDTH + drawerTranslateX) / DRAWER_WIDTH));

    return (
        <div
            className="safe-area-page"
            onTouchStart={handleDrawerTouchStart}
            onTouchMove={handleDrawerTouchMove}
            onTouchEnd={handleDrawerTouchEnd}
            onTouchCancel={handleDrawerTouchEnd}
            style={{ display: 'flex', height: '100dvh', overflow: 'hidden', background: 'var(--bg-body)', color: 'var(--text-main)' }}
        >

            {/* Mobile / Half-screen Sidebar Backdrop */}
            {isCompactSidebar && (isSidebarOpen || drawerDragX !== null) && (
                <div
                    onClick={() => setIsSidebarOpen(false)}
                    style={{
                        position: 'fixed', inset: 0,
                        background: `rgba(0,0,0,${(0.65 * drawerBackdropOpacity).toFixed(3)})`,
                        zIndex: 39,
                        backdropFilter: drawerBackdropOpacity > 0.1 ? 'blur(2px)' : 'none',
                        transition: drawerDragX !== null ? 'none' : 'background 0.25s ease',
                        pointerEvents: isSidebarOpen ? 'auto' : 'none'
                    }}
                />
            )}

            {/* Side Navigation — geniş masaüstünde sabit, dar/yarım/mobilde drawer */}
            {!isCompactSidebar && (
            <aside style={{
                display: 'flex', flexDirection: 'column', gap: '8px', padding: '24px 0', width: '260px', height: '100vh', overflowY: 'auto',
                borderRight: '1px solid rgba(77,70,53,0.3)', boxShadow: '4px 0 20px rgba(0,0,0,0.5)', zIndex: 40,
                flexShrink: 0,
                background: isDarkMode ? 'rgba(32,31,31,0.95)' : 'rgba(255,255,255,0.95)', backdropFilter: 'blur(16px)'
            }}>
                {/* Brand Header */}
                <div style={{ padding: '0 20px', marginBottom: '28px' }}>
                    <h1 style={{ fontSize: '22px', fontWeight: 800, color: '#f2ca50', margin: 0 }}>{shopName}</h1>
                </div>

                {/* Navigation Links */}
                <nav style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px', width: '100%' }}>
                    {[
                        { id: 'overview', icon: 'dashboard', label: t('dailyOverview'), route: '/admin' },
                        { id: 'users', icon: 'badge', label: t('staffManagement'), route: '/admin/users' },
                        { id: 'menu', icon: 'restaurant_menu', label: t('menuManagement'), route: '/admin/menu' },
                        enableStockTracking ? { id: 'ingredients', icon: 'inventory_2', label: 'Hammadde & Reçete', route: '/admin/ingredients' } : null,
                        { id: 'tables', icon: 'table_restaurant', label: t('tableManagement'), route: '/admin/tables' },
                        { id: 'reports', icon: 'analytics', label: t('reports'), route: '/admin/reports' },
                        { id: 'expenses', icon: 'payments', label: t('expenseManagement'), route: '/admin/expenses' },
                        { id: 'qrmenu', icon: 'qr_code_2', label: 'Karekod', route: '/admin/qrmenu' },
                        { id: 'secret', icon: 'settings', label: t('adminPanel'), route: '/admin/secret' },
                        { id: 'cashier', icon: 'point_of_sale', label: t('cashierPanel'), route: '/cashier' }
                    ].filter(Boolean).map(item => (
                        <button
                            key={item.id}
                            onClick={() => { navigate(item.route); setActiveTab(item.id); }}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '12px', padding: '11px 20px', margin: '0 10px', borderRadius: '10px',
                                transition: 'all 0.2s', textAlign: 'left', border: 'none', outline: 'none', cursor: 'pointer',
                                background: activeTab === item.id ? 'linear-gradient(90deg, rgba(242,202,80,0.15) 0%, rgba(242,202,80,0.05) 100%)' : 'transparent',
                                color: activeTab === item.id ? '#f2ca50' : 'var(--text-muted)',
                                borderLeft: activeTab === item.id ? '3px solid #f2ca50' : '3px solid transparent',
                                fontWeight: activeTab === item.id ? 700 : 500
                            }}
                            onMouseEnter={(e) => { if (activeTab !== item.id) { e.currentTarget.style.background = 'rgba(255,255,255,0.05)'; e.currentTarget.style.color = 'var(--text-main)'; } }}
                            onMouseLeave={(e) => { if (activeTab !== item.id) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; } }}
                        >
                            <span className="material-symbols-outlined" style={{ fontVariationSettings: activeTab === item.id ? "'FILL' 1" : "'FILL' 0", fontSize: '20px' }}>{item.icon}</span>
                            <span style={{ fontSize: '14px' }}>{item.label}</span>
                        </button>
                    ))}
                </nav>

                {/* User Context Area (Bottom) */}
                <div style={{ padding: '0 20px', marginTop: 'auto', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ width: '36px', height: '36px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#1a1919', background: '#f2ca50', fontSize: '13px' }}>AD</div>
                        <div>
                            <p style={{ fontSize: '13px', fontWeight: 600, margin: 0, color: 'var(--text-main)' }}>Yönetici</p>
                            <p style={{ fontSize: '11px', margin: 0, color: 'var(--text-muted)' }}>V1.5.0 Premium</p>
                        </div>
                    </div>
                </div>
            </aside>
            )}

            {/* Mobile / Half-screen Drawer Sidebar */}
            {isCompactSidebar && (
            <aside style={{
                display: 'flex', flexDirection: 'column', gap: '4px', padding: '20px 0 0 0', width: '280px', height: '100dvh', maxHeight: '100dvh', boxSizing: 'border-box', overflow: 'hidden',
                borderRight: '1px solid rgba(77,70,53,0.3)', boxShadow: (isSidebarOpen || drawerDragX !== null) ? '8px 0 32px rgba(0,0,0,0.6)' : 'none', zIndex: 50,
                position: 'fixed', top: 0, left: 0,
                transform: `translateX(${drawerTranslateX}px)`,
                transition: drawerDragX !== null ? 'none' : 'transform 0.28s cubic-bezier(0.22, 1, 0.36, 1)',
                willChange: 'transform',
                background: isDarkMode ? 'rgba(20,19,19,0.98)' : 'rgba(255,255,255,0.98)', backdropFilter: 'blur(20px)'
            }}>
                <div style={{ padding: '0 20px', marginBottom: '16px', flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h1 style={{ fontSize: '20px', fontWeight: 800, color: '#f2ca50', margin: 0 }}>{shopName}</h1>
                    <button onClick={() => setIsSidebarOpen(false)} style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-muted)', fontSize: '20px', cursor: 'pointer', borderRadius: '8px', width: '36px', height: '36px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
                </div>

                <nav style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', width: '100%', paddingBottom: '8px' }}>
                    {[
                        { id: 'overview', icon: 'dashboard', label: t('dailyOverview'), route: '/admin' },
                        { id: 'users', icon: 'badge', label: t('staffManagement'), route: '/admin/users' },
                        { id: 'menu', icon: 'restaurant_menu', label: t('menuManagement'), route: '/admin/menu' },
                        enableStockTracking ? { id: 'ingredients', icon: 'inventory_2', label: 'Hammadde & Reçete', route: '/admin/ingredients' } : null,
                        { id: 'tables', icon: 'table_restaurant', label: t('tableManagement'), route: '/admin/tables' },
                        { id: 'reports', icon: 'analytics', label: t('reports'), route: '/admin/reports' },
                        { id: 'expenses', icon: 'payments', label: t('expenseManagement'), route: '/admin/expenses' },
                        { id: 'qrmenu', icon: 'qr_code_2', label: 'Karekod', route: '/admin/qrmenu' },
                        { id: 'secret', icon: 'settings', label: t('adminPanel'), route: '/admin/secret' },
                        { id: 'cashier', icon: 'point_of_sale', label: t('cashierPanel'), route: '/cashier' }
                    ].filter(Boolean).map(item => (
                        <button
                            key={item.id}
                            onClick={() => { navigate(item.route); setActiveTab(item.id); setIsSidebarOpen(false); }}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '14px', padding: '13px 20px', margin: '0 10px', borderRadius: '12px',
                                transition: 'all 0.15s', textAlign: 'left', border: 'none', cursor: 'pointer',
                                background: activeTab === item.id ? 'linear-gradient(90deg, rgba(242,202,80,0.18) 0%, rgba(242,202,80,0.06) 100%)' : 'transparent',
                                color: activeTab === item.id ? '#f2ca50' : 'var(--text-muted)',
                                borderLeft: activeTab === item.id ? '3px solid #f2ca50' : '3px solid transparent',
                                fontWeight: activeTab === item.id ? 700 : 500
                            }}
                        >
                            <span className="material-symbols-outlined" style={{ fontVariationSettings: activeTab === item.id ? "'FILL' 1" : "'FILL' 0", fontSize: '22px' }}>{item.icon}</span>
                            <span style={{ fontSize: '15px' }}>{item.label}</span>
                        </button>
                    ))}
                </nav>

                <div style={{ padding: '14px 20px calc(16px + env(safe-area-inset-bottom, 0px))', flexShrink: 0, borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                    <button onClick={handleLogout} style={{
                        width: '100%', display: 'flex', alignItems: 'center', gap: '10px',
                        background: 'rgba(255,82,82,0.1)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.25)',
                        padding: '10px 14px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, cursor: 'pointer'
                    }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>logout</span>
                        {t('logout')}
                    </button>
                </div>
            </aside>
            )}

            {/* Main Content Wrapper */}
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
                {/* Top App Bar */}
                <header style={{
                    display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', padding: '0 24px', height: '64px',
                    position: 'sticky', top: 0, zIndex: 30, boxShadow: '0 4px 20px rgba(0,0,0,0.3)',
                    background: isDarkMode ? 'rgba(32,31,31,0.85)' : 'rgba(255,255,255,0.85)', backdropFilter: 'blur(12px)', borderBottom: '1px solid rgba(77,70,53,0.3)'
                }}>
                    {/* Mobile / Half-screen Menu Toggle */}
                    <button onClick={() => setIsSidebarOpen(true)} style={{ display: isCompactSidebar ? 'block' : 'none', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer' }}>
                        <span className="material-symbols-outlined" style={{ fontSize: '24px' }}>menu</span>
                    </button>

                    {/* Page Title / Context */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{ width: '32px', height: '32px', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(77,70,53,0.3)' }}>
                            {shopLogo ? <img src={shopLogo} alt="Logo" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '8px' }} /> : <span className="material-symbols-outlined" style={{ fontSize: '20px', color: '#f2ca50' }}>storefront</span>}
                        </div>
                        {!isMobile && <h2 style={{ fontSize: '18px', fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>{shopName} - Yönetici Paneli</h2>}
                    </div>

                    {/* Right Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                        {/* Language & Theme Selectors */}
                        <div style={{ display: 'flex', alignItems: 'center' }}>
                            <LanguageSelector />
                        </div>
                        <button onClick={toggleTheme} style={{ padding: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '8px', border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)'}`, background: 'rgba(255,255,255,0.05)', color: 'var(--text-main)', cursor: 'pointer' }} title="Tema Değiştir">
                            <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{isDark ? 'light_mode' : 'dark_mode'}</span>
                        </button>

                        {/* Logout Button */}
                        <button onClick={handleLogout} style={{
                            background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)',
                            padding: '6px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer',
                            display: 'flex', alignItems: 'center', gap: '6px', transition: 'all 0.2s'
                        }} onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.25)'; }} onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.15)'; }}>
                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>logout</span>
                            {!isMobile && <span>{t('logout')}</span>}
                        </button>
                    </div>
                </header>

                {/* Main Scrollable Content Area */}
                <main className="saray-canvas" style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '12px 12px 24px' : '32px', position: 'relative' }}>
                    <div key={activeTab} className="page-enter" style={{ width: '100%' }}>
                        {activeTab === 'overview' && <OverviewPanel isMobile={isMobile} />}
                        
                        {activeTab === 'users' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                                {/* Users Header */}
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '10px' }}>
                                    <h2 style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#f2ca50' }}>👥 {t('staffManagement')}</h2>
                                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                                        <button onClick={fetchSessions} className="saray-btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', fontSize: '13px' }} title="Aktif Cihazları Yenile">
                                            🔄 Cihazlar ({sessions.length}){sessionsUpdatedAt ? ` • ${sessionsUpdatedAt}` : ''}
                                        </button>
                                        <button onClick={() => {
                                            fetch('/api/admin/sessions/reload-all', {
                                                method: 'POST',
                                                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
                                            });
                                        }} className="saray-btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '8px 12px', fontSize: '13px', borderColor: 'rgba(242,202,80,0.45)', color: '#f2ca50' }} title="Bağlı Tüm Cihazlara F5 Gönder">
                                            ⚡ Tümüne F5
                                        </button>
                                        <button onClick={() => setRegisterModal(true)} className="saray-btn-primary" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>person_add</span>
                                            {t('newUser')}
                                        </button>
                                    </div>
                                </div>
                                
                                {users.length === 0 ? (
                                    <div className="glass-panel" style={{ padding: '32px', textAlign: 'center' }}>
                                        <p style={{ color: 'var(--text-muted)', margin: 0 }}>Kullanıcı bulunamadı.</p>
                                    </div>
                                ) : (isMobile || isCompactSidebar) ? (
                                    /* MOBİL / YARIM EKRAN: Kart Görünümü */
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                        {users.map(u => {
                                            const roleMeta = {
                                                admin: { label: 'Admin', color: '#f2ca50', bg: 'rgba(242,202,80,0.12)', icon: 'shield_person' },
                                                waiter: { label: 'Garson', color: '#4edea3', bg: 'rgba(78,222,163,0.12)', icon: 'room_service' },
                                                cashier: { label: 'Kasiyer', color: '#b388ff', bg: 'rgba(179,136,255,0.12)', icon: 'point_of_sale' },
                                                kitchen: { label: 'Mutfak', color: '#ffb4ab', bg: 'rgba(255,180,171,0.12)', icon: 'soup_kitchen' },
                                                courier: { label: 'Kurye', color: '#38bdf8', bg: 'rgba(56,189,248,0.12)', icon: 'two_wheeler' },
                                            }[u.role] || { label: u.role, color: 'var(--text-muted)', bg: 'rgba(255,255,255,0.05)', icon: 'person' };
                                            const userSessions = sessions.filter(s => s.userId === u.id || (s.username === u.username && s.userId !== 0));
                                            return (
                                                <div key={u.id} className="glass-panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                                            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: roleMeta.bg, color: roleMeta.color, border: `1px solid ${roleMeta.color}30`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                                                <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>{roleMeta.icon}</span>
                                                            </div>
                                                            <div>
                                                                <strong style={{ color: 'var(--text-main)', fontSize: '16px', display: 'block' }}>{u.username}</strong>
                                                                <span style={{ fontSize: '12px', fontWeight: 700, color: roleMeta.color, textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '2px', display: 'block' }}>{roleMeta.label}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    {userSessions.length > 0 && (
                                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                                            {userSessions.map(s => (
                                                                <div key={s.sid} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '6px 10px', borderRadius: '8px', background: s.online ? 'rgba(34,197,94,0.1)' : 'rgba(255,255,255,0.04)', border: `1px solid ${s.online ? 'rgba(34,197,94,0.3)' : 'rgba(255,255,255,0.1)'}`, fontSize: '12px' }}>
                                                                    <span style={{ color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                                                        <span>{s.online ? '🟢' : '⚪'}</span>
                                                                        <strong>{s.device}</strong>
                                                                        {s.ip && <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>({s.ip})</span>}
                                                                        {s.isCurrent && <span style={{ color: '#f2ca50', fontSize: '11px', fontWeight: 700 }}>• Bu Cihaz</span>}
                                                                    </span>
                                                                    {!s.isCurrent && (
                                                                        <button
                                                                            onClick={() => handleForceLogout(s.sid, u.username, s.device)}
                                                                            style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.35)', padding: '4px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                                                                        >
                                                                            🚪 Çıkış Yaptır
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                    <div style={{ display: 'grid', gridTemplateColumns: u.role !== 'admin' ? 'repeat(4, 1fr)' : 'repeat(2, 1fr)', gap: '8px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '12px' }}>
                                                        <button onClick={() => setEditingUser(u)} className="saray-btn-secondary" style={{ padding: '8px 4px', fontSize: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%' }}>
                                                            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>key</span>
                                                            <span>Şifre</span>
                                                        </button>
                                                        <button onClick={() => setEditingUsernameUser(u)} className="saray-btn-secondary" style={{ padding: '8px 4px', fontSize: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%' }}>
                                                            <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>edit</span>
                                                            <span>Kullanıcı</span>
                                                        </button>
                                                        {u.role !== 'admin' && (
                                                            <button onClick={() => { setEditingRoleUser(u); setNewRoleInput(u.role); }} className="saray-btn-secondary" style={{ padding: '8px 4px', fontSize: '12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%' }}>
                                                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>badge</span>
                                                                <span>Rol</span>
                                                            </button>
                                                        )}
                                                        {u.role !== 'admin' && (
                                                            <button
                                                                onClick={() => setConfirmModal({ isOpen: true, title: 'Kullanıcıyı Sil', message: `${u.username} silinsin mi?`, onConfirm: () => { handleDeleteUser(u.id); setConfirmModal(p => ({ ...p, isOpen: false })); } })}
                                                                style={{ background: 'rgba(255,82,82,0.12)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '8px 4px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px', height: '100%' }}
                                                            >
                                                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>delete</span>
                                                                <span>Sil</span>
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    /* MASAÜSTÜ: Tablo Görünümü */
                                    <div className="glass-panel" style={{ overflowX: 'auto', padding: '0' }}>
                                        <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                            <thead style={{ background: 'rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                                <tr>
                                                    <th style={{ padding: '16px 24px', textAlign: 'left', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('username')}</th>
                                                    <th style={{ padding: '16px 24px', textAlign: 'left', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Rol</th>
                                                    <th style={{ padding: '16px 24px', textAlign: 'right', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('actions')}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {users.map((u, idx) => {
                                                    const userSessions = sessions.filter(s => s.userId === u.id || (s.username === u.username && s.userId !== 0));
                                                    return (
                                                    <tr key={u.id} style={{ borderBottom: idx === users.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                                        <td style={{ padding: '16px 24px' }}>
                                                            <div>
                                                                <strong style={{ color: 'var(--text-main)', fontSize: '15px' }}>{u.username}</strong>
                                                                {u.role === 'admin' && <span style={{ marginLeft: '12px', fontSize: '12px', fontWeight: 700, padding: '4px 8px', background: 'rgba(242,202,80,0.15)', color: '#f2ca50', border: '1px solid rgba(242,202,80,0.3)', borderRadius: '6px' }}>Admin</span>}
                                                                {u.role === 'waiter' && <span style={{ marginLeft: '12px', fontSize: '12px', fontWeight: 700, padding: '4px 8px', background: 'rgba(78,222,163,0.15)', color: '#4edea3', border: '1px solid rgba(78,222,163,0.3)', borderRadius: '6px' }}>Garson</span>}
                                                                {u.role === 'cashier' && <span style={{ marginLeft: '12px', fontSize: '12px', fontWeight: 700, padding: '4px 8px', background: 'rgba(179,136,255,0.15)', color: '#b388ff', border: '1px solid rgba(179,136,255,0.3)', borderRadius: '6px' }}>Kasiyer</span>}
                                                                {u.role === 'kitchen' && <span style={{ marginLeft: '12px', fontSize: '12px', fontWeight: 700, padding: '4px 8px', background: 'rgba(255,180,171,0.15)', color: '#ffb4ab', border: '1px solid rgba(255,180,171,0.3)', borderRadius: '6px' }}>Mutfak</span>}
                                                                {u.role === 'courier' && <span style={{ marginLeft: '12px', fontSize: '12px', fontWeight: 700, padding: '4px 8px', background: 'rgba(56,189,248,0.15)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.3)', borderRadius: '6px' }}>Kurye</span>}
                                                            </div>
                                                            {userSessions.length > 0 && (
                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginTop: '8px' }}>
                                                                    {userSessions.map(s => (
                                                                        <div key={s.sid} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-muted)' }}>
                                                                            <span>{s.online ? '🟢' : '⚪'}</span>
                                                                            <span style={{ color: 'var(--text-main)', fontWeight: 600 }}>{s.device}</span>
                                                                            {s.ip && <span>({s.ip})</span>}
                                                                            {s.isCurrent ? (
                                                                                <span style={{ color: '#f2ca50', fontWeight: 700 }}>• Bu Cihaz</span>
                                                                            ) : (
                                                                                <button
                                                                                    onClick={() => handleForceLogout(s.sid, u.username, s.device)}
                                                                                    style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.35)', padding: '2px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                                                                                >
                                                                                    🚪 Çıkış Yaptır
                                                                                </button>
                                                                            )}
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td style={{ padding: '16px 24px', color: 'var(--text-muted)', fontSize: '14px', textTransform: 'capitalize' }}>{u.role}</td>
                                                        <td style={{ padding: '16px 24px', textAlign: 'right' }}>
                                                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                                                                <button onClick={() => setEditingUser(u)} className="saray-btn-secondary" style={{ padding: '6px 12px', fontSize: '13px' }}>{t('passwordChange')}</button>
                                                                <button onClick={() => setEditingUsernameUser(u)} className="saray-btn-secondary" style={{ padding: '6px 12px', fontSize: '13px' }}>{t('usernameChange')}</button>
                                                                {u.role !== 'admin' && (
                                                                    <button onClick={() => { setEditingRoleUser(u); setNewRoleInput(u.role); }} className="saray-btn-secondary" style={{ padding: '6px 12px', fontSize: '13px' }}>{t('roleChange') || 'Rol Değiştir'}</button>
                                                                )}
                                                                {u.role !== 'admin' && (
                                                                    <button
                                                                        onClick={() => { setConfirmModal({ isOpen: true, title: 'Kullanıcıyı Sil', message: `${u.username} isimli kullanıcıyı silmek istediğinize emin misiniz?`, onConfirm: () => { handleDeleteUser(u.id); setConfirmModal(prev => ({ ...prev, isOpen: false })); } }); }}
                                                                        style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '6px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }}
                                                                        onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.25)'; }}
                                                                        onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.15)'; }}
                                                                    >{t('delete')}</button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                {/* Modal Modals Content Below */}
                                {registerModal && (
                                    <div style={{
                                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                                        background: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000
                                    }}>
                                        <div onClick={(e) => e.stopPropagation()} className={`app-card ${!isDarkMode && 'bg-light-surface text-light-on-surface'}`} style={{ width: '90%', maxWidth: '400px' }}>
                                            <h3 className="mb-md">➕ {t('newUser')}</h3>
                                            <form onSubmit={handleRegister}>
                                                <input
                                                    type="text"
                                                    placeholder={t('username')}
                                                    value={newUserForm.username}
                                                    onChange={e => setNewUserForm({ ...newUserForm, username: e.target.value })}
                                                    required
                                                    className="w-full mb-sm p-2 rounded border border-outline-variant/30 bg-surface-container text-on-surface"
                                                    style={!isDarkMode ? { backgroundColor: '#fff', color: '#000', borderColor: '#ccc' } : { color: '#fff' }}
                                                />
                                                <input
                                                    type="password"
                                                    placeholder={t('password')}
                                                    value={newUserForm.password}
                                                    onChange={e => setNewUserForm({ ...newUserForm, password: e.target.value })}
                                                    required
                                                    className="w-full mb-sm p-2 rounded border border-outline-variant/30 bg-surface-container text-on-surface"
                                                    style={!isDarkMode ? { backgroundColor: '#fff', color: '#000', borderColor: '#ccc' } : { color: '#fff' }}
                                                />
                                                <select
                                                    value={newUserForm.role}
                                                    onChange={e => setNewUserForm({ ...newUserForm, role: e.target.value })}
                                                    className="w-full mb-sm p-2 rounded border border-outline-variant/30 bg-surface-container text-on-surface"
                                                    style={!isDarkMode ? { backgroundColor: '#fff', color: '#000', borderColor: '#ccc' } : { color: '#fff' }}
                                                >
                                                    <option value="admin">{t('admin')} / Yönetici</option>
                                                    <option value="cashier">{t('cashier')} / Kasiyer</option>
                                                    <option value="waiter">{t('waiter')} / Garson</option>
                                                    <option value="kitchen">{t('kitchen')} / Mutfak</option>
                                                    <option value="courier">Kurye</option>
                                                </select>
                                                <div className="flex-between mt-sm">
                                                    <button type="button" onClick={() => setRegisterModal(false)} className="app-btn app-btn-secondary">{t('cancel')}</button>
                                                    <button type="submit" className="app-btn app-btn-success">{t('save')}</button>
                                                </div>
                                            </form>
                                        </div>
                                    </div>
                                )}

                                {editingUser && (
                                    <div style={{
                                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                                        background: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000
                                    }}>
                                        <div className={`app-card ${!isDarkMode && 'bg-light-surface text-light-on-surface'}`} style={{ minWidth: '350px' }}>
                                            <h3 className="mb-md">{t('passwordChange')}</h3>
                                            <form onSubmit={handleUpdatePassword}>
                                                <input
                                                    type="password"
                                                    placeholder="Yeni Şifre"
                                                    value={newPassword}
                                                    onChange={e => setNewPassword(e.target.value)}
                                                    required
                                                    className="w-full mb-sm p-2 rounded border border-outline-variant/30 bg-surface-container text-on-surface"
                                                    style={!isDarkMode ? { backgroundColor: '#fff', color: '#000', borderColor: '#ccc' } : { color: '#fff' }}
                                                />
                                                <div className="flex-between mt-sm">
                                                    <button type="button" onClick={() => setEditingUser(null)} className="app-btn app-btn-secondary">{t('cancel')}</button>
                                                    <button type="submit" className="app-btn app-btn-success">{t('update')}</button>
                                                </div>
                                            </form>
                                        </div>
                                    </div>
                                )}

                                {editingUsernameUser && (
                                    <div style={{
                                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                                        background: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000
                                    }}>
                                        <div className={`app-card ${!isDarkMode && 'bg-light-surface text-light-on-surface'}`} style={{ minWidth: '350px' }}>
                                            <h3 className="mb-md">{t('usernameChange')}</h3>
                                            <form onSubmit={handleUpdateUsername}>
                                                <input
                                                    type="text"
                                                    placeholder={t('username')}
                                                    value={newUsernameInput}
                                                    onChange={e => setNewUsernameInput(e.target.value)}
                                                    required
                                                    className="w-full mb-sm p-2 rounded border border-outline-variant/30 bg-surface-container text-on-surface"
                                                    style={!isDarkMode ? { backgroundColor: '#fff', color: '#000', borderColor: '#ccc' } : { color: '#fff' }}
                                                />
                                                <div className="flex-between mt-sm">
                                                    <button type="button" onClick={() => setEditingUsernameUser(null)} className="app-btn app-btn-secondary">{t('cancel')}</button>
                                                    <button type="submit" className="app-btn app-btn-success">{t('update')}</button>
                                                </div>
                                            </form>
                                        </div>
                                    </div>
                                )}

                                {/* Role Change Modal */}
                                {editingRoleUser && (
                                    <div style={{
                                        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                                        background: 'rgba(0,0,0,0.8)', display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000
                                    }}>
                                        <div className={`app-card ${!isDarkMode && 'bg-light-surface text-light-on-surface'}`} style={{ minWidth: '350px' }}>
                                            <h3 className="mb-md">Rol Değiştir: {editingRoleUser.username}</h3>
                                            <form onSubmit={handleUpdateRole}>
                                                <select
                                                    value={newRoleInput}
                                                    onChange={e => setNewRoleInput(e.target.value)}
                                                    required
                                                    className="w-full mb-sm p-2 rounded border border-outline-variant/30 bg-surface-container text-on-surface"
                                                    style={!isDarkMode ? { backgroundColor: '#fff', color: '#000', borderColor: '#ccc' } : { color: '#fff' }}
                                                >
                                                    <option value="admin">{t('admin') || 'Yönetici'}</option>
                                                    <option value="cashier">{t('cashier') || 'Kasiyer'}</option>
                                                    <option value="waiter">{t('waiter') || 'Garson'}</option>
                                                    <option value="kitchen">{t('kitchen') || 'Mutfak'}</option>
                                                    <option value="courier">Kurye</option>
                                                </select>
                                                <div className="flex-between mt-sm">
                                                    <button type="button" onClick={() => setEditingRoleUser(null)} className="app-btn app-btn-secondary">{t('cancel')}</button>
                                                    <button type="submit" className="app-btn app-btn-success">{t('update')}</button>
                                                </div>
                                            </form>
                                        </div>
                                    </div>
                                )}
                            </div>

                        )}

                        {activeTab === 'menu' && <MenuManagement isMobile={isMobile} setConfirmModal={setConfirmModal} confirmModal={confirmModal} t={t} />}
                        {activeTab === 'ingredients' && <IngredientsManagement isMobile={isMobile} setConfirmModal={setConfirmModal} t={t} />}
                        {activeTab === 'tables' && <TableManagement isMobile={isMobile} setConfirmModal={setConfirmModal} confirmModal={confirmModal} t={t} />}
                        {activeTab === 'reports' && <ReportsPanel isMobile={isMobile} isCompact={isCompactSidebar} setConfirmModal={setConfirmModal} confirmModal={confirmModal} />}
                        {activeTab === 'expenses' && <ExpensesManagement isMobile={isMobile} setConfirmModal={setConfirmModal} confirmModal={confirmModal} />}
                        {activeTab === 'qrmenu' && <QRMenuManagement isMobile={isMobile} />}
                        {activeTab === 'secret' && <GeneralSettings isMobile={isMobile} isCompact={isCompactSidebar} setConfirmModal={setConfirmModal} confirmModal={confirmModal} isDarkMode={isDarkMode} />}
                    </div>
                </main>


            </div>
            {/* CONFIRMATION MODAL */}
            <ConfirmationModal
                isOpen={confirmModal.isOpen}
                title={confirmModal.title}
                message={confirmModal.message}
                onConfirm={confirmModal.onConfirm}
                onCancel={() => setConfirmModal({ ...confirmModal, isOpen: false })}
                singleButton={confirmModal.singleButton}
            />

            {/* LİSANS MODAL (Ctrl+Shift+M) */}
            {showLicenseModal && (
                <div
                    className="modal-overlay"
                    style={{ zIndex: 9999 }}
                    onClick={(e) => { if (e.target === e.currentTarget) setShowLicenseModal(false); }}
                >
                    <div className="app-card modal-content" style={{
                        width: '480px', maxWidth: '95vw',
                        borderTop: '3px solid var(--accent-color)',
                        boxShadow: '0 24px 64px rgba(0,0,0,0.6)'
                    }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.1rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <h3 style={{ margin: 0, fontSize: '1.1rem' }}>🔑 Lisans Yönetimi</h3>
                                <span style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '6px',
                                    padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 700,
                                    background: licModalStatus === 'GECERLI' ? 'rgba(78,222,163,0.14)' : 'rgba(255,82,82,0.15)',
                                    color: licModalStatus === 'GECERLI' ? '#4edea3' : '#ff5252',
                                    border: `1px solid ${licModalStatus === 'GECERLI' ? 'rgba(78,222,163,0.35)' : 'rgba(255,82,82,0.35)'}`
                                }}>
                                    <span className={`live-pulse-dot ${licModalStatus === 'GECERLI' ? '' : 'danger'}`} />
                                    {licModalStatus === 'GECERLI' ? 'AKTİF' : licModalStatus}
                                </span>
                            </div>
                            <button
                                onClick={() => setShowLicenseModal(false)}
                                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: '1.4rem', cursor: 'pointer', lineHeight: 1 }}
                            >×</button>
                        </div>

                        <div style={{ marginBottom: '1.1rem' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Aktif Lisans Anahtarı</span>
                                <div style={{ display: 'flex', gap: '6px' }}>
                                    {licModalCurrentKey && (
                                        <button
                                            type="button"
                                            onClick={() => {
                                                navigator.clipboard?.writeText(licModalCurrentKey);
                                                setLicModalCopied(true);
                                                setTimeout(() => setLicModalCopied(false), 1800);
                                            }}
                                            style={{
                                                background: licModalCopied ? 'rgba(78,222,163,0.18)' : 'rgba(255,255,255,0.06)',
                                                color: licModalCopied ? '#4edea3' : 'var(--text-main)',
                                                border: '1px solid rgba(255,255,255,0.12)',
                                                borderRadius: '6px', padding: '3px 8px', fontSize: '11px', fontWeight: 600, cursor: 'pointer'
                                            }}
                                        >
                                            {licModalCopied ? '✓ Kopyalandı!' : '📋 Kopyala'}
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        onClick={handleLicModalCheck}
                                        disabled={licModalChecking}
                                        style={{
                                            background: 'rgba(242,202,80,0.12)', color: '#f2ca50',
                                            border: '1px solid rgba(242,202,80,0.3)',
                                            borderRadius: '6px', padding: '3px 8px', fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                                            display: 'inline-flex', alignItems: 'center', gap: '4px'
                                        }}
                                    >
                                        <span className={licModalChecking ? 'spin-anim' : ''}>🔄</span>
                                        {licModalChecking ? 'Kontrol...' : 'Şimdi Doğrula'}
                                    </button>
                                </div>
                            </div>
                            <div style={{
                                background: 'var(--bg-body)',
                                border: licModalChecking ? '1px solid #4edea3' : '1px solid rgba(242,202,80,0.35)',
                                boxShadow: licModalChecking ? '0 0 16px rgba(78,222,163,0.25)' : '0 0 12px rgba(242,202,80,0.08)',
                                borderRadius: '8px',
                                padding: '0.75rem 1rem',
                                fontFamily: 'monospace',
                                fontSize: '1.05rem',
                                fontWeight: 700,
                                letterSpacing: '0.12em',
                                color: licModalCurrentKey ? 'var(--accent-color)' : 'var(--text-muted)',
                                userSelect: 'all',
                                transition: 'all 0.3s ease'
                            }}>
                                {licModalCurrentKey || '— Lisans anahtarı bulunamadı —'}
                            </div>
                            {(licModalCihazId || licModalExpiry) && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '8px', fontSize: '11px', color: 'var(--text-muted)' }}>
                                    {licModalCihazId && <span>Cihaz: <code style={{ color: 'var(--text-main)' }}>{licModalCihazId.slice(0, 16)}...</code></span>}
                                    {licModalExpiry && <span>Bitiş: <strong style={{ color: '#4edea3' }}>{licModalExpiry}</strong></span>}
                                </div>
                            )}
                        </div>

                        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: '1.1rem' }}>
                            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.6rem' }}>Yeni Lisans Anahtarı Gir</div>
                            <form onSubmit={handleLicModalUpdate} style={{ display: 'flex', gap: '0.6rem' }}>
                                <input
                                    type="text"
                                    value={licModalKey}
                                    onChange={e => setLicModalKey(licFormatKey(e.target.value))}
                                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                                    maxLength={24}
                                    disabled={licModalLoading}
                                    autoComplete="off"
                                    spellCheck={false}
                                    autoFocus
                                    className="saray-input"
                                    style={{
                                        flex: 1,
                                        fontFamily: 'monospace',
                                        letterSpacing: '0.1em',
                                        textTransform: 'uppercase'
                                    }}
                                />
                                <button
                                    type="submit"
                                    className="saray-btn-primary"
                                    disabled={licModalLoading || !licModalKey}
                                    style={{ whiteSpace: 'nowrap' }}
                                >
                                    <span className={licModalLoading ? 'spin-anim' : ''}>{licModalLoading ? '⏳' : '🔄'}</span>
                                    {licModalLoading ? 'Doğrulanıyor...' : 'Güncelle'}
                                </button>
                            </form>

                            {licModalMsg.text && (
                                <div className="anim-fade-in-up" style={{
                                    marginTop: '0.75rem',
                                    padding: '0.6rem 0.9rem',
                                    borderRadius: '8px',
                                    fontSize: '0.875rem',
                                    background: licModalMsg.type === 'success' ? 'rgba(46,204,113,0.12)' : 'rgba(231,76,60,0.12)',
                                    borderLeft: `3px solid ${licModalMsg.type === 'success' ? '#2ecc71' : '#e74c3c'}`,
                                    color: licModalMsg.type === 'success' ? '#2ecc71' : '#e74c3c'
                                }}>
                                    {licModalMsg.text}
                                </div>
                            )}
                        </div>

                        <div style={{ marginTop: '1.1rem', fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                            ESC veya dışarı tıklayarak kapat
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

function MenuManagement({ isMobile, setConfirmModal, confirmModal, t }) {
    const settings = useSettings();
    const shopType = settings?.shopType;
    const enableStockTracking = settings?.enableStockTracking ?? true;
    const [categories, setCategories] = useState([]);
    const [products, setProducts] = useState([]);
    const [newCat, setNewCat] = useState('');
    const [newProd, setNewProd] = useState({ name: '', price: '', description: '', ingredientsText: '', CategoryId: '', stock: '', costPrice: '', unit: 'piece', barcode: '', imageUrl: '' });
    const [selectedCategory, setSelectedCategory] = useState(null);

    // Pagination & Search States
    const [currentPage, setCurrentPage] = useState(1);
    const [totalPages, setTotalPages] = useState(1);
    const [searchQuery, setSearchQuery] = useState('');
    
    // ... (rest of state)
    const [editModalOpen, setEditModalOpen] = useState(false);
    const [editingProduct, setEditingProduct] = useState(null);

    // Reçete/İçindekiler yönetimi (düzenleme modalı içinde)
    const [editRecipeItems, setEditRecipeItems] = useState([]);
    const [allIngredients, setAllIngredients] = useState([]);
    const [editRecipeForm, setEditRecipeForm] = useState({ IngredientId: '', quantity: '', unit: 'g' });
    const [recipeLoading, setRecipeLoading] = useState(false);

    // Yeni ürün ekleme formu için geçici reçete
    const [newProdRecipe, setNewProdRecipe] = useState([]);
    const [newProdRecipeForm, setNewProdRecipeForm] = useState({ IngredientId: '', quantity: '', unit: 'g' });

    useEffect(() => {
        fetch('/api/categories', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        }).then(res => res.json()).then(data => setCategories(Array.isArray(data) ? data : []));
        fetchProducts(1, null, '');
        // Hammadde listesini yükle (hem ekleme hem düzenleme formu için)
        fetch('/api/ingredients', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        }).then(r => r.json()).then(d => setAllIngredients(Array.isArray(d) ? d : [])).catch(() => {});
    }, []);

    const token = localStorage.getItem('token');
    
    const fetchProducts = (page = 1, catId = selectedCategory, search = searchQuery) => {
        const query = `?page=${page}&limit=20${search ? `&search=${encodeURIComponent(search)}` : ''}${catId ? `&categoryId=${catId}` : ''}`;
        fetch(`/api/products${query}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        }).then(res => res.json()).then(data => {
            if (data && data.products) {
                setProducts(data.products);
                setTotalPages(data.totalPages);
                setCurrentPage(data.currentPage);
            } else {
                setProducts(Array.isArray(data) ? data : []);
            }
        });
    };
    
    const fetchData = () => fetchProducts(currentPage, selectedCategory, searchQuery);

    const addCategory = (e) => {
        e.preventDefault();
        fetch('/api/categories', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ name: newCat })
        }).then(() => {
            setNewCat('');
            fetchData();
        });
    };

    const deleteCategory = (id) => {
        setConfirmModal({
            isOpen: true,
            title: t('confirm'),
            message: t('confirmDeleteCategory'),
            onConfirm: () => {
                fetch(`/api/categories/${id}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
                })
                    .then(async res => {
                        if (!res.ok) {
                            const data = await res.json();
                            throw new Error(data.error || t('deleteFail'));
                        }
                        return res.json();
                    })
                    .then(() => {
                        fetchData();
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                        if (selectedCategory === id) setSelectedCategory(null);
                    })
                    .catch(err => {
                        setConfirmModal({
                            isOpen: true,
                            title: t('error'),
                            message: err.message,
                            onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                            singleButton: true
                        });
                    });
            },
            singleButton: false
        });
    };

    const updateCategoryTone = async (catId, tone) => {
        try {
            // Anında UI güncellemesi için optimistik state değişimi
            setCategories(prev => prev.map(c => c.id === catId ? { ...c, tone } : c));
            
            const res = await fetch(`/api/categories/${catId}/tone`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: JSON.stringify({ tone })
            });
            if (!res.ok) throw new Error('Ton güncellenemedi');
        } catch (err) {
            console.error('[Tone]', err.message);
        }
    };

    const moveCategory = (index, direction) => {
        if (direction === -1 && index === 0) return;
        if (direction === 1 && index === categories.length - 1) return;

        const newCats = [...categories];
        const temp = newCats[index];
        newCats[index] = newCats[index + direction];
        newCats[index + direction] = temp;
        
        setCategories(newCats);

        const orderedIds = newCats.map(c => c.id);
        fetch('/api/categories/reorder', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ orderedIds })
        });
    };

    const addProduct = (e) => {
        e.preventDefault();
        const payload = {
            ...newProd,
            unit: newProd.unit || 'piece',
            ingredientsText: newProd.ingredientsText || '',
            price: parseFloat(newProd.price),
            stock: parseInt(newProd.stock) || 0,
            costPrice: parseFloat(newProd.costPrice) || 0,
            barcode: newProd.barcode || null,
            imageUrl: newProd.imageUrl || null
        };
        fetch('/api/products', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(payload)
        })
            .then(res => res.json())
            .then(data => {
                if (data.id) {
                    // Geçici reçete öğelerini kaydet
                    if (newProdRecipe.length > 0) {
                        Promise.all(newProdRecipe.map(item =>
                            fetch(`/api/products/${data.id}/recipe`, {
                                method: 'POST',
                                headers: {
                                    'Content-Type': 'application/json',
                                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                                },
                                body: JSON.stringify(item)
                            })
                        )).catch(err => console.error('Reçete kayıt hatası:', err));
                    }
                    setProducts(prevProducts => [...prevProducts, data]);
                    setNewProd({ name: '', price: '', description: '', CategoryId: '', stock: '', costPrice: '', unit: 'piece', barcode: '', imageUrl: '' });
                    setNewProdRecipe([]);
                    setNewProdRecipeForm({ IngredientId: '', quantity: '', unit: 'g' });
                    setConfirmModal({
                        isOpen: true,
                        title: t('success'),
                        message: t('productAdded'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                } else {
                    setConfirmModal({
                        isOpen: true,
                        title: t('error'),
                        message: t('productAddError'),
                        onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                        singleButton: true
                    });
                }
                fetchData(); // Refresh data to ensure consistency
            })
            .catch(err => {
                console.error(err);
                setConfirmModal({
                    isOpen: true,
                    title: t('error'),
                    message: t('productAddException'),
                    onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                    singleButton: true
                });
            });
    };

    const moveProduct = (index, direction) => {
        if (direction === -1 && index === 0) return;
        if (direction === 1 && index === products.length - 1) return;

        const newProds = [...products];
        const temp = newProds[index];
        newProds[index] = newProds[index + direction];
        newProds[index + direction] = temp;
        
        setProducts(newProds);

        const orderedIds = newProds.map(p => p.id);
        const offset = (currentPage - 1) * 20;
        fetch('/api/products/reorder', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ orderedIds, offset })
        });
    };

    const toggleFeatured = async (product, checked) => {
        try {
            await fetch(`/api/products/${product.id}`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                 
                body: JSON.stringify({ isFeatured: checked, featuredOrder: checked ? Date.now() : 0 })
            });
            fetchProducts(currentPage);
        } catch (error) {
            console.error('Error updating featured status:', error);
        }
    };

    const deleteProduct = (id) => {
        setConfirmModal({
            isOpen: true,
            title: t('confirm'),
            message: t('confirmDeleteProduct'),
            onConfirm: () => {
                fetch(`/api/products/${id}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
                })
                    .then(async res => {
                        if (!res.ok) {
                            const data = await res.json();
                            throw new Error(data.error || t('deleteFail'));
                        }
                        return res.json();
                    })
                    .then(() => {
                        fetchData();
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    })
                    .catch(err => {
                        setConfirmModal({
                            isOpen: true,
                            title: t('error'),
                            message: err.message,
                            onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                            singleButton: true
                        });
                    });
            },
            singleButton: false
        });
    };

    const handleImageUpload = async (file, isEditing) => {
        if (!file) return;
        const formData = new FormData();
        formData.append('image', file);
        try {
            const res = await fetch('/api/products/upload-image', {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` },
                body: formData
            });
            const data = await res.json();
            if (data.success) {
                if (isEditing) {
                    setEditingProduct(prev => ({ ...prev, imageUrl: data.imageUrl }));
                } else {
                    setNewProd(prev => ({ ...prev, imageUrl: data.imageUrl }));
                }
            } else {
                alert(data.error || 'Resim yüklenemedi');
            }
        } catch (err) {
            alert('Bağlantı hatası');
        }
    };

    const openEditModal = (product) => {
        setEditingProduct({ ...product });
        setEditModalOpen(true);
        // Reçete verilerini çek
        setRecipeLoading(true);
        setEditRecipeItems([]);
        setEditRecipeForm({ IngredientId: '', quantity: '', unit: 'g' });
        Promise.all([
            fetch(`/api/products/${product.id}/recipe`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            }).then(r => r.json()),
            fetch('/api/ingredients', {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            }).then(r => r.json())
        ]).then(([recipe, ings]) => {
            setEditRecipeItems(Array.isArray(recipe) ? recipe : []);
            setAllIngredients(Array.isArray(ings) ? ings : []);
            setRecipeLoading(false);
        }).catch(() => setRecipeLoading(false));
    };

    const addRecipeItem = () => {
        if (!editRecipeForm.IngredientId || !editRecipeForm.quantity || !editingProduct) return;
        fetch(`/api/products/${editingProduct.id}/recipe`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(editRecipeForm)
        })
            .then(r => r.json())
            .then(item => {
                if (item.id) {
                    setEditRecipeItems(prev => {
                        const exists = prev.findIndex(x => x.IngredientId === item.IngredientId);
                        if (exists >= 0) {
                            const next = [...prev];
                            next[exists] = item;
                            return next;
                        }
                        return [...prev, item];
                    });
                    setEditRecipeForm({ IngredientId: '', quantity: '', unit: 'g' });
                }
            });
    };

    const removeRecipeItem = (ingredientId) => {
        if (!editingProduct) return;
        fetch(`/api/products/${editingProduct.id}/recipe/${ingredientId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        }).then(r => r.json()).then(() => {
            setEditRecipeItems(prev => prev.filter(x => x.IngredientId !== ingredientId));
        });
    };

    const handleEditSave = () => {
        if (!editingProduct) return;
        authFetch(`/api/products/${editingProduct.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                name: editingProduct.name,
                price: parseFloat(editingProduct.price),
                stock: parseInt(editingProduct.stock),
                costPrice: parseFloat(editingProduct.costPrice),
                CategoryId: editingProduct.CategoryId,
                unit: editingProduct.unit,
                barcode: editingProduct.barcode || null,
                imageUrl: editingProduct.imageUrl || null,
                description: editingProduct.description || null,
                ingredientsText: editingProduct.ingredientsText || ''
            })
        }).then(async res => {
            if (!res.ok) throw new Error(t('updateFail'));
            fetchData();
            setEditModalOpen(false);
            setEditingProduct(null);
        }).catch(err => {
            alert(err.message);
        });
    };

    const toggleCategory = (catId) => {
        const newCatId = selectedCategory === catId ? null : catId;
        setSelectedCategory(newCatId);
        setCurrentPage(1);
        fetchProducts(1, newCatId, searchQuery);
    };

    const handleSearchChange = (e) => {
        const value = e.target.value;
        setSearchQuery(value);
    };

    useEffect(() => {
        const timer = setTimeout(() => {
            fetchProducts(1, selectedCategory, searchQuery);
        }, 400);
        return () => clearTimeout(timer);
    }, [searchQuery]);

    // Local filter array can just be products themselves because backend does the filtering now!
    const filteredProducts = products;

    const selectedCategoryName = modules => {
        const cat = categories.find(c => c.id === selectedCategory);
        return cat ? `(${cat.name})` : '';
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px' }}>
            {/* ÜST KISIM: KATEGORİLER VE ÜRÜN GİRİŞİ */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 2fr', gap: '24px' }}>
                {/* KATEGORİLER */}
                <div className="glass-panel" style={{ padding: '24px' }}>
                    <h3 style={{ margin: '0 0 16px 0', color: '#f2ca50', fontSize: '18px' }}>{t('categories')}</h3>
                    <form onSubmit={addCategory} style={{ display: 'flex', gap: '12px', marginBottom: '24px' }}>
                        <input
                            type="text" placeholder={t('categoryName')} value={newCat} onChange={e => setNewCat(e.target.value)} required
                            className="saray-input" style={{ flex: 1 }}
                        />
                        <button type="submit" className="saray-btn-primary">{t('add')}</button>
                    </form>
                    <div style={{ maxHeight: '400px', overflowY: 'auto', paddingRight: '8px' }}>
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {categories.map((cat, idx) => (
                                <li
                                    key={cat.id}
                                    style={{
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                        padding: '12px 16px', borderRadius: '12px', cursor: 'pointer', transition: 'all 0.2s',
                                        background: selectedCategory === cat.id ? 'rgba(242,202,80,0.15)' : 'rgba(255,255,255,0.05)',
                                        border: selectedCategory === cat.id ? '1px solid rgba(242,202,80,0.3)' : '1px solid transparent'
                                    }}
                                    onClick={() => toggleCategory(cat.id)}
                                >
                                    <span style={{ fontWeight: selectedCategory === cat.id ? 700 : 500, color: selectedCategory === cat.id ? '#f2ca50' : 'var(--text-main)', fontSize: '15px' }}>
                                        {cat.name}
                                    </span>
                                    <div onClick={(e) => e.stopPropagation()} style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                        {/* QR Ton Seçici */}
                                        <div style={{ display: 'flex', gap: '4px', marginRight: '4px' }} title="QR Menü renk tonu">
                                            <button
                                                onClick={() => updateCategoryTone(cat.id, 'none')}
                                                title="Canlı Zümrüt (Varsayılan)"
                                                style={{
                                                    width: 22, height: 22, borderRadius: '50%', border: 'none', cursor: 'pointer', padding: 0,
                                                    background: '#10b981',
                                                    outline: cat.tone === 'none' || !cat.tone ? '2.5px solid #e0e3e5' : 'none',
                                                    outlineOffset: '2px',
                                                    opacity: cat.tone === 'none' || !cat.tone ? 1 : 0.45,
                                                    transition: 'all 0.15s'
                                                }}
                                            />
                                            <button
                                                onClick={() => updateCategoryTone(cat.id, 'cold')}
                                                title="Soğuk Ton (Mavi)"
                                                style={{
                                                    width: 22, height: 22, borderRadius: '50%', border: 'none', cursor: 'pointer', padding: 0,
                                                    background: '#38bdf8',
                                                    outline: cat.tone === 'cold' ? '2.5px solid #8ed5ff' : 'none',
                                                    outlineOffset: '2px',
                                                    opacity: cat.tone === 'cold' ? 1 : 0.45,
                                                    transition: 'all 0.15s'
                                                }}
                                            />
                                            <button
                                                onClick={() => updateCategoryTone(cat.id, 'warm')}
                                                title="Sıcak Ton (Turuncu)"
                                                style={{
                                                    width: 22, height: 22, borderRadius: '50%', border: 'none', cursor: 'pointer', padding: 0,
                                                    background: '#f59e0b',
                                                    outline: cat.tone === 'warm' ? '2.5px solid #fbbf24' : 'none',
                                                    outlineOffset: '2px',
                                                    opacity: cat.tone === 'warm' ? 1 : 0.45,
                                                    transition: 'all 0.15s'
                                                }}
                                            />
                                        </div>
                                        <button onClick={() => moveCategory(idx, -1)} disabled={idx === 0} className="saray-btn-secondary" style={{ padding: '4px 8px', minWidth: '32px' }}>↑</button>
                                        <button onClick={() => moveCategory(idx, 1)} disabled={idx === categories.length - 1} className="saray-btn-secondary" style={{ padding: '4px 8px', minWidth: '32px' }}>↓</button>
                                        <button onClick={() => deleteCategory(cat.id)} style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '6px 12px', borderRadius: '8px', fontSize: '12px', fontWeight: 600, cursor: 'pointer', marginLeft: '4px' }}>{t('delete')}</button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    </div>
                </div>

                {/* ÜRÜN GİRİŞİ */}
                <div className="glass-panel" style={{ padding: '24px' }}>
                    <h3 style={{ margin: '0 0 24px 0', color: '#f2ca50', fontSize: '18px' }}>{t('addProduct')} {selectedCategory ? categories.find(c => c.id === selectedCategory)?.name : ''}</h3>
                    <form onSubmit={addProduct} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, 1fr)', gap: '16px' }}>
                            {shopType === 'patisserie' && (
                                <input
                                    type="text" placeholder={t('productName')} value={newProd.name} onChange={e => setNewProd({ ...newProd, name: e.target.value })} required
                                    className="saray-input"
                                />
                            )}
                            <select
                                value={newProd.CategoryId} onChange={e => setNewProd({ ...newProd, CategoryId: e.target.value })} required
                                className="saray-input"
                            >
                                <option value="">{shopType === 'patisserie' ? t('selectType') : t('selectCategory')}</option>
                                {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.name}</option>)}
                            </select>
                            {shopType !== 'patisserie' && (
                                <input
                                    type="text" placeholder={t('productName')} value={newProd.name} onChange={e => setNewProd({ ...newProd, name: e.target.value })} required
                                    className="saray-input"
                                />
                            )}
                            {shopType === 'patisserie' && (
                                <select
                                    value={newProd.unit} onChange={e => setNewProd({ ...newProd, unit: e.target.value })}
                                    className="saray-input"
                                >
                                    <option value="piece">{t('unit_piece')}</option>
                                    <option value="kg">{t('unit_kg')}</option>
                                    <option value="hour">{t('unit_hour')}</option>
                                </select>
                            )}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(5, 1fr)', gap: '12px' }}>
                            <input
                                type="number" placeholder={t('price')} value={newProd.price} onChange={e => setNewProd({ ...newProd, price: e.target.value })} required
                                className="saray-input"
                            />
                            <input
                                type="number" placeholder={t('cost')} value={newProd.costPrice} onChange={e => setNewProd({ ...newProd, costPrice: e.target.value })}
                                className="saray-input"
                            />
                            <input
                                type="text" placeholder={t('barcode')} value={newProd.barcode} onChange={e => setNewProd({ ...newProd, barcode: e.target.value })}
                                className="saray-input"
                            />
                            <input
                                type="number" placeholder={t('stock')} value={newProd.stock} onChange={e => setNewProd({ ...newProd, stock: e.target.value })}
                                className="saray-input"
                            />
                            {shopType !== 'patisserie' && (
                                <select
                                    value={newProd.unit} onChange={e => setNewProd({ ...newProd, unit: e.target.value })}
                                    className="saray-input"
                                >
                                    <option value="piece">{t('unit_piece_label')}</option>
                                    <option value="kg">{t('unit_kg_label')}</option>
                                    <option value="g">{t('unit_gram_label')}</option>
                                    <option value="portion">{t('unit_portion_label')}</option>
                                    <option value="hour">{t('unit_hour_label')}</option>
                                </select>
                            )}
                        </div>
                        <div style={{ display: 'flex', gap: '12px', alignItems: 'center', marginTop: '8px' }}>
                            <input
                                type="text" placeholder="Resim URL (isteğe bağlı)" value={newProd.imageUrl || ''} onChange={e => setNewProd({ ...newProd, imageUrl: e.target.value })}
                                className="saray-input" style={{ flex: 1 }}
                            />
                            <button type="button" className="saray-btn-secondary" onClick={() => document.getElementById('newProdImageInput').click()} style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>image</span> Resim
                            </button>
                            <input id="newProdImageInput" type="file" accept="image/*" style={{ display: 'none' }} onChange={e => handleImageUpload(e.target.files[0], false)} />
                            {newProd.imageUrl && <img src={newProd.imageUrl} alt="preview" style={{ height: '44px', width: '44px', objectFit: 'cover', borderRadius: '8px' }} />}
                            <button type="submit" className="saray-btn-primary" style={{ padding: '0 32px' }}>{t('add')}</button>
                        </div>
                        <div style={{ marginTop: '4px' }}>
                            <textarea
                                placeholder="Açıklama (isteğe bağlı) — QR Menü ve Google Menüde gösterilir"
                                value={newProd.description || ''}
                                onChange={e => setNewProd({ ...newProd, description: e.target.value })}
                                className="saray-input"
                                rows={2}
                                style={{ width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: '14px', lineHeight: '1.5' }}
                            />
                        </div>

                        {/* ── ÜRÜN EKLEME FORMU: REÇETE / İÇİNDEKİLER ── */}
                        <div style={{ marginTop: '12px', padding: '14px', background: 'rgba(242,202,80,0.04)', border: '1px solid rgba(242,202,80,0.15)', borderRadius: '10px' }}>
                            <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', fontWeight: 700, color: '#f2ca50', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>menu_book</span>
                                Reçete / İçindekiler <span style={{ fontSize: '11px', color: '#8a8070', fontWeight: 400 }}>(isteğe bağlı)</span>
                            </h4>

                            {/* Yeni hammadde ekleme */}
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                                <select
                                    className="saray-input"
                                    value={newProdRecipeForm.IngredientId}
                                    onChange={e => setNewProdRecipeForm({ ...newProdRecipeForm, IngredientId: e.target.value })}
                                    style={{ flex: 2, minWidth: '120px', fontSize: '13px' }}
                                >
                                    <option value="">Hammadde Seç</option>
                                    {allIngredients.filter(ing => !newProdRecipe.some(r => String(r.IngredientId) === String(ing.id))).map(ing => (
                                        <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                                    ))}
                                </select>
                                <input
                                    type="number"
                                    className="saray-input"
                                    placeholder="Miktar"
                                    value={newProdRecipeForm.quantity}
                                    onChange={e => setNewProdRecipeForm({ ...newProdRecipeForm, quantity: e.target.value })}
                                    style={{ flex: 1, minWidth: '70px', fontSize: '13px' }}
                                />
                                <select
                                    className="saray-input"
                                    value={newProdRecipeForm.unit}
                                    onChange={e => setNewProdRecipeForm({ ...newProdRecipeForm, unit: e.target.value })}
                                    style={{ width: '70px', fontSize: '13px' }}
                                >
                                    <option value="g">g</option>
                                    <option value="kg">kg</option>
                                    <option value="ml">ml</option>
                                    <option value="litre">litre</option>
                                    <option value="piece">adet</option>
                                </select>
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (!newProdRecipeForm.IngredientId || !newProdRecipeForm.quantity) return;
                                        setNewProdRecipe(prev => [...prev, { ...newProdRecipeForm }]);
                                        setNewProdRecipeForm({ IngredientId: '', quantity: '', unit: 'g' });
                                    }}
                                    disabled={!newProdRecipeForm.IngredientId || !newProdRecipeForm.quantity}
                                    className="saray-btn-primary"
                                    style={{
                                        padding: '8px 14px', fontSize: '13px',
                                        opacity: newProdRecipeForm.IngredientId && newProdRecipeForm.quantity ? 1 : 0.4,
                                        display: 'flex', alignItems: 'center', gap: '4px'
                                    }}
                                >
                                    <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>add</span>
                                    Ekle
                                </button>
                            </div>

                            {/* Eklenen geçici içindekiler listesi */}
                            {newProdRecipe.length > 0 && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '12px' }}>
                                    {newProdRecipe.map((item, idx) => {
                                        const ingName = allIngredients.find(i => String(i.id) === String(item.IngredientId))?.name || 'Hammadde';
                                        return (
                                            <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px' }}>
                                                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#f2ca50', flexShrink: 0 }} />
                                                <span style={{ flex: 1, fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>{ingName}</span>
                                                <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{item.quantity} {item.unit}</span>
                                                <button
                                                    type="button"
                                                    onClick={() => setNewProdRecipe(prev => prev.filter((_, i) => i !== idx))}
                                                    style={{ background: 'rgba(255,82,82,0.1)', border: '1px solid rgba(255,82,82,0.2)', borderRadius: '6px', padding: '3px 6px', cursor: 'pointer', color: '#ff5252', fontSize: '12px', display: 'flex', alignItems: 'center' }}
                                                >
                                                    <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>close</span>
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px dashed rgba(242,202,80,0.3)' }}>
                                <span style={{ fontSize: '13px', fontWeight: 600, color: '#f2ca50', display: 'block', marginBottom: '6px' }}>Müşteriye Gösterilecek İçindekiler <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Karekod Menüde görünür)</span></span>
                                <textarea
                                    className="saray-input"
                                    rows={2}
                                    style={{ resize: 'vertical', fontFamily: 'inherit', fontSize: '13px', lineHeight: '1.5', width: '100%' }}
                                    value={newProd.ingredientsText || ''}
                                    onChange={e => setNewProd({ ...newProd, ingredientsText: e.target.value })}
                                    placeholder="Örn: Un, Şeker, Süt, Tereyağı..."
                                />
                            </div>
                        </div>
                    </form>
                </div>
            </div>

            {/* ALT KISIM: ÜRÜNLER LİSTESİ */}
            {/* ALT KISIM: ÜRÜNLER LİSTESİ */}
            <div>
                <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'stretch' : 'center', gap: '12px', marginBottom: '16px' }}>
                    <h3 style={{ margin: 0, color: '#f2ca50', fontSize: '18px' }}>{t('addedProducts')} {selectedCategory ? categories.find(c => c.id === selectedCategory)?.name : ''}</h3>
                    <div style={{ position: 'relative', width: isMobile ? '100%' : '300px' }}>
                        <input
                            type="text"
                            placeholder={"🔍 " + t('searchPlaceholder')}
                            value={searchQuery}
                            onChange={handleSearchChange}
                            className="saray-input"
                            style={{ width: '100%' }}
                        />
                    </div>
                </div>

                {isMobile ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        {filteredProducts.map((prod, index) => (
                            <div key={prod.id} className="glass-panel" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                        {prod.imageUrl && <img src={prod.imageUrl} alt={prod.name} style={{ width: '48px', height: '48px', borderRadius: '8px', objectFit: 'cover' }} />}
                                        <div>
                                            <strong style={{ color: 'var(--text-main)', fontSize: '16px', display: 'block' }}>{prod.name}</strong>
                                            <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{prod.Category ? prod.Category.name : '-'}</span>
                                            {prod.barcode && <span style={{ fontSize: '11px', color: '#8e8e8e', display: 'block', marginTop: '2px' }}>{prod.barcode}</span>}
                                        </div>
                                    </div>
                                    <div style={{ textAlign: 'right' }}>
                                        <div style={{ color: '#f2ca50', fontWeight: 800, fontSize: '18px' }}>{prod.price} TL</div>
                                        {enableStockTracking && (
                                            <span style={{
                                                display: 'inline-block', marginTop: '4px', fontSize: '12px', fontWeight: 600, padding: '2px 6px', borderRadius: '6px',
                                                background: prod.stock <= 5 ? 'rgba(255,82,82,0.15)' : 'rgba(78,222,163,0.15)',
                                                color: prod.stock <= 5 ? '#ff5252' : '#4edea3',
                                                border: prod.stock <= 5 ? '1px solid rgba(255,82,82,0.3)' : '1px solid rgba(78,222,163,0.3)'
                                            }}>
                                                {prod.stock || 0} {prod.unit === 'kg' ? 'kg' : prod.unit === 'hour' ? 'sa' : 'ad'}
                                            </span>
                                        )}
                                    </div>
                                </div>
                                <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center', marginTop: '4px', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '12px' }}>
                                    <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', background: prod.isFeatured ? 'rgba(242,202,80,0.15)' : 'rgba(255,255,255,0.05)', border: prod.isFeatured ? '1px solid rgba(242,202,80,0.3)' : '1px solid transparent', padding: '6px 10px', borderRadius: '8px', transition: 'all 0.2s' }}>
                                        <input type="checkbox" checked={prod.isFeatured} onChange={(e) => toggleFeatured(prod, e.target.checked)} style={{ display: 'none' }} />
                                        <span className="material-symbols-outlined" style={{ fontSize: '18px', color: prod.isFeatured ? '#f2ca50' : 'var(--text-muted)', fontVariationSettings: prod.isFeatured ? "'FILL' 1" : "'FILL' 0" }}>star</span>
                                    </label>
                                    
                                    <div style={{ display: 'flex', gap: '4px' }}>
                                        <button onClick={() => moveProduct(index, -1)} disabled={index === 0} className="saray-btn-secondary" style={{ padding: '6px 8px', minWidth: 'auto' }}><span className="material-symbols-outlined" style={{ fontSize: '18px' }}>arrow_upward</span></button>
                                        <button onClick={() => moveProduct(index, 1)} disabled={index === filteredProducts.length - 1} className="saray-btn-secondary" style={{ padding: '6px 8px', minWidth: 'auto' }}><span className="material-symbols-outlined" style={{ fontSize: '18px' }}>arrow_downward</span></button>
                                    </div>
                                    
                                    <button onClick={() => openEditModal(prod)} className="saray-btn-secondary" style={{ padding: '6px 12px', fontSize: '13px', flex: 1 }}>{t('edit')}</button>
                                    <button onClick={() => deleteProduct(prod.id)} style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '6px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>{t('delete')}</button>
                                </div>
                            </div>
                        ))}
                        {filteredProducts.length === 0 && (
                            <div className="glass-panel" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                Ürün bulunamadı.
                            </div>
                        )}
                        {totalPages > 1 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px', background: 'rgba(255,255,255,0.02)', borderRadius: '12px' }}>
                                <button onClick={() => fetchProducts(currentPage - 1)} disabled={currentPage === 1} className="saray-btn-secondary">
                                    {t('previous')}
                                </button>
                                <span style={{ fontSize: '14px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                    {currentPage} / {totalPages}
                                </span>
                                <button onClick={() => fetchProducts(currentPage + 1)} disabled={currentPage === totalPages} className="saray-btn-secondary">
                                    {t('next')}
                                </button>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="glass-panel" style={{ overflowX: 'auto', padding: '0' }}>
                        <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead style={{ background: 'rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                <tr>
                                    <th style={{ padding: '16px 24px', textAlign: 'left', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('productName')}</th>
                                    <th style={{ padding: '16px 24px', textAlign: 'left', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('category')}</th>
                                    <th style={{ padding: '16px 24px', textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('price')}</th>
                                    {enableStockTracking && <th style={{ padding: '16px 24px', textAlign: 'center', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('stock')}</th>}
                                    <th style={{ padding: '16px 24px', textAlign: 'right', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('actions')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredProducts.map((prod, index) => (
                                    <tr key={prod.id} style={{ borderBottom: index === filteredProducts.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                        <td style={{ padding: '16px 24px' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                {prod.imageUrl && <img src={prod.imageUrl} alt={prod.name} style={{ width: '32px', height: '32px', borderRadius: '6px', objectFit: 'cover' }} />}
                                                <strong style={{ color: 'var(--text-main)', fontSize: '15px' }}>{prod.name}</strong>
                                                {prod.barcode && <span style={{ fontSize: '11px', color: 'var(--text-muted)', background: 'rgba(255,255,255,0.1)', padding: '2px 6px', borderRadius: '4px' }}>{prod.barcode}</span>}
                                            </div>
                                        </td>
                                        <td style={{ padding: '16px 24px', color: 'var(--text-muted)', fontSize: '14px' }}>
                                            {prod.Category ? prod.Category.name : '-'}
                                            <div style={{ fontSize: '11px', color: '#8e8e8e', marginTop: '4px' }}>{t('cost')}: {prod.costPrice || 0}</div>
                                        </td>
                                        <td style={{ padding: '16px 24px', textAlign: 'center', color: '#f2ca50', fontWeight: 700, fontSize: '15px' }}>
                                            {prod.price} TL
                                        </td>
                                        {enableStockTracking && (
                                            <td style={{ padding: '16px 24px', textAlign: 'center' }}>
                                                <span style={{
                                                    fontSize: '13px', fontWeight: 600, padding: '4px 8px', borderRadius: '6px',
                                                    background: prod.stock <= 5 ? 'rgba(255,82,82,0.15)' : 'rgba(78,222,163,0.15)',
                                                    color: prod.stock <= 5 ? '#ff5252' : '#4edea3',
                                                    border: prod.stock <= 5 ? '1px solid rgba(255,82,82,0.3)' : '1px solid rgba(78,222,163,0.3)'
                                                }}>
                                                    {prod.stock || 0} {prod.unit === 'kg' ? 'kg' : prod.unit === 'hour' ? 'sa' : 'adet'}
                                                </span>
                                            </td>
                                        )}
                                        <td style={{ padding: '16px 24px', textAlign: 'right' }}>
                                            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center' }}>
                                                <label style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', background: prod.isFeatured ? 'rgba(242,202,80,0.15)' : 'rgba(255,255,255,0.05)', border: prod.isFeatured ? '1px solid rgba(242,202,80,0.3)' : '1px solid transparent', padding: '6px 10px', borderRadius: '8px', transition: 'all 0.2s' }}>
                                                    <input type="checkbox" checked={prod.isFeatured} onChange={(e) => toggleFeatured(prod, e.target.checked)} style={{ display: 'none' }} />
                                                    <span className="material-symbols-outlined" style={{ fontSize: '16px', color: prod.isFeatured ? '#f2ca50' : 'var(--text-muted)', fontVariationSettings: prod.isFeatured ? "'FILL' 1" : "'FILL' 0" }}>star</span>
                                                </label>
                                                
                                                <div style={{ display: 'flex', gap: '4px' }}>
                                                    <button onClick={() => moveProduct(index, -1)} disabled={index === 0} className="saray-btn-secondary" style={{ padding: '6px 8px', minWidth: 'auto' }}><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>arrow_upward</span></button>
                                                    <button onClick={() => moveProduct(index, 1)} disabled={index === filteredProducts.length - 1} className="saray-btn-secondary" style={{ padding: '6px 8px', minWidth: 'auto' }}><span className="material-symbols-outlined" style={{ fontSize: '16px' }}>arrow_downward</span></button>
                                                </div>
                                                
                                                <button onClick={() => openEditModal(prod)} className="saray-btn-secondary" style={{ padding: '6px 12px', fontSize: '13px' }}>{t('edit')}</button>
                                                <button onClick={() => deleteProduct(prod.id)} style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '6px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }} onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.25)'; }} onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.15)'; }}>{t('delete')}</button>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {filteredProducts.length === 0 && (
                                    <tr>
                                        <td colSpan={enableStockTracking ? 5 : 4} style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                            Ürün bulunamadı.
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                        {totalPages > 1 && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 24px', borderTop: '1px solid rgba(77,70,53,0.3)', background: 'rgba(255,255,255,0.02)' }}>
                                <button onClick={() => fetchProducts(currentPage - 1)} disabled={currentPage === 1} className="saray-btn-secondary">
                                    {t('previous')}
                                </button>
                                <span style={{ fontSize: '14px', color: 'var(--text-muted)', fontWeight: 600 }}>
                                    {t('page')} {currentPage} / {totalPages}
                                </span>
                                <button onClick={() => fetchProducts(currentPage + 1)} disabled={currentPage === totalPages} className="saray-btn-secondary">
                                    {t('next')}
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            <ConfirmationModal
                isOpen={editModalOpen}
                title={t('editProduct')}
                message=""
                onConfirm={handleEditSave}
                onCancel={() => setEditModalOpen(false)}
            >
                {editingProduct && (
                    <div className="flex-col gap-sm">
                        <label>
                            <span style={{ fontSize: '0.9rem' }}>{t('productNameLabel')}</span>
                            <input
                                type="text"
                                className="app-input"
                                value={editingProduct.name}
                                onChange={e => setEditingProduct({ ...editingProduct, name: e.target.value })}
                            />
                        </label>
                        <div style={{ display: 'flex', gap: '1rem' }}>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>{t('priceLabel')}</span>
                                <input
                                    type="number"
                                    className="app-input"
                                    value={editingProduct.price}
                                    onChange={e => setEditingProduct({ ...editingProduct, price: e.target.value })}
                                />
                            </label>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>{t('costLabel')}</span>
                                <input
                                    type="number"
                                    className="app-input"
                                    value={editingProduct.costPrice}
                                    onChange={e => setEditingProduct({ ...editingProduct, costPrice: e.target.value })}
                                />
                            </label>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>{t('barcodeLabel')}</span>
                                <input
                                    type="text"
                                    className="app-input"
                                    value={editingProduct.barcode || ''}
                                    onChange={e => setEditingProduct({ ...editingProduct, barcode: e.target.value })}
                                />
                            </label>
                        </div>
                        <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>Resim URL</span>
                                <input
                                    type="text"
                                    className="app-input"
                                    value={editingProduct.imageUrl || ''}
                                    onChange={e => setEditingProduct({ ...editingProduct, imageUrl: e.target.value })}
                                />
                            </label>
                            <button type="button" className="app-btn app-btn-secondary" style={{ marginTop: '1.2rem' }} onClick={() => document.getElementById('editProdImageInput').click()}>
                                📁 Yükle
                            </button>
                            <input id="editProdImageInput" type="file" accept="image/*" style={{ display: 'none' }} onChange={e => handleImageUpload(e.target.files[0], true)} />
                            {editingProduct.imageUrl && <img src={editingProduct.imageUrl} alt="preview" style={{ height: '38px', width: '38px', objectFit: 'cover', borderRadius: '4px', marginTop: '1.2rem' }} />}
                        </div>
                        <div style={{ display: 'flex', gap: '1rem' }}>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>{t('stockLabel')}</span>
                                <input
                                    type="number"
                                    className="app-input"
                                    value={editingProduct.stock}
                                    onChange={e => setEditingProduct({ ...editingProduct, stock: e.target.value })}
                                />
                            </label>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>{shopType === 'patisserie' ? t('typeLabel') : t('categories')}</span>
                                <select
                                    className="app-input"
                                    value={editingProduct.CategoryId}
                                    onChange={e => setEditingProduct({ ...editingProduct, CategoryId: e.target.value })}
                                >
                                    <option value="">{shopType === 'patisserie' ? t('selectType') : t('selectCategoryLabel')}</option>
                                    {categories.map(cat => (
                                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                                    ))}
                                </select>
                            </label>
                            <label style={{ flex: 1 }}>
                                <span style={{ fontSize: '0.9rem' }}>Birim</span>
                                <select
                                    className="app-input"
                                    value={editingProduct.unit || 'piece'}
                                    onChange={e => setEditingProduct({ ...editingProduct, unit: e.target.value })}
                                >
                                    {shopType === 'patisserie' ? (
                                        <>
                                            <option value="piece">{t('unit_piece_label')}</option>
                                            <option value="kg">{t('unit_kg_label')}</option>
                                            <option value="hour">{t('unit_hour_label')}</option>
                                        </>
                                    ) : (
                                        <>
                                            <option value="piece">{t('unit_piece_label')}</option>
                                            <option value="kg">{t('unit_kg_label')}</option>
                                            <option value="g">{t('unit_gram_label')}</option>
                                            <option value="portion">{t('unit_portion_label')}</option>
                                            <option value="hour">{t('unit_hour_label')}</option>
                                        </>
                                    )}
                                </select>
                            </label>
                        </div>
                        <label>
                            <span style={{ fontSize: '0.9rem' }}>Açıklama <span style={{ fontSize: '11px', color: '#9ca3af' }}>(QR Menü ve Google Menüde gösterilir)</span></span>
                            <textarea
                                className="app-input"
                                rows={3}
                                style={{ resize: 'vertical', fontFamily: 'inherit', fontSize: '14px', lineHeight: '1.5', width: '100%' }}
                                value={editingProduct?.description || ''}
                                onChange={e => setEditingProduct({ ...editingProduct, description: e.target.value })}
                                placeholder="Ürün açıklaması girin..."
                            />
                        </label>

                        {/* ── REÇETE / İÇİNDEKİLER YÖNETİMİ ── */}
                        <div style={{ marginTop: '8px', padding: '14px', background: 'rgba(242,202,80,0.04)', border: '1px solid rgba(242,202,80,0.15)', borderRadius: '10px' }}>
                            <h4 style={{ margin: '0 0 12px 0', fontSize: '14px', fontWeight: 700, color: '#f2ca50', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>menu_book</span>
                                Reçete / İçindekiler
                            </h4>

                            {recipeLoading ? (
                                <div style={{ textAlign: 'center', padding: '12px 0', color: 'var(--text-muted)', fontSize: '13px' }}>Yükleniyor...</div>
                            ) : (
                                <>
                                    {/* Yeni hammadde ekleme */}
                                    <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-end', flexWrap: 'wrap' }}>
                                        <select
                                            className="app-input"
                                            value={editRecipeForm.IngredientId}
                                            onChange={e => setEditRecipeForm({ ...editRecipeForm, IngredientId: e.target.value })}
                                            style={{ flex: 2, minWidth: '120px', fontSize: '13px', padding: '7px 8px' }}
                                        >
                                            <option value="">Hammadde Seç</option>
                                            {allIngredients.filter(ing => !editRecipeItems.some(r => r.IngredientId === ing.id)).map(ing => (
                                                <option key={ing.id} value={ing.id}>{ing.name} ({ing.unit})</option>
                                            ))}
                                        </select>
                                        <input
                                            type="number"
                                            className="app-input"
                                            placeholder="Miktar"
                                            value={editRecipeForm.quantity}
                                            onChange={e => setEditRecipeForm({ ...editRecipeForm, quantity: e.target.value })}
                                            style={{ flex: 1, minWidth: '70px', fontSize: '13px', padding: '7px 8px' }}
                                        />
                                        <select
                                            className="app-input"
                                            value={editRecipeForm.unit}
                                            onChange={e => setEditRecipeForm({ ...editRecipeForm, unit: e.target.value })}
                                            style={{ width: '70px', fontSize: '13px', padding: '7px 8px' }}
                                        >
                                            <option value="g">g</option>
                                            <option value="kg">kg</option>
                                            <option value="ml">ml</option>
                                            <option value="litre">litre</option>
                                            <option value="piece">adet</option>
                                        </select>
                                        <button
                                            type="button"
                                            onClick={addRecipeItem}
                                            disabled={!editRecipeForm.IngredientId || !editRecipeForm.quantity}
                                            style={{
                                                padding: '7px 14px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                                                background: editRecipeForm.IngredientId && editRecipeForm.quantity ? '#f2ca50' : 'rgba(255,255,255,0.08)',
                                                color: editRecipeForm.IngredientId && editRecipeForm.quantity ? '#1a1200' : 'var(--text-muted)',
                                                fontWeight: 700, fontSize: '13px', transition: 'all 0.2s',
                                                display: 'flex', alignItems: 'center', gap: '4px'
                                            }}
                                        >
                                            <span className="material-symbols-outlined" style={{ fontSize: '16px' }}>add</span>
                                            Ekle
                                        </button>
                                    </div>

                                    {/* Mevcut içindekiler listesi */}
                                    {editRecipeItems.length > 0 ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '12px' }}>
                                            {editRecipeItems.map(item => (
                                                <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '8px' }}>
                                                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#f2ca50', flexShrink: 0 }} />
                                                    <span style={{ flex: 1, fontSize: '13px', fontWeight: 600, color: 'var(--text-main)' }}>{item.Ingredient?.name || 'Hammadde'}</span>
                                                    <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{item.quantity} {item.unit}</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeRecipeItem(item.IngredientId)}
                                                        style={{ background: 'rgba(255,82,82,0.1)', border: '1px solid rgba(255,82,82,0.2)', borderRadius: '6px', padding: '3px 6px', cursor: 'pointer', color: '#ff5252', fontSize: '12px', display: 'flex', alignItems: 'center' }}
                                                    >
                                                        <span className="material-symbols-outlined" style={{ fontSize: '14px' }}>close</span>
                                                    </button>
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div style={{ textAlign: 'center', padding: '8px 0', color: 'var(--text-muted)', fontSize: '12px', marginTop: '10px' }}>
                                            Henüz içindekiler eklenmemiş
                                        </div>
                                    )}
                                </>
                            )}

                            <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px dashed rgba(242,202,80,0.3)' }}>
                                <span style={{ fontSize: '13px', fontWeight: 600, color: '#f2ca50', display: 'block', marginBottom: '6px' }}>Müşteriye Gösterilecek İçindekiler <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>(Karekod Menüde görünür)</span></span>
                                <textarea
                                    className="app-input"
                                    rows={2}
                                    style={{ resize: 'vertical', fontFamily: 'inherit', fontSize: '13px', lineHeight: '1.5', width: '100%' }}
                                    value={editingProduct?.ingredientsText || ''}
                                    onChange={e => setEditingProduct({ ...editingProduct, ingredientsText: e.target.value })}
                                    placeholder="Örn: Un, Şeker, Süt, Tereyağı..."
                                />
                            </div>
                        </div>
                    </div>
                )}
            </ConfirmationModal>
        </div>
    );
}

function TableManagement({ isMobile, setConfirmModal, confirmModal, t }) {
    const { allowTakeaway, allowGelAl, tableZones, updateBulkSettings } = useSettings();
    const [tables, setTables] = useState([]);
    const [newTable, setNewTable] = useState('');
    const [tableType, setTableType] = useState('regular'); // 'regular', 'takeaway', 'gelal'
    const [selectedZone, setSelectedZone] = useState('Salon');
    const [newZone, setNewZone] = useState('');
    const [showZoneModal, setShowZoneModal] = useState(false);

    useEffect(() => {
        fetchTables();
    }, []);

    useEffect(() => {
        if (tableZones && tableZones.length > 0 && !tableZones.includes(selectedZone)) {
            setSelectedZone(tableZones[0]);
        }
    }, [tableZones]);

    function fetchTables() {
        fetch('/api/tables', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(res => res.json())
            .then(data => {
                if (Array.isArray(data)) {
                    const sortedData = [...data].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
                    setTables(sortedData);
                } else {
                    setTables([]);
                }
            })
            .catch(() => setTables([]));
    };

    const addTable = (e) => {
        e.preventDefault();
        let tableName = newTable.trim();
        
        // Sadece rakam girildiyse otomatik ön ek ekle
        if (/^\d+$/.test(tableName)) {
            if (tableType === 'takeaway') {
                tableName = `Paket ${tableName}`;
            } else if (tableType === 'gelal') {
                tableName = `Gel-Al ${tableName}`;
            } else {
                const zonePrefix = (selectedZone && selectedZone !== 'Salon') ? selectedZone : 'Masa';
                tableName = `${zonePrefix} ${tableName}`;
            }
        } else {
            // Normal metin girildiyse (Eski mantıkla devam, sadece PAKET SERVİS yerine Paket diyelim)
            if (tableType === 'takeaway' && !tableName.toUpperCase().includes('PAKET')) {
                tableName = `Paket ${tableName}`;
            } else if (tableType === 'gelal' && !tableName.toUpperCase().includes('GEL-AL') && !tableName.toUpperCase().includes('GEL AL')) {
                tableName = `Gel-Al ${tableName}`;
            }
        }

        fetch('/api/tables', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify({ name: tableName, zone: tableType === 'regular' ? (selectedZone || 'Salon') : null })
        }).then(() => {
            setNewTable('');
            fetchTables();
        });
    };

    const deleteTable = (id) => {
        setConfirmModal({
            isOpen: true,
            title: t('confirm'),
            message: t('deleteTableConfirm'),
            onConfirm: () => {
                fetch(`/api/tables/${id}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
                })
                    .then(() => {
                        fetchTables();
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    });
            },
            singleButton: false
        });
    };

    const addZone = async () => {
        if (!newZone.trim()) return;
        const currentZones = tableZones || ['Salon'];
        if (currentZones.includes(newZone.trim())) return;
        
        const updatedZones = [...currentZones, newZone.trim()];
        await updateBulkSettings({ tableZones: JSON.stringify(updatedZones) });
        setNewZone('');
    };

    const deleteZone = async (zoneToDelete) => {
        if (zoneToDelete === 'Salon') return; // Cannot delete default zone
        const currentZones = tableZones || ['Salon'];
        const updatedZones = currentZones.filter(z => z !== zoneToDelete);
        await updateBulkSettings({ tableZones: JSON.stringify(updatedZones) });
        if (selectedZone === zoneToDelete) {
            setSelectedZone('Salon');
        }
    };

    const regularTables = tables.filter(t => !t.name.toUpperCase().includes('PAKET') && !t.name.toUpperCase().includes('GEL-AL') && !t.name.toUpperCase().includes('GEL AL'));
    const takeawayTables = tables.filter(t => t.name.toUpperCase().includes('PAKET'));
    const gelalTables = tables.filter(t => t.name.toUpperCase().includes('GEL-AL') || t.name.toUpperCase().includes('GEL AL'));

    const zonesList = tableZones && tableZones.length > 0 ? tableZones : ['Salon'];

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h2>{t('tableManagement')}</h2>
                <button 
                    onClick={() => setShowZoneModal(!showZoneModal)} 
                    className="app-btn app-btn-secondary"
                    style={{ padding: '0.5rem 1rem' }}
                >
                    {showZoneModal ? 'Bölgeleri Gizle' : 'Bölge Yönetimi'}
                </button>
            </div>

            {showZoneModal && (
                <div style={{
                    background: 'var(--bg-card)',
                    border: '1px solid var(--accent-color)',
                    borderRadius: '16px',
                    padding: '1.5rem',
                    marginBottom: '2rem',
                    boxShadow: '0 4px 24px rgba(0,0,0,0.18)'
                }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.25rem' }}>
                        <span style={{ fontSize: '1.4rem' }}>🗂️</span>
                        <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--accent-color)', fontWeight: 700 }}>Bölgeleri Yönet</h3>
                    </div>

                    {/* Yeni bölge ekleme */}
                    <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.25rem' }}>
                        <input
                            type="text"
                            value={newZone}
                            onChange={(e) => setNewZone(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && addZone()}
                            placeholder="Yeni Bölge Adı (Örn: Bahçe, Teras, VIP...)"
                            style={{
                                flex: 1,
                                padding: '0.65rem 1rem',
                                borderRadius: '10px',
                                border: '1px solid var(--border-color)',
                                background: 'var(--bg-input)',
                                color: 'var(--text-main)',
                                fontSize: '0.95rem'
                            }}
                        />
                        <button
                            onClick={addZone}
                            className="app-btn app-btn-success"
                            style={{ borderRadius: '10px', padding: '0.65rem 1.4rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                        >
                            ＋ Ekle
                        </button>
                    </div>

                    {/* Mevcut bölgeler */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                        {zonesList.map(zone => (
                            <div key={zone} style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.5rem',
                                padding: '0.45rem 0.9rem',
                                borderRadius: '20px',
                                background: zone === 'Salon' ? 'rgba(var(--accent-rgb, 255,165,0), 0.15)' : 'var(--bg-secondary)',
                                border: zone === 'Salon' ? '1.5px solid var(--accent-color)' : '1px solid var(--border-color)',
                                fontSize: '0.92rem',
                                fontWeight: zone === 'Salon' ? 700 : 500,
                                color: 'var(--text-main)',
                                transition: 'all 0.2s'
                            }}>
                                <span>{zone === 'Salon' ? '🏠' : '📍'}</span>
                                <span>{zone}</span>
                                {zone !== 'Salon' && (
                                    <button
                                        onClick={() => deleteZone(zone)}
                                        title={`${zone} bölgesini sil`}
                                        style={{
                                            background: 'transparent',
                                            border: 'none',
                                            color: 'var(--danger-color)',
                                            cursor: 'pointer',
                                            fontSize: '1rem',
                                            lineHeight: 1,
                                            padding: '0 2px',
                                            marginLeft: '2px',
                                            opacity: 0.8,
                                            transition: 'opacity 0.2s'
                                        }}
                                        onMouseEnter={e => e.currentTarget.style.opacity = 1}
                                        onMouseLeave={e => e.currentTarget.style.opacity = 0.8}
                                    >×</button>
                                )}
                            </div>
                        ))}
                    </div>

                    <p style={{ marginTop: '1rem', marginBottom: 0, fontSize: '0.8rem', color: 'var(--text-muted)', opacity: 0.7 }}>
                        💡 "Salon" bölgesi varsayılan olup silinemez. Yeni masa eklerken bölge seçebilirsiniz.
                    </p>
                </div>
            )}

            <form onSubmit={addTable} style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', gap: '1rem', marginTop: '1rem', marginBottom: '2rem' }}>
                <select
                    value={tableType}
                    onChange={(e) => setTableType(e.target.value)}
                    style={{ width: 'auto', flex: '0 0 140px' }}
                >
                    <option value="regular">{t('tableName')}</option>
                    {allowTakeaway && <option value="takeaway">{t('takeawayModule')}</option>}
                    {allowGelAl && <option value="gelal">{t('gelAlModule')}</option>}
                </select>
                {tableType === 'regular' && (
                    <select
                        value={selectedZone}
                        onChange={(e) => setSelectedZone(e.target.value)}
                        style={{ width: 'auto', flex: '0 0 140px' }}
                    >
                        {zonesList.map(z => <option key={z} value={z}>{z}</option>)}
                    </select>
                )}
                <input
                    type="text"
                    placeholder={tableType === 'regular' ? t('tableName') : tableType === 'takeaway' ? t('takeawayModule') : t('gelAlModule')}
                    value={newTable}
                    onChange={e => {
                        let val = e.target.value;
                        if (val.length > 0 && /^\d+$/.test(val)) {
                            if (tableType === 'takeaway') {
                                val = `Paket ${val}`;
                            } else if (tableType === 'gelal') {
                                val = `Gel-Al ${val}`;
                            } else {
                                const zonePrefix = (selectedZone && selectedZone !== 'Salon') ? selectedZone : 'Masa';
                                val = `${zonePrefix} ${val}`;
                            }
                        }
                        setNewTable(val);
                    }}
                    required
                    style={{ flex: 1 }}
                />
                <button type="submit" className="app-btn app-btn-success">{t('add')}</button>
            </form>

            {zonesList.map(zone => {
                const tablesInZone = regularTables.filter(t => (t.zone || 'Salon') === zone);
                if (tablesInZone.length === 0) return null;
                
                return (
                    <div key={zone}>
                        <h3 style={{ marginBottom: '1rem', color: 'var(--accent-color)', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>
                            {zone} Masaları
                        </h3>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
                            {tablesInZone.map(table => (
                                <div key={table.id} className="app-card" style={{ padding: '1rem', textAlign: 'center', position: 'relative' }}>
                                    <h3 style={{ marginBottom: '0.5rem' }}>{table.name}</h3>
                                    <span style={{ fontSize: '0.8rem', color: table.status === 'occupied' ? 'var(--danger-color)' : 'var(--success-color)' }}>
                                        {table.status === 'occupied' ? 'Dolu' : 'Boş'}
                                    </span>
                                    <button
                                        onClick={() => deleteTable(table.id)}
                                        style={{
                                            position: 'absolute', top: '5px', right: '5px',
                                            background: 'transparent', color: 'var(--danger-color)', fontSize: '1.2rem', border: 'none', cursor: 'pointer'
                                        }}>
                                        ×
                                    </button>
                                </div>
                            ))}
                        </div>
                    </div>
                );
            })}

            {allowTakeaway && (
                <>
                    <h3 style={{ marginBottom: '1rem', color: 'var(--accent-color)', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>{t('takeawayModule')}</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
                        {takeawayTables.map(table => (
                            <div key={table.id} className="app-card" style={{ padding: '1rem', textAlign: 'center', position: 'relative' }}>
                                <h3 style={{ marginBottom: '0.5rem' }}>{table.name}</h3>
                                <span style={{ fontSize: '0.8rem', color: table.status === 'occupied' ? 'var(--danger-color)' : 'var(--success-color)' }}>
                                    {table.status === 'occupied' ? t('occupied') : t('empty')}
                                </span>
                                <button
                                    onClick={() => deleteTable(table.id)}
                                    style={{
                                        position: 'absolute', top: '5px', right: '5px',
                                        background: 'transparent', color: 'var(--danger-color)', fontSize: '1.2rem', border: 'none', cursor: 'pointer'
                                    }}>
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                </>
            )}

            {allowGelAl && (
                <>
                    <h3 style={{ marginBottom: '1rem', color: '#8e44ad', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem' }}>Gel-Al</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '1rem' }}>
                        {gelalTables.map(table => (
                            <div key={table.id} className="app-card" style={{ padding: '1rem', textAlign: 'center', position: 'relative' }}>
                                <h3 style={{ marginBottom: '0.5rem' }}>{table.name}</h3>
                                <span style={{ fontSize: '0.8rem', color: table.status === 'occupied' ? '#e67e22' : 'var(--success-color)' }}>
                                    {table.status === 'occupied' ? 'Hazırlanıyor' : 'Boş'}
                                </span>
                                <button
                                    onClick={() => deleteTable(table.id)}
                                    style={{
                                        position: 'absolute', top: '5px', right: '5px',
                                        background: 'transparent', color: 'var(--danger-color)', fontSize: '1.2rem', border: 'none', cursor: 'pointer'
                                    }}>
                                    ×
                                </button>
                            </div>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

function ReportsPanel({ isMobile, isCompact, setConfirmModal, confirmModal }) {
    const { t } = useLanguage();
    const { allowRevenueReset } = useSettings();
    const { theme } = useTheme();
    const isDarkMode = theme === 'dark';
    const [reportData, setReportData] = useState(null);
    const [yearlyStats, setYearlyStats] = useState([]);
    const getLocalDatetime = (setEndOfDay = false) => {
        const d = new Date();
        if (setEndOfDay) d.setHours(23, 59, 0, 0);
        else d.setHours(0, 0, 0, 0);
        return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    };
    const [startDate, setStartDate] = useState(getLocalDatetime(false));
    const [endDate, setEndDate] = useState(getLocalDatetime(true));
    const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
    const [notification, setNotification] = useState(null);
    const [productSearch, setProductSearch] = useState('');
    const [tableSearch, setTableSearch] = useState('');
    const [tableZoneFilter, setTableZoneFilter] = useState('all');
    const [tableSortField, setTableSortField] = useState('orderCount'); // 'orderCount' | 'totalRevenue' | 'avgOrder' | 'name'
    const [tableSortDir, setTableSortDir] = useState('desc'); // 'asc' | 'desc'
    const [ordersPage, setOrdersPage] = useState(1);
    const [cancelledPage, setCancelledPage] = useState(1);
    const [selectedReceipt, setSelectedReceipt] = useState(null);
    const [editPaymentModal, setEditPaymentModal] = useState({ isOpen: false, order: null });

    // Fişler & İptaller Filtreleme ve Sıralama State'leri
    const [receiptTypeFilter, setReceiptTypeFilter] = useState('all'); // all | salon | paket | gelal
    const [receiptTableFilter, setReceiptTableFilter] = useState('all'); // all | Masa 1 | PAKET-1 | GEL-AL-1 ...
    const [receiptSearch, setReceiptSearch] = useState(''); // Paket/Gel-Al müşteri ismi/adresi, not, fiş no, ürün adı
    const [receiptMinPrice, setReceiptMinPrice] = useState('');
    const [receiptMaxPrice, setReceiptMaxPrice] = useState('');
    const [receiptMethodFilter, setReceiptMethodFilter] = useState('all'); // all | cash | pos | veresiye | split | ikram
    const [receiptNoFilter, setReceiptNoFilter] = useState(''); // Sütun bazlı Fiş No filtresi
    const [receiptCustomerFlag, setReceiptCustomerFlag] = useState('all'); // all | hasAddress | hasCredit | hasNote
    const [receiptTimeFrom, setReceiptTimeFrom] = useState(''); // HH:mm
    const [receiptTimeTo, setReceiptTimeTo] = useState(''); // HH:mm
    const [receiptSortField, setReceiptSortField] = useState('time'); // receiptNo | table | customer | time | createdTime | amount | method | status
    const [receiptSortDir, setReceiptSortDir] = useState('desc'); // asc | desc
    const [openColumnMenu, setOpenColumnMenu] = useState(null); // null | receiptNo | table | customer | time | amount | method | status

    const toggleReceiptSort = (field) => {
        if (receiptSortField === field) {
            setReceiptSortDir(prev => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setReceiptSortField(field);
            setReceiptSortDir(field === 'table' || field === 'customer' || field === 'method' ? 'asc' : 'desc');
        }
    };

    const getOrderCategory = (order) => {
        const tName = (order?.tableName || '').toLocaleLowerCase('tr-TR');
        const tZone = (order?.tableZone || '').toLocaleLowerCase('tr-TR');
        if (tName.startsWith('paket') || tZone.includes('paket')) return 'paket';
        if (tName.startsWith('gel-al') || tName.startsWith('gel al') || tZone.includes('gel-al') || tZone.includes('gel al')) return 'gelal';
        return 'salon';
    };

    const getOrderTypeBadge = (order) => {
        const cat = getOrderCategory(order);
        const label = order?.tableName || (cat === 'paket' ? 'Paket' : cat === 'gelal' ? 'Gel-Al' : 'Salon');
        if (cat === 'paket') {
            return { icon: '🛵', label, bg: 'rgba(16, 185, 129, 0.15)', color: '#34d399', border: 'rgba(16, 185, 129, 0.35)' };
        }
        if (cat === 'gelal') {
            return { icon: '🛍️', label, bg: 'rgba(168, 85, 247, 0.15)', color: '#c084fc', border: 'rgba(168, 85, 247, 0.35)' };
        }
        return { icon: '🍽️', label, bg: 'rgba(242, 202, 80, 0.14)', color: '#f2ca50', border: 'rgba(242, 202, 80, 0.35)' };
    };

    const hasActiveReceiptFilters =
        receiptTypeFilter !== 'all' ||
        receiptTableFilter !== 'all' ||
        receiptSearch.trim() !== '' ||
        receiptMinPrice !== '' ||
        receiptMaxPrice !== '' ||
        receiptMethodFilter !== 'all' ||
        receiptNoFilter.trim() !== '' ||
        receiptCustomerFlag !== 'all' ||
        receiptTimeFrom !== '' ||
        receiptTimeTo !== '';

    const clearReceiptFilters = () => {
        setReceiptTypeFilter('all');
        setReceiptTableFilter('all');
        setReceiptSearch('');
        setReceiptMinPrice('');
        setReceiptMaxPrice('');
        setReceiptMethodFilter('all');
        setReceiptNoFilter('');
        setReceiptCustomerFlag('all');
        setReceiptTimeFrom('');
        setReceiptTimeTo('');
        setReceiptSortField('time');
        setReceiptSortDir('desc');
        setOpenColumnMenu(null);
    };

    const filterReceipts = (list, isCancelledTab = false) => {
        if (!Array.isArray(list)) return [];
        const q = receiptSearch.trim().toLocaleLowerCase('tr-TR');
        const rNoQ = receiptNoFilter.trim().replace(/^#/, '').toLocaleLowerCase('tr-TR');
        const minP = receiptMinPrice !== '' ? parseFloat(receiptMinPrice) : null;
        const maxP = receiptMaxPrice !== '' ? parseFloat(receiptMaxPrice) : null;

        const filtered = list.filter(order => {
            if (receiptTypeFilter !== 'all' && getOrderCategory(order) !== receiptTypeFilter) {
                return false;
            }
            if (receiptTableFilter !== 'all' && (order.tableName || '') !== receiptTableFilter) {
                return false;
            }
            if (rNoQ) {
                const noCandidate = `${order.dailyOrderNumber || ''} ${order.id || ''}`.toLocaleLowerCase('tr-TR');
                if (!noCandidate.includes(rNoQ)) return false;
            }
            if (receiptCustomerFlag === 'hasAddress' && !order.customerAddress) return false;
            if (receiptCustomerFlag === 'hasCredit' && !order.customerName) return false;
            if (receiptCustomerFlag === 'hasNote' && !order.note) return false;

            if (receiptTimeFrom || receiptTimeTo) {
                const dt = order.updatedAt ? new Date(order.updatedAt) : null;
                if (dt && !Number.isNaN(dt.getTime())) {
                    const hhmm = dt.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', hour12: false });
                    if (receiptTimeFrom && hhmm < receiptTimeFrom) return false;
                    if (receiptTimeTo && hhmm > receiptTimeTo) return false;
                }
            }

            if (!isCancelledTab && receiptMethodFilter !== 'all') {
                const pm = order.paymentMethod || '';
                if (receiptMethodFilter === 'cash') {
                    const hasSplitCash = pm === 'split' && Array.isArray(order.payments) && order.payments.some(p => p.method === 'cash' && parseFloat(p.amount) > 0);
                    if (pm !== 'cash' && !hasSplitCash) return false;
                } else if (receiptMethodFilter === 'pos') {
                    const hasSplitPos = pm === 'split' && Array.isArray(order.payments) && order.payments.some(p => (p.method === 'pos' || p.method === 'credit_card') && parseFloat(p.amount) > 0);
                    if (pm !== 'pos' && pm !== 'credit_card' && !hasSplitPos) return false;
                } else if (receiptMethodFilter === 'veresiye') {
                    const hasSplitCredit = pm === 'split' && Array.isArray(order.payments) && order.payments.some(p => (p.method === 'veresiye' || p.method === 'credit') && parseFloat(p.amount) > 0);
                    if (pm !== 'veresiye' && pm !== 'credit' && !hasSplitCredit) return false;
                } else if (receiptMethodFilter === 'split') {
                    if (pm !== 'split') return false;
                } else if (receiptMethodFilter === 'ikram') {
                    if (pm !== 'ikram' && order.status !== 'completed') return false;
                }
            }
            const amt = parseFloat(order.totalAmount) || 0;
            if (minP !== null && !Number.isNaN(minP) && amt < minP) return false;
            if (maxP !== null && !Number.isNaN(maxP) && amt > maxP) return false;

            if (q) {
                const receiptNoStr = `#${order.dailyOrderNumber || order.id} ${order.dailyOrderNumber || ''} ${order.id || ''}`.toLocaleLowerCase('tr-TR');
                const addrStr = (order.customerAddress || '').toLocaleLowerCase('tr-TR');
                const custStr = (order.customerName || '').toLocaleLowerCase('tr-TR');
                const noteStr = (order.note || '').toLocaleLowerCase('tr-TR');
                const tableStr = (order.tableName || '').toLocaleLowerCase('tr-TR');
                const cancelStr = (order.cancellationReason || '').toLocaleLowerCase('tr-TR');
                const itemsStr = (order.OrderItems || []).map(i => `${i.Product?.name || ''} ${i.notes || ''}`).join(' ').toLocaleLowerCase('tr-TR');

                if (
                    !addrStr.includes(q) &&
                    !custStr.includes(q) &&
                    !noteStr.includes(q) &&
                    !tableStr.includes(q) &&
                    !receiptNoStr.includes(q) &&
                    !cancelStr.includes(q) &&
                    !itemsStr.includes(q)
                ) {
                    return false;
                }
            }
            return true;
        });

        const dirMultiplier = receiptSortDir === 'asc' ? 1 : -1;
        return [...filtered].sort((a, b) => {
            if (receiptSortField === 'receiptNo') {
                const numA = Number(a.dailyOrderNumber || a.id || 0);
                const numB = Number(b.dailyOrderNumber || b.id || 0);
                return (numA - numB) * dirMultiplier;
            }
            if (receiptSortField === 'table') {
                const tA = (a.tableName || '').toLocaleLowerCase('tr-TR');
                const tB = (b.tableName || '').toLocaleLowerCase('tr-TR');
                return tA.localeCompare(tB, 'tr-TR', { numeric: true }) * dirMultiplier;
            }
            if (receiptSortField === 'customer') {
                const cA = (a.customerAddress || a.customerName || a.note || '').toLocaleLowerCase('tr-TR');
                const cB = (b.customerAddress || b.customerName || b.note || '').toLocaleLowerCase('tr-TR');
                if (!cA && cB) return 1;
                if (cA && !cB) return -1;
                return cA.localeCompare(cB, 'tr-TR') * dirMultiplier;
            }
            if (receiptSortField === 'createdTime') {
                const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
                const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
                return (timeA - timeB) * dirMultiplier;
            }
            if (receiptSortField === 'amount') {
                const amtA = parseFloat(a.totalAmount) || 0;
                const amtB = parseFloat(b.totalAmount) || 0;
                return (amtA - amtB) * dirMultiplier;
            }
            if (receiptSortField === 'method') {
                const mA = (a.paymentMethod || a.cancellationReason || '').toLocaleLowerCase('tr-TR');
                const mB = (b.paymentMethod || b.cancellationReason || '').toLocaleLowerCase('tr-TR');
                return mA.localeCompare(mB, 'tr-TR') * dirMultiplier;
            }
            if (receiptSortField === 'status') {
                const sA = (a.status || '').toLocaleLowerCase('tr-TR');
                const sB = (b.status || '').toLocaleLowerCase('tr-TR');
                return sA.localeCompare(sB, 'tr-TR') * dirMultiplier;
            }
            // default: 'time' (updatedAt)
            const uA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
            const uB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
            return (uA - uB) * dirMultiplier;
        });
    };

    const renderInteractiveHeaderCell = ({ field, label, align = 'left', availableTableNames = [], isCancelledTab = false }) => {
        const isSorted = receiptSortField === field || (field === 'time' && receiptSortField === 'createdTime');
        const isMenuOpen = openColumnMenu === field;
        const hasColFilter =
            (field === 'receiptNo' && receiptNoFilter.trim() !== '') ||
            (field === 'table' && (receiptTypeFilter !== 'all' || receiptTableFilter !== 'all')) ||
            (field === 'customer' && (receiptSearch.trim() !== '' || receiptCustomerFlag !== 'all')) ||
            (field === 'time' && (receiptTimeFrom !== '' || receiptTimeTo !== '')) ||
            (field === 'amount' && (receiptMinPrice !== '' || receiptMaxPrice !== '')) ||
            (field === 'method' && receiptMethodFilter !== 'all');

        return (
            <th
                style={{
                    position: 'relative',
                    textAlign: align,
                    padding: '12px 14px',
                    color: (isSorted || hasColFilter) ? '#f2ca50' : 'var(--text-muted)',
                    fontWeight: 700,
                    fontSize: '12px',
                    letterSpacing: '0.03em',
                    userSelect: 'none',
                    whiteSpace: 'nowrap'
                }}
            >
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', justifyContent: align === 'right' ? 'flex-end' : 'flex-start' }}>
                    {/* Başlığa Tıklayınca Hızlı Sırala */}
                    <span
                        onClick={() => toggleReceiptSort(field)}
                        title="Sıralamak için tıklayın"
                        style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                    >
                        {label}
                        {hasColFilter && (
                            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#34d399', display: 'inline-block' }} title="Bu sütunda aktif filtre var" />
                        )}
                    </span>

                    {/* Aşağı / Yukarı (▲ / ▼) Sıralama Buton Grubu */}
                    <div
                        style={{
                            display: 'inline-flex',
                            flexDirection: 'column',
                            gap: '1px',
                            background: isSorted ? 'rgba(242, 202, 80, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                            border: isSorted ? '1px solid rgba(242, 202, 80, 0.4)' : '1px solid rgba(255, 255, 255, 0.1)',
                            borderRadius: '6px',
                            padding: '2px 4px'
                        }}
                    >
                        <button
                            type="button"
                            title="Yukarı (Artan) Sırala ▲"
                            onClick={(e) => {
                                e.stopPropagation();
                                setReceiptSortField(field);
                                setReceiptSortDir('asc');
                            }}
                            style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                lineHeight: '9px',
                                fontSize: '9px',
                                cursor: 'pointer',
                                color: isSorted && receiptSortDir === 'asc' ? '#f2ca50' : 'rgba(255,255,255,0.4)',
                                fontWeight: 900
                            }}
                        >
                            ▲
                        </button>
                        <button
                            type="button"
                            title="Aşağı (Azalan) Sırala ▼"
                            onClick={(e) => {
                                e.stopPropagation();
                                setReceiptSortField(field);
                                setReceiptSortDir('desc');
                            }}
                            style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                lineHeight: '9px',
                                fontSize: '9px',
                                cursor: 'pointer',
                                color: isSorted && receiptSortDir === 'desc' ? '#f2ca50' : 'rgba(255,255,255,0.4)',
                                fontWeight: 900
                            }}
                        >
                            ▼
                        </button>
                    </div>

                    {/* Sütun Özel Filtre / Sıralama Açılır Menü Butonu (▾) */}
                    <button
                        type="button"
                        title="Sütun Filtre & Sıralama Menüsü"
                        onClick={(e) => {
                            e.stopPropagation();
                            setOpenColumnMenu(prev => (prev === field ? null : field));
                        }}
                        style={{
                            border: (isMenuOpen || hasColFilter) ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.12)',
                            background: (isMenuOpen || hasColFilter) ? 'rgba(242, 202, 80, 0.2)' : 'rgba(255,255,255,0.05)',
                            color: (isMenuOpen || hasColFilter) ? '#f2ca50' : 'var(--text-muted)',
                            borderRadius: '6px',
                            padding: '3px 6px',
                            fontSize: '11px',
                            cursor: 'pointer',
                            lineHeight: 1
                        }}
                    >
                        ▾
                    </button>
                </div>

                {/* AÇILIR HIZLI FİLTRE & SIRALAMA MENÜSÜ */}
                {isMenuOpen && (
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            position: 'absolute',
                            top: '100%',
                            left: align === 'right' ? 'auto' : '12px',
                            right: align === 'right' ? '12px' : 'auto',
                            marginTop: '6px',
                            minWidth: '240px',
                            background: '#1c1b1b',
                            border: '1px solid rgba(242, 202, 80, 0.35)',
                            borderRadius: '12px',
                            boxShadow: '0 14px 34px rgba(0,0,0,0.65)',
                            padding: '12px',
                            zIndex: 120,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '10px',
                            textAlign: 'left',
                            fontWeight: 500,
                            color: 'var(--text-main)'
                        }}
                    >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '6px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#f2ca50' }}>{label} — Sırala & Filtrele</span>
                            <button
                                type="button"
                                onClick={() => setOpenColumnMenu(null)}
                                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '15px', fontWeight: 700 }}
                            >
                                ✕
                            </button>
                        </div>

                        {/* Yukarı / Aşağı Sıralama Seçenekleri */}
                        <div style={{ display: 'flex', gap: '6px' }}>
                            <button
                                type="button"
                                onClick={() => { setReceiptSortField(field); setReceiptSortDir('asc'); }}
                                style={{
                                    flex: 1,
                                    padding: '7px 8px',
                                    borderRadius: '7px',
                                    border: (receiptSortField === field && receiptSortDir === 'asc') ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                    background: (receiptSortField === field && receiptSortDir === 'asc') ? 'rgba(242,202,80,0.2)' : 'rgba(255,255,255,0.04)',
                                    color: (receiptSortField === field && receiptSortDir === 'asc') ? '#f2ca50' : 'var(--text-main)',
                                    fontSize: '12px',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                ▲ Artan (Yukarı)
                            </button>
                            <button
                                type="button"
                                onClick={() => { setReceiptSortField(field); setReceiptSortDir('desc'); }}
                                style={{
                                    flex: 1,
                                    padding: '7px 8px',
                                    borderRadius: '7px',
                                    border: (receiptSortField === field && receiptSortDir === 'desc') ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                    background: (receiptSortField === field && receiptSortDir === 'desc') ? 'rgba(242,202,80,0.2)' : 'rgba(255,255,255,0.04)',
                                    color: (receiptSortField === field && receiptSortDir === 'desc') ? '#f2ca50' : 'var(--text-main)',
                                    fontSize: '12px',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                ▼ Azalan (Aşağı)
                            </button>
                        </div>

                        {/* Sütuna Özel İçerik */}
                        {field === 'receiptNo' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                                <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Fiş Numarası Ara:</label>
                                <input
                                    type="text"
                                    value={receiptNoFilter}
                                    onChange={(e) => setReceiptNoFilter(e.target.value)}
                                    placeholder="Örn: 4560"
                                    className="saray-input"
                                    style={{ width: '100%', padding: '7px 10px', fontSize: '12px' }}
                                />
                            </div>
                        )}

                        {field === 'table' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Sipariş Türü:</label>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '5px' }}>
                                    {[
                                        { id: 'all', label: '📋 Tümü' },
                                        { id: 'salon', label: '🍽️ Salon' },
                                        { id: 'paket', label: '🛵 Paket' },
                                        { id: 'gelal', label: '🛍️ Gel-Al' }
                                    ].map(tItem => (
                                        <button
                                            key={tItem.id}
                                            type="button"
                                            onClick={() => { setReceiptTypeFilter(tItem.id); setReceiptTableFilter('all'); }}
                                            style={{
                                                padding: '6px',
                                                borderRadius: '6px',
                                                border: receiptTypeFilter === tItem.id ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                                background: receiptTypeFilter === tItem.id ? 'rgba(242,202,80,0.2)' : 'rgba(255,255,255,0.03)',
                                                color: receiptTypeFilter === tItem.id ? '#f2ca50' : 'var(--text-main)',
                                                fontSize: '12px',
                                                fontWeight: 600,
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {tItem.label}
                                        </button>
                                    ))}
                                </div>
                                <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Tekil Masa / Paket:</label>
                                <select
                                    value={receiptTableFilter}
                                    onChange={(e) => setReceiptTableFilter(e.target.value)}
                                    className="saray-input"
                                    style={{ width: '100%', padding: '7px 10px', fontSize: '12px' }}
                                >
                                    <option value="all">Tüm Masalar / Paketler</option>
                                    {availableTableNames.map(name => (
                                        <option key={name} value={name}>{name}</option>
                                    ))}
                                </select>
                            </div>
                        )}

                        {field === 'customer' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Paket / Gel-Al İsim, Adres veya Not Ara:</label>
                                <input
                                    type="text"
                                    value={receiptSearch}
                                    onChange={(e) => setReceiptSearch(e.target.value)}
                                    placeholder="Müşteri ismi / adres / not..."
                                    className="saray-input"
                                    style={{ width: '100%', padding: '7px 10px', fontSize: '12px' }}
                                />
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                    {[
                                        { id: 'all', label: '📋 Tüm Fişler' },
                                        { id: 'hasAddress', label: '👤 Paket/Gel-Al İsim-Adresi Olanlar' },
                                        { id: 'hasCredit', label: '📒 Veresiye Müşterisi Olanlar' },
                                        { id: 'hasNote', label: '📝 Sipariş Notu Olanlar' }
                                    ].map(opt => (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            onClick={() => setReceiptCustomerFlag(opt.id)}
                                            style={{
                                                textAlign: 'left',
                                                padding: '6px 8px',
                                                borderRadius: '6px',
                                                border: receiptCustomerFlag === opt.id ? '1px solid #34d399' : '1px solid rgba(255,255,255,0.08)',
                                                background: receiptCustomerFlag === opt.id ? 'rgba(16,185,129,0.18)' : 'rgba(255,255,255,0.03)',
                                                color: receiptCustomerFlag === opt.id ? '#34d399' : 'var(--text-main)',
                                                fontSize: '12px',
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {field === 'time' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <button
                                    type="button"
                                    onClick={() => { setReceiptSortField('createdTime'); setReceiptSortDir('desc'); }}
                                    style={{
                                        padding: '6px 8px',
                                        borderRadius: '6px',
                                        border: receiptSortField === 'createdTime' && receiptSortDir === 'desc' ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                        background: receiptSortField === 'createdTime' && receiptSortDir === 'desc' ? 'rgba(242,202,80,0.2)' : 'rgba(255,255,255,0.03)',
                                        color: 'var(--text-main)',
                                        fontSize: '12px',
                                        cursor: 'pointer',
                                        textAlign: 'left'
                                    }}
                                >
                                    🕒 İlk İşlem Saatine Göre (Yeni → Eski)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setReceiptSortField('createdTime'); setReceiptSortDir('asc'); }}
                                    style={{
                                        padding: '6px 8px',
                                        borderRadius: '6px',
                                        border: receiptSortField === 'createdTime' && receiptSortDir === 'asc' ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                        background: receiptSortField === 'createdTime' && receiptSortDir === 'asc' ? 'rgba(242,202,80,0.2)' : 'rgba(255,255,255,0.03)',
                                        color: 'var(--text-main)',
                                        fontSize: '12px',
                                        cursor: 'pointer',
                                        textAlign: 'left'
                                    }}
                                >
                                    🕒 İlk İşlem Saatine Göre (Eski → Yeni)
                                </button>
                                <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Saat Aralığı Filtresi (SS:dd):</label>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                    <input
                                        type="time"
                                        value={receiptTimeFrom}
                                        onChange={(e) => setReceiptTimeFrom(e.target.value)}
                                        className="saray-input"
                                        style={{ flex: 1, padding: '6px', fontSize: '12px' }}
                                    />
                                    <span>-</span>
                                    <input
                                        type="time"
                                        value={receiptTimeTo}
                                        onChange={(e) => setReceiptTimeTo(e.target.value)}
                                        className="saray-input"
                                        style={{ flex: 1, padding: '6px', fontSize: '12px' }}
                                    />
                                </div>
                            </div>
                        )}

                        {field === 'amount' && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                                <label style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Fiyat Aralığı (TL):</label>
                                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                    <input
                                        type="number"
                                        min="0"
                                        value={receiptMinPrice}
                                        onChange={(e) => setReceiptMinPrice(e.target.value)}
                                        placeholder="Min ₺"
                                        className="saray-input"
                                        style={{ width: '100%', padding: '7px', fontSize: '12px' }}
                                    />
                                    <span>-</span>
                                    <input
                                        type="number"
                                        min="0"
                                        value={receiptMaxPrice}
                                        onChange={(e) => setReceiptMaxPrice(e.target.value)}
                                        placeholder="Max ₺"
                                        className="saray-input"
                                        style={{ width: '100%', padding: '7px', fontSize: '12px' }}
                                    />
                                </div>
                                <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                    {[
                                        { label: 'Tümü', min: '', max: '' },
                                        { label: '0-250₺', min: '0', max: '250' },
                                        { label: '250₺+', min: '250', max: '' },
                                        { label: '500₺+', min: '500', max: '' },
                                        { label: '1000₺+', min: '1000', max: '' }
                                    ].map(p => (
                                        <button
                                            key={p.label}
                                            type="button"
                                            onClick={() => { setReceiptMinPrice(p.min); setReceiptMaxPrice(p.max); }}
                                            style={{
                                                padding: '4px 8px',
                                                borderRadius: '6px',
                                                border: '1px solid rgba(255,255,255,0.12)',
                                                background: 'rgba(255,255,255,0.05)',
                                                color: '#f2ca50',
                                                fontSize: '11px',
                                                fontWeight: 700,
                                                cursor: 'pointer'
                                            }}
                                        >
                                            {p.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {field === 'method' && !isCancelledTab && (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                                {[
                                    { id: 'all', label: '📋 Tüm Yöntemler' },
                                    { id: 'cash', label: '💵 Nakit' },
                                    { id: 'pos', label: '💳 Kredi Kartı / POS' },
                                    { id: 'veresiye', label: '📒 Veresiye' },
                                    { id: 'split', label: '➗ Parçalı Ödeme' },
                                    { id: 'ikram', label: '🎁 İkram' }
                                ].map(m => (
                                    <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => setReceiptMethodFilter(m.id)}
                                        style={{
                                            textAlign: 'left',
                                            padding: '6px 8px',
                                            borderRadius: '6px',
                                            border: receiptMethodFilter === m.id ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.08)',
                                            background: receiptMethodFilter === m.id ? 'rgba(242,202,80,0.2)' : 'rgba(255,255,255,0.03)',
                                            color: receiptMethodFilter === m.id ? '#f2ca50' : 'var(--text-main)',
                                            fontSize: '12px',
                                            cursor: 'pointer'
                                        }}
                                    >
                                        {m.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </th>
        );
    };

    const showNotification = (message) => {
        setNotification(message);
        setTimeout(() => setNotification(null), 3000);
    };
    const [activeTab, setActiveTab] = useState('summary'); // summary | orders | cancelled

    useEffect(() => {
        fetchReport(1, 1);
        fetchYearlyStats();
    }, []);

    function fetchYearlyStats() {
        fetch('/api/admin/yearly-revenue', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(res => res.json())
            .then(setYearlyStats)
            .catch(err => console.error('Yearly stats error:', err));
    }

    function fetchReport(nextOrdersPage = ordersPage, nextCancelledPage = cancelledPage) {
        const safeOrdersPage = typeof nextOrdersPage === 'number' ? nextOrdersPage : 1;
        const safeCancelledPage = typeof nextCancelledPage === 'number' ? nextCancelledPage : 1;
        const params = new URLSearchParams({
            startDate,
            endDate,
            detailLimit: '5000',
            ordersPage: String(safeOrdersPage),
            cancelledPage: String(safeCancelledPage)
        });
        fetch(`/api/reports/daily?${params.toString()}`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(res => res.json())
            .then(setReportData)
            .catch(err => console.error(err));
    };

    const handleEditPaymentSubmit = async (orderId, newMethod) => {
        try {
            const response = await fetch(`/api/orders/${orderId}/payment-method`, {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                },
                body: JSON.stringify({ paymentMethod: newMethod })
            });
            if (response.ok) {
                setEditPaymentModal({ isOpen: false, order: null });
                setSelectedReceipt(null);
                fetchReport();
            } else {
                const data = await response.json();
                showNotification(data.error || 'Güncelleme başarısız');
            }
        } catch (error) {
            showNotification('Sunucu hatası: ' + error.message);
        }
    };

    const changeReportPage = (type, page) => {
        if (page < 1) return;
        if (type === 'orders') {
            setOrdersPage(page);
            fetchReport(page, cancelledPage);
        } else {
            setCancelledPage(page);
            fetchReport(ordersPage, page);
        }
    };

    const handleResetReport = () => {
        setResetConfirmOpen(true);
    };

    const confirmReset = async () => {
        // Otomatik yedekleme adımı kaldırıldı (Hata verdiği için)
        // Verileri sil
        const params = new URLSearchParams({
            startDate,
            endDate
        });

        authFetch(`/api/reports/daily?${params.toString()}`, {
            method: 'DELETE'
        })
            .then(res => res.json())
            .then(data => {
                showNotification(data.message);
                fetchReport();
                setResetConfirmOpen(false);
            })
            .catch(err => {
                showNotification(t('error') + ': ' + err.message);
                setResetConfirmOpen(false);
            });
    };


    const exportToExcel = () => {
        if (!reportData || !reportData.productSales) {
            setConfirmModal({
                isOpen: true,
                title: t('error'),
                message: "Rapor verisi yok!",
                onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                singleButton: true
            });
            return;
        }

        let csvContent = "data:text/csv;charset=utf-8,\uFEFF"; // BOM for Excel encoding
        csvContent += "Ürün Adı;Kategori;Adet;Ciro;Maliyet;Net Kar\n";

        reportData.productSales.forEach(row => {
            const net = (row.revenue - (row.cost || 0)).toFixed(2);
            csvContent += `${row.name};${row.category || '-'};${row.quantity};${row.revenue};${row.cost || 0};${net}\n`;
        });

        // Add Expenses
        if (reportData.expensesList && reportData.expensesList.length > 0) {
            csvContent += "\n\nGİDERLER\n";
            csvContent += "Tarih;Açıklama;Tutar;Kategori\n";
            reportData.expensesList.forEach(exp => {
                csvContent += `${exp.date};${exp.description};${exp.amount};${exp.category}\n`;
            });
        }

        // Add Table Stats (En Çok Oturulan Masalar)
        if (reportData.tableStats && reportData.tableStats.length > 0) {
            csvContent += "\n\nMASA KULLANIM VE DOLULUK ANALİZİ (EN ÇOK OTURULAN MASALAR)\n";
            csvContent += "Sıra;Masa Adı;Bölge / Salon;Oturum Sayısı;Toplam Ciro;Ortalama Masa Tutarı\n";
            reportData.tableStats.forEach((tStat, idx) => {
                csvContent += `${idx + 1};${tStat.name};${tStat.zone || 'Salon'};${tStat.orderCount};${tStat.totalRevenue} TL;${tStat.avgOrder} TL\n`;
            });
        }

        // Add Summary
        csvContent += `\n\nGENEL ÖZET\n`;
        csvContent += `Toplam Ciro;${reportData.totalRevenue}\n`;
        csvContent += `Toplam Gider;${reportData.totalExpenses}\n`;
        csvContent += `Toplam Maliyet;${reportData.totalCost || 0}\n`;
        csvContent += `Gerçek Net Kar;${reportData.netProfit || 0}\n`;

        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `Satis_Raporu_${startDate || 'Tumu'}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    return (
        <div>
            {notification && (
                <div style={{
                    position: 'fixed',
                    top: '20px',
                    right: '20px',
                    background: 'var(--success-color)',
                    color: 'white',
                    padding: '15px 25px',
                    borderRadius: '8px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                    zIndex: 2000,
                    fontWeight: 'bold',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px'
                }}>
                    ✅ {notification}
                </div>
            )}
            <div className="glass-panel no-print" style={{ padding: isMobile ? '16px' : '24px', marginBottom: '24px', display: 'flex', flexDirection: (isMobile || isCompact) ? 'column' : 'row', gap: '16px', alignItems: (isMobile || isCompact) ? 'stretch' : 'flex-end', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: '12px', flexDirection: isMobile ? 'column' : 'row', flex: 1, maxWidth: (isMobile || isCompact) ? '100%' : '500px' }}>
                    <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '6px', color: 'var(--text-muted)', fontSize: '13px', fontWeight: 600 }}>Başlangıç</label>
                        <input
                            type="datetime-local"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="saray-input"
                            style={{ width: '100%' }}
                        />
                    </div>
                    <div style={{ flex: 1 }}>
                        <label style={{ display: 'block', marginBottom: '6px', color: 'var(--text-muted)', fontSize: '13px', fontWeight: 600 }}>Bitiş</label>
                        <input
                            type="datetime-local"
                            value={endDate}
                            onChange={(e) => setEndDate(e.target.value)}
                            className="saray-input"
                            style={{ width: '100%' }}
                        />
                    </div>
                </div>

                <div style={isMobile ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } : { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                    <button onClick={fetchReport} className="saray-btn-primary" style={{ padding: isMobile ? '10px' : '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
                        📅 <span style={{ display: isMobile ? 'none' : 'inline' }}>Raporu Getir</span>
                    </button>
                    <button onClick={() => window.print()} className="saray-btn-secondary" style={{ padding: isMobile ? '10px' : '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'var(--text-main)', color: 'var(--bg-card)' }}>
                        🖨️ <span style={{ display: isMobile ? 'none' : 'inline' }}>Yazdır</span>
                    </button>
                    <button onClick={exportToExcel} className="saray-btn-secondary" style={{ padding: isMobile ? '10px' : '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: '#217346', color: 'white', borderColor: '#217346' }}>
                        📊 <span style={{ display: isMobile ? 'none' : 'inline' }}>Excel</span>
                    </button>
                    
                    {/* Kalan Butonlar Alt Satır (Mobilde tam genişlik alabilir) */}
                    <div style={{ gridColumn: isMobile ? '1 / -1' : 'auto', display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'auto auto', gap: '8px' }}>
                        <button
                            onClick={() => {
                                fetch('/api/admin/backup', { headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` } })
                                    .then(res => { if (res.ok) return res.blob(); throw new Error('Yedek indirilemedi'); })
                                    .then(blob => {
                                        const url = window.URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `adisyon_yedek_${new Date().toISOString().slice(0, 10)}.zip`; document.body.appendChild(a); a.click(); a.remove(); window.URL.revokeObjectURL(url);
                                    }).catch(err => setNotification('⚠️ Hata: ' + err.message));
                            }}
                            className="saray-btn-secondary"
                            style={{ padding: isMobile ? '10px' : '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'var(--info-color)', color: 'white', borderColor: 'var(--info-color)' }}>
                            💾 <span style={{ display: isMobile ? 'none' : 'inline' }}>{t('downloadBackup')}</span>
                        </button>
                        <button
                            onClick={() => document.getElementById('restore-input').click()}
                            className="saray-btn-secondary"
                            style={{ padding: isMobile ? '10px' : '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: '#d32f2f', color: 'white', borderColor: '#d32f2f' }}>
                            📥 <span style={{ display: isMobile ? 'none' : 'inline' }}>{t('restoreBackup')}</span>
                        </button>
                    </div>

                    {allowRevenueReset && (
                        <div style={{ gridColumn: '1 / -1' }}>
                            <button onClick={handleResetReport} className="saray-btn-secondary" style={{ width: '100%', padding: '10px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', background: 'rgba(239,68,68,0.1)', color: '#ef4444', borderColor: 'rgba(239,68,68,0.3)' }}>
                                ⚠️ Ciroyu Sıfırla
                            </button>
                        </div>
                    )}

                    <input
                        type="file"
                        id="restore-input"
                        style={{ display: 'none' }}
                        accept=".sql,.zip"
                        onChange={(e) => {
                            const file = e.target.files[0];
                            if (!file) return;
                            setConfirmModal({
                                isOpen: true, title: `⚠️ ${t('criticalWarning')}`, message: t('restoreConfirm'),
                                onConfirm: () => {
                                    const formData = new FormData(); formData.append('backup', file);
                                    fetch('/api/admin/restore', { method: 'POST', headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }, body: formData })
                                        .then(res => res.json()).then(data => {
                                            if (data.success) {
                                                setConfirmModal({ isOpen: true, title: t('success'), message: data.message, onConfirm: () => { window.location.reload(); }, singleButton: true });
                                            } else {
                                                setConfirmModal({ isOpen: true, title: t('error'), message: 'Hata: ' + data.error, onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })), singleButton: true });
                                            }
                                        }).catch(err => {
                                            setConfirmModal({ isOpen: true, title: t('error'), message: 'Yükleme hatası: ' + err.message, onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })), singleButton: true });
                                        });
                                }, singleButton: false
                            });
                            e.target.value = null;
                        }}
                    />
                </div>
            </div>

            {reportData && reportData.error ? (
                <div className="app-card text-center" style={{ color: 'var(--danger-color)' }}>
                    Hata: {reportData.error}
                </div>
            ) : reportData && reportData.paymentBreakdown ? (
                <div className="report-print-container">
                    <div style={{ textAlign: 'center', marginBottom: '20px', display: 'none' }} className="print-header">
                        <h2>{activeTab === 'summary' ? t('salesSummary') : activeTab === 'tables' ? 'Masa Kullanım ve Doluluk Raporu' : activeTab === 'products' ? 'Ürün Satış Raporu' : activeTab === 'cancelled' ? 'İptal Edilen Siparişler Raporu' : t('orderList')} ({startDate.replace('T', ' ')} - {endDate.replace('T', ' ')})</h2>
                        <hr />
                    </div>

                    {/* TABS (Screen Only) */}
                    <div className="no-print" style={{ display: 'flex', gap: '8px', marginBottom: '24px', overflowX: 'auto', paddingBottom: '4px', whiteSpace: 'nowrap', WebkitOverflowScrolling: 'touch' }}>
                        <button
                            onClick={() => setActiveTab('summary')}
                            className={activeTab === 'summary' ? 'saray-btn-primary' : 'saray-btn-secondary'}
                            style={{ flex: isMobile ? '0 0 auto' : 1, padding: '12px 24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '12px' }}
                        >
                            📊 Satış
                        </button>
                        <button
                            onClick={() => setActiveTab('products')}
                            className={activeTab === 'products' ? 'saray-btn-primary' : 'saray-btn-secondary'}
                            style={{ flex: isMobile ? '0 0 auto' : 1, padding: '12px 24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '12px' }}
                        >
                            📦 Sipariş
                        </button>
                        <button
                            onClick={() => setActiveTab('tables')}
                            className={activeTab === 'tables' ? 'saray-btn-primary' : 'saray-btn-secondary'}
                            style={{ flex: isMobile ? '0 0 auto' : 1, padding: '12px 24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '12px' }}
                        >
                            🪑 Masalar
                        </button>
                        <button
                            onClick={() => setActiveTab('cancelled')}
                            className={activeTab === 'cancelled' ? 'saray-btn-primary' : 'saray-btn-secondary'}
                            style={{ flex: isMobile ? '0 0 auto' : 1, padding: '12px 24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '12px' }}
                        >
                            🚫 İptaller
                        </button>
                        <button
                            onClick={() => setActiveTab('orders')}
                            className={activeTab === 'orders' ? 'saray-btn-primary' : 'saray-btn-secondary'}
                            style={{ flex: isMobile ? '0 0 auto' : 1, padding: '12px 24px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '12px' }}
                        >
                            📄 Fişler
                        </button>
                    </div>

                    {activeTab === 'summary' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', width: '100%' }}>
                            {/* Üst Kısım: KPI Kartları (5'li Yan Yana) */}
                            <div>
                                <div style={{
                                    display: 'grid',
                                    gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(6, 1fr)',
                                    gap: '12px'
                                }}>
                                    <div className="saray-menu-card" style={{ padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid #10b981', minHeight: '100px', justifyContent: 'center' }}>
                                        <div style={{ fontSize: '24px' }}>💰</div>
                                        <h3 style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{t('totalRevenue')}</h3>
                                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{reportData.totalRevenue} TL</div>
                                    </div>
                                    <div className="saray-menu-card" style={{ padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid #3b82f6', minHeight: '100px', justifyContent: 'center' }}>
                                        <div style={{ fontSize: '24px' }}>🏠</div>
                                        <h3 style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{t('hallRevenue')}</h3>
                                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{reportData.hallRevenue || 0} TL</div>
                                    </div>
                                    <div className="saray-menu-card" style={{ padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid #f59e0b', minHeight: '100px', justifyContent: 'center' }}>
                                        <div style={{ fontSize: '24px' }}>📦</div>
                                        <h3 style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{t('takeawayModule')}</h3>
                                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{reportData.takeawayRevenue || 0} TL</div>
                                    </div>
                                    <div className="saray-menu-card" style={{ padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid #8b5cf6', minHeight: '100px', justifyContent: 'center' }}>
                                        <div style={{ fontSize: '24px' }}>🏃</div>
                                        <h3 style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{t('gelAlModule')}</h3>
                                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{reportData.gelAlRevenue || 0} TL</div>
                                    </div>
                                    <div className="saray-menu-card" style={{ padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid #ef4444', minHeight: '100px', justifyContent: 'center' }}>
                                        <div style={{ fontSize: '24px' }}>📉</div>
                                        <h3 style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{t('totalExpenses')}</h3>
                                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{reportData.totalExpenses || 0} TL</div>
                                    </div>
                                    <div className="saray-menu-card" style={{ padding: '12px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '4px', borderLeft: '4px solid #e5e2e1', background: 'rgba(255,255,255,0.08)', minHeight: '100px', justifyContent: 'center' }}>
                                        <div style={{ fontSize: '24px' }}>💎</div>
                                        <h3 style={{ margin: 0, fontSize: '12px', color: 'var(--text-muted)', fontWeight: 500 }}>{t('netProfit')}</h3>
                                        <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{reportData.netProfit || 0} TL</div>
                                    </div>
                                </div>
                            </div>

                            {/* Orta Kısım: Grafikler ve Ödemeler */}
                            <div style={{ display: 'grid', gridTemplateColumns: (isMobile || isCompact) ? '1fr' : '1fr 1fr', gap: isMobile ? '16px' : '24px' }}>
                                <div className="glass-panel" style={{ padding: isMobile ? '16px' : '24px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                    <h3 style={{ marginBottom: isMobile ? '16px' : '24px', color: '#f2ca50', fontSize: isMobile ? '16px' : '18px' }}>🥧 {t('methodsDist')}</h3>
                                    <div style={{ height: isMobile ? '200px' : '260px', width: '100%', display: 'flex', justifyContent: 'center' }}>
                                        <Doughnut
                                            data={{
                                                labels: Object.keys(reportData.paymentBreakdown).map(m => m === 'pos' ? t('creditCard') : m === 'cash' ? t('cash') : m === 'nakit_pos' ? `${t('cash')} / POS` : m === 'veresiye' ? t('credit') : m),
                                                datasets: [{
                                                    data: Object.values(reportData.paymentBreakdown),
                                                    backgroundColor: ['#10b981', '#3b82f6', '#ef4444', '#f59e0b', '#8b5cf6'],
                                                    borderColor: 'transparent'
                                                }]
                                            }}
                                            options={{
                                                responsive: true,
                                                maintainAspectRatio: false,
                                                plugins: { legend: { position: isMobile ? 'right' : 'bottom', labels: { color: isDarkMode ? '#e5e2e1' : '#111827', boxWidth: 10, padding: 15, font: { size: isMobile ? 11 : 12 } } } }
                                            }}
                                        />
                                    </div>
                                </div>

                                <div className="glass-panel" style={{ padding: '0', display: 'flex', flexDirection: 'column' }}>
                                    <h3 style={{ padding: isMobile ? '16px' : '24px', margin: 0, color: '#f2ca50', fontSize: isMobile ? '16px' : '18px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>💳 {t('paymentDetailTable')}</h3>
                                    {isMobile ? (
                                        <div style={{ padding: '16px', display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
                                            {Object.keys(reportData.paymentBreakdown).length === 0 ? (
                                                <div style={{ textAlign: 'center', padding: '16px', color: 'var(--text-muted)', gridColumn: '1 / -1' }}>{t('noData')}</div>
                                            ) : (
                                                Object.entries(reportData.paymentBreakdown).map(([method, amount], idx) => {
                                                    const bgColors = {
                                                        'cash': 'rgba(16, 185, 129, 0.1)',
                                                        'pos': 'rgba(59, 130, 246, 0.1)',
                                                        'nakit_pos': 'rgba(239, 68, 68, 0.1)',
                                                        'veresiye': 'rgba(245, 158, 11, 0.1)',
                                                        'credit': 'rgba(245, 158, 11, 0.1)'
                                                    };
                                                    const borderColors = {
                                                        'cash': 'rgba(16, 185, 129, 0.3)',
                                                        'pos': 'rgba(59, 130, 246, 0.3)',
                                                        'nakit_pos': 'rgba(239, 68, 68, 0.3)',
                                                        'veresiye': 'rgba(245, 158, 11, 0.3)',
                                                        'credit': 'rgba(245, 158, 11, 0.3)'
                                                    };
                                                    const textColors = {
                                                        'cash': '#10b981',
                                                        'pos': '#3b82f6',
                                                        'nakit_pos': '#ef4444',
                                                        'veresiye': '#f59e0b',
                                                        'credit': '#f59e0b'
                                                    };
                                                    const methodName = method === 'pos' ? t('creditCard') : method === 'cash' ? t('cash') : method === 'nakit_pos' ? `${t('cash')}/POS` : (method === 'veresiye' || method === 'credit') ? t('credit') : method;
                                                    
                                                    return (
                                                        <div key={method} style={{ background: bgColors[method] || 'rgba(255,255,255,0.03)', border: `1px solid ${borderColors[method] || 'rgba(255,255,255,0.05)'}`, borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', textAlign: 'center' }}>
                                                            <div style={{ color: textColors[method] || 'var(--text-main)', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                                                                {methodName}
                                                            </div>
                                                            <div style={{ color: '#f2ca50', fontWeight: 800, fontSize: '18px' }}>{amount} TL</div>
                                                        </div>
                                                    )
                                                })
                                            )}
                                        </div>
                                    ) : (
                                        <table className="saray-table" style={{ width: '100%' }}>
                                            <thead style={{ background: 'rgba(255,255,255,0.05)' }}>
                                                <tr style={{ borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                                    <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Yöntem</th>
                                                    <th style={{ textAlign: 'right', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Tutar</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {Object.entries(reportData.paymentBreakdown).map(([method, amount], idx) => (
                                                    <tr key={method} style={{ borderBottom: idx === Object.entries(reportData.paymentBreakdown).length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                                        <td style={{ textAlign: 'left', padding: '16px 24px', textTransform: 'capitalize', color: 'var(--text-main)', fontSize: '15px' }}>
                                                            {method === 'pos' ? t('creditCard') : method === 'cash' ? t('cash') : method === 'nakit_pos' ? `${t('cash')} / POS` : (method === 'veresiye' || method === 'credit') ? t('credit') : method}
                                                        </td>
                                                        <td style={{ textAlign: 'right', padding: '16px 24px', color: '#f2ca50', fontWeight: 700, fontSize: '15px' }}>{amount} TL</td>
                                                    </tr>
                                                ))}
                                                {Object.keys(reportData.paymentBreakdown).length === 0 && (
                                                    <tr><td colSpan="2" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('noData')}</td></tr>
                                                )}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            </div>

                            
                            {/* En Çok Oturulan Masalar (Top 5 Özet Kartı) */}
                            {reportData.tableStats && reportData.tableStats.length > 0 && (
                                <div className="glass-panel" style={{ padding: '24px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px', flexWrap: 'wrap', gap: '12px' }}>
                                        <div>
                                            <h3 style={{ margin: 0, color: '#f2ca50', fontSize: '18px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                🏆 En Çok Oturulan Masalar (Top 5)
                                            </h3>
                                            <span style={{ fontSize: '13px', color: 'var(--text-muted)' }}>Müşterilerin en çok tercih ettiği masalar ve hasılat katkıları</span>
                                        </div>
                                        <button
                                            onClick={() => setActiveTab('tables')}
                                            className="saray-btn-secondary"
                                            style={{ padding: '8px 16px', fontSize: '13px', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}
                                        >
                                            🪑 Tüm Masaları İncele →
                                        </button>
                                    </div>
                                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
                                        {reportData.tableStats.slice(0, 5).map((tStat, idx) => {
                                            const medals = ['🥇', '🥈', '🥉', '4️⃣', '5️⃣'];
                                            const borderColors = ['#eab308', '#94a3b8', '#d97706', 'rgba(255,255,255,0.1)', 'rgba(255,255,255,0.1)'];
                                            return (
                                                <div key={tStat.id || idx} style={{
                                                    background: isDarkMode ? 'rgba(255,255,255,0.03)' : '#f9fafb',
                                                    border: `1px solid ${borderColors[idx] || (isDarkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb')}`,
                                                    borderRadius: '12px',
                                                    padding: '16px',
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    gap: '10px'
                                                }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <span style={{ fontSize: '22px' }}>{medals[idx]}</span>
                                                        <span style={{ fontSize: '11px', background: isDarkMode ? 'rgba(255,255,255,0.1)' : '#e5e7eb', color: 'var(--text-main)', padding: '2px 8px', borderRadius: '999px', fontWeight: 600 }}>
                                                            {tStat.zone || 'Salon'}
                                                        </span>
                                                    </div>
                                                    <div>
                                                        <h4 style={{ margin: '0 0 4px 0', fontSize: '16px', fontWeight: 800, color: 'var(--text-main)' }}>{tStat.name}</h4>
                                                        <div style={{ fontSize: '14px', color: '#f2ca50', fontWeight: 700 }}>
                                                            {tStat.orderCount} Kez Oturuldu
                                                        </div>
                                                    </div>
                                                    <div style={{ borderTop: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-muted)' }}>
                                                        <span>Ciro: <strong style={{ color: 'var(--text-main)' }}>{Number(tStat.totalRevenue).toLocaleString('tr-TR')} ₺</strong></span>
                                                        <span>Ort: <strong style={{ color: 'var(--text-main)' }}>{Number(tStat.avgOrder).toLocaleString('tr-TR')} ₺</strong></span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            {/* 12 Aylık Ciro İstatistikleri */}
                            <div className="glass-panel" style={{ padding: '24px', marginTop: '24px', marginBottom: '24px' }}>
                                <h3 style={{ margin: '0 0 24px 0', color: '#f2ca50', fontSize: '18px', textAlign: 'center' }}>Son 12 Aylık Ciro İstatistikleri</h3>
                                <div style={{ height: '300px', width: '100%' }}>
                                    <Bar
                                        data={{
                                            labels: yearlyStats.map(s => {
                                                const [year, month] = s.month.split('-');
                                                const date = new Date(year, month - 1);
                                                return date.toLocaleDateString('tr-TR', { month: 'long' });
                                            }),
                                            datasets: [
                                                {
                                                    label: 'Aylık Bazda Ciro ₺',
                                                    data: yearlyStats.map(s => s.total),
                                                    backgroundColor: [
                                                        '#ef4444', '#f59e0b', '#eab308', '#84cc16', 
                                                        '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', 
                                                        '#6366f1', '#8b5cf6', '#d946ef', '#f43f5e'
                                                    ],
                                                    borderRadius: 4
                                                }
                                            ]
                                        }}
                                        options={{
                                            responsive: true,
                                            maintainAspectRatio: false,
                                            plugins: {
                                                legend: {
                                                    display: true,
                                                    labels: { color: isDarkMode ? '#e5e2e1' : '#111827' }
                                                }
                                            },
                                            scales: {
                                                y: {
                                                    beginAtZero: true,
                                                    grid: { color: 'rgba(255,255,255,0.05)' },
                                                    ticks: { color: isDarkMode ? '#9ca3af' : '#6b7280' }
                                                },
                                                x: {
                                                    grid: { display: false },
                                                    ticks: { color: isDarkMode ? '#9ca3af' : '#6b7280' }
                                                }
                                            }
                                        }}
                                    />
                                </div>
                            </div>

                            {/* Gider Detayları Tablosu */}
                            <div className="glass-panel" style={{ padding: '0' }}>
                                <h3 style={{ padding: '24px', margin: 0, color: '#f2ca50', fontSize: '18px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>📉 {t('expenseManagement')}</h3>
                                <div style={{ overflowX: 'auto', padding: isMobile ? '16px' : '0' }}>
                                    {isMobile ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            {reportData.expensesList && reportData.expensesList.length > 0 ? (
                                                reportData.expensesList.map((exp, index) => (
                                                    <div key={index} style={{ padding: '16px', background: 'rgba(255,82,82,0.05)', border: '1px solid rgba(255,82,82,0.15)', borderRadius: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                        <div>
                                                            <strong style={{ color: 'var(--text-main)', fontSize: '15px', display: 'block', marginBottom: '4px' }}>{exp.description}</strong>
                                                            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{exp.category}</span>
                                                        </div>
                                                        <div style={{ color: '#ff5252', fontWeight: 800, fontSize: '16px' }}>
                                                            {exp.amount} TL
                                                        </div>
                                                    </div>
                                                ))
                                            ) : (
                                                <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('noExpensesYet')}</div>
                                            )}
                                        </div>
                                    ) : (
                                        <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                            <thead style={{ background: 'rgba(255,255,255,0.05)' }}>
                                                <tr style={{ borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                                    <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Açıklama</th>
                                                    <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Kategori</th>
                                                    <th style={{ textAlign: 'right', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Tutar</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {reportData.expensesList && reportData.expensesList.length > 0 ? (
                                                    reportData.expensesList.map((exp, index) => (
                                                        <tr key={index} style={{ borderBottom: index === reportData.expensesList.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                                            <td style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-main)', fontSize: '15px' }}>{exp.description}</td>
                                                            <td style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontSize: '14px' }}>{exp.category}</td>
                                                            <td style={{ textAlign: 'right', padding: '16px 24px', color: '#ff5252', fontWeight: 700, fontSize: '15px' }}>{exp.amount} TL</td>
                                                        </tr>
                                                    ))
                                                ) : (
                                                    <tr>
                                                        <td colSpan="3" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>{t('noExpensesYet')}</td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            </div>
                        </div>
                    ) : activeTab === 'products' ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '32px', width: '100%' }}>
                            {/* Ürün Satışları Tablosu (Tam Liste) */}
                            <div className="glass-panel" style={{ padding: '0' }}>
                                <div style={{ padding: '24px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                    <h3 style={{ margin: 0, color: '#f2ca50', fontSize: '18px' }}>📦 {t('topProducts')}</h3>
                                    <div style={{ position: 'relative', width: isMobile ? '100%' : '300px' }}>
                                        <input
                                            type="text"
                                            placeholder={t('searchPlaceholder')}
                                            value={productSearch}
                                            onChange={(e) => setProductSearch(e.target.value)}
                                            className="saray-input"
                                            style={{ paddingLeft: '40px', width: '100%' }}
                                        />
                                        <span className="material-symbols-outlined" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '20px' }}>search</span>
                                    </div>
                                </div>
                                <div style={{ overflowX: 'auto', padding: isMobile ? '16px' : '0' }}>
                                    {isMobile ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            {reportData.productSales && reportData.productSales.length > 0 ? (
                                                (() => {
                                                    const filtered = reportData.productSales.filter(item =>
                                                        item.name.toLowerCase().includes(productSearch.toLowerCase()) ||
                                                        (item.category && item.category.toLowerCase().includes(productSearch.toLowerCase()))
                                                    );
                                                    if (filtered.length === 0) {
                                                        return <div style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{t('noData')}</div>;
                                                    }
                                                    return filtered.map((item, index) => {
                                                        const maxRevenue = reportData.productSales[0].revenue;
                                                        const percentage = (item.revenue / maxRevenue) * 100;
                                                        return (
                                                            <div onClick={() => setSelectedReceipt(order)} key={index} style={{ cursor: 'pointer', padding: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                                                                        <div style={{ width: '28px', height: '28px', borderRadius: '8px', background: 'rgba(255,255,255,0.08)', color: '#8e8e8e', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '13px', fontWeight: 700 }}>{index + 1}</div>
                                                                        <div>
                                                                            <strong style={{ color: 'var(--text-main)', fontSize: '15px', display: 'block' }}>{item.name}</strong>
                                                                            <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{item.category || '-'}</span>
                                                                        </div>
                                                                    </div>
                                                                    <div style={{ textAlign: 'right' }}>
                                                                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#f2ca50' }}>{item.revenue} TL</div>
                                                                        <div style={{ fontSize: '12px', color: 'var(--text-main)', marginTop: '4px' }}><span style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 6px', borderRadius: '4px' }}>{item.quantity} Adet</span></div>
                                                                    </div>
                                                                </div>
                                                                <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px' }}>
                                                                    <div style={{ width: `${percentage}%`, height: '100%', background: '#f2ca50', borderRadius: '2px', transition: 'width 0.5s ease-out' }}></div>
                                                                </div>
                                                            </div>
                                                        );
                                                    });
                                                })()
                                            ) : (
                                                <div style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{t('noData')}</div>
                                            )}
                                        </div>
                                    ) : (
                                        <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                            <thead style={{ background: 'rgba(255,255,255,0.05)' }}>
                                                <tr style={{ borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                                    <th style={{ textAlign: 'left', padding: '16px 24px', width: '60px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>No</th>
                                                    <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Ürün Adı</th>
                                                    <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Kategori</th>
                                                    <th style={{ textAlign: 'center', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Adet</th>
                                                    <th style={{ textAlign: 'right', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>Tutar</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {reportData.productSales && reportData.productSales.length > 0 ? (
                                                    (() => {
                                                        const filtered = reportData.productSales.filter(item =>
                                                            item.name.toLowerCase().includes(productSearch.toLowerCase()) ||
                                                            (item.category && item.category.toLowerCase().includes(productSearch.toLowerCase()))
                                                        );
    
                                                        if (filtered.length === 0) {
                                                            return <tr><td colSpan="5" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{t('noData')}</td></tr>;
                                                        }
    
                                                        return filtered.map((item, index) => {
                                                            const maxRevenue = reportData.productSales[0].revenue;
                                                            const percentage = (item.revenue / maxRevenue) * 100;
                                                            return (
                                                                <tr key={index} style={{ borderBottom: index === filtered.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                                                    <td style={{ textAlign: 'left', padding: '16px 24px', color: '#8e8e8e', fontWeight: 600 }}>{index + 1}</td>
                                                                    <td style={{ textAlign: 'left', padding: '16px 24px' }}>
                                                                        <div style={{ color: 'var(--text-main)', fontWeight: 600, fontSize: '15px' }}>{item.name}</div>
                                                                        <div style={{ width: '100%', height: '4px', background: 'rgba(255,255,255,0.1)', borderRadius: '2px', marginTop: '6px' }}>
                                                                            <div style={{ width: `${percentage}%`, height: '100%', background: '#f2ca50', borderRadius: '2px', transition: 'width 0.5s ease-out' }}></div>
                                                                        </div>
                                                                    </td>
                                                                    <td style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontSize: '14px' }}>{item.category || '-'}</td>
                                                                    <td style={{ textAlign: 'center', padding: '16px 24px', color: 'var(--text-main)', fontWeight: 600 }}>
                                                                        <span style={{ background: 'rgba(255,255,255,0.1)', padding: '4px 10px', borderRadius: '6px' }}>{item.quantity}</span>
                                                                    </td>
                                                                    <td style={{ textAlign: 'right', padding: '16px 24px', color: '#f2ca50', fontWeight: 700, fontSize: '15px' }}>{item.revenue} TL</td>
                                                                </tr>
                                                            );
                                                        });
                                                    })()
                                                ) : (
                                                    <tr><td colSpan="5" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{t('noData')}</td></tr>
                                                )}
                                            </tbody>
                                        </table>
                                    )}
                                </div>
                            </div>

                        </div>
                    ) : activeTab === 'tables' ? (
                        /* EN ÇOK OTURULAN MASALAR RAPOR KAĞIDI */
                        (() => {
                            const rawTables = reportData.tableStats || [];
                            
                            // Dinamik bölgeler
                            const availableZones = ['all', ...Array.from(new Set(rawTables.map(t => t.zone || 'Salon')))];

                            // Filtreleme
                            const filtered = rawTables.filter(t => {
                                const q = (tableSearch || '').toLowerCase();
                                const matchesSearch = !q || 
                                    (t.name && t.name.toLowerCase().includes(q)) ||
                                    (t.zone && t.zone.toLowerCase().includes(q));
                                const matchesZone = tableZoneFilter === 'all' || 
                                    (t.zone || 'Salon').toLowerCase() === tableZoneFilter.toLowerCase();
                                return matchesSearch && matchesZone;
                            });

                            // Sıralama
                            filtered.sort((a, b) => {
                                let comp = 0;
                                if (tableSortField === 'orderCount') comp = (b.orderCount || 0) - (a.orderCount || 0);
                                else if (tableSortField === 'totalRevenue') comp = (Number(b.totalRevenue) || 0) - (Number(a.totalRevenue) || 0);
                                else if (tableSortField === 'avgOrder') comp = (Number(b.avgOrder) || 0) - (Number(a.avgOrder) || 0);
                                else if (tableSortField === 'name') comp = (a.name || '').localeCompare(b.name || '', 'tr-TR');
                                return tableSortDir === 'desc' ? comp : -comp;
                            });

                            // İstatistik hesaplamaları
                            const totalSeated = rawTables.reduce((acc, t) => acc + (t.orderCount || 0), 0);
                            const totalTableRev = rawTables.reduce((acc, t) => acc + (Number(t.totalRevenue) || 0), 0);
                            const overallAvg = totalSeated > 0 ? (totalTableRev / totalSeated).toFixed(2) : '0.00';
                            const topTable = rawTables.length > 0 ? [...rawTables].sort((a, b) => (b.orderCount || 0) - (a.orderCount || 0))[0] : null;
                            const maxOrderCount = Math.max(...rawTables.map(t => t.orderCount || 0), 1);

                            return (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%' }}>
                                    {/* RAPOR KAĞIDI ÜST BAŞLIK VE KONTROLLER */}
                                    <div className="glass-panel" style={{ padding: '24px', borderRadius: '16px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', borderBottom: isDarkMode ? '1px solid rgba(255,255,255,0.08)' : '1px solid #e5e7eb', paddingBottom: '16px' }}>
                                            <div>
                                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                    <span style={{ fontSize: '28px' }}>🪑</span>
                                                    <div>
                                                        <h2 style={{ margin: 0, fontSize: isMobile ? '18px' : '22px', color: 'var(--text-main)', fontWeight: 800 }}>
                                                            Masa Kullanım & Doluluk Raporu
                                                        </h2>
                                                        <div style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                            Tarih Aralığı: <strong style={{ color: '#f2ca50' }}>{startDate.replace('T', ' ')}</strong> — <strong style={{ color: '#f2ca50' }}>{endDate.replace('T', ' ')}</strong>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                                <button
                                                    onClick={() => window.print()}
                                                    className="saray-btn-secondary"
                                                    style={{ padding: '8px 14px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}
                                                >
                                                    🖨️ Raporu Yazdır
                                                </button>
                                                <button
                                                    onClick={exportToExcel}
                                                    className="saray-btn-secondary"
                                                    style={{ padding: '8px 14px', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px', background: '#217346', color: 'white', borderColor: '#217346' }}
                                                >
                                                    📊 Excel İndir
                                                </button>
                                            </div>
                                        </div>

                                        {/* ÖZET KPI KARTLARI (RAPOR KAĞIDI ÖZETİ) */}
                                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', gap: '12px', marginTop: '16px' }}>
                                            <div style={{ background: isDarkMode ? 'rgba(255,255,255,0.03)' : '#f9fafb', border: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb', borderRadius: '12px', padding: '14px' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Toplam Masa Oturumu</div>
                                                <div style={{ fontSize: '20px', fontWeight: 800, color: '#3b82f6', marginTop: '4px' }}>{totalSeated} Kez</div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Kapanan fiş adedi</div>
                                            </div>

                                            <div style={{ background: isDarkMode ? 'rgba(255,255,255,0.03)' : '#f9fafb', border: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb', borderRadius: '12px', padding: '14px' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>En Çok Oturulan Masa</div>
                                                <div style={{ fontSize: '20px', fontWeight: 800, color: '#f2ca50', marginTop: '4px' }}>
                                                    {topTable ? topTable.name : '-'}
                                                </div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                                                    {topTable ? `${topTable.orderCount} oturum (${topTable.zone || 'Salon'})` : '-'}
                                                </div>
                                            </div>

                                            <div style={{ background: isDarkMode ? 'rgba(255,255,255,0.03)' : '#f9fafb', border: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb', borderRadius: '12px', padding: '14px' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Masa Başı Ortalama Tutar</div>
                                                <div style={{ fontSize: '20px', fontWeight: 800, color: '#10b981', marginTop: '4px' }}>{overallAvg} TL</div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>Oturum başına harcama</div>
                                            </div>

                                            <div style={{ background: isDarkMode ? 'rgba(255,255,255,0.03)' : '#f9fafb', border: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb', borderRadius: '12px', padding: '14px' }}>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase' }}>Toplam Masalar Hasılatı</div>
                                                <div style={{ fontSize: '20px', fontWeight: 800, color: '#eab308', marginTop: '4px' }}>{totalTableRev.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL</div>
                                                <div style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>{rawTables.length} kayıtlı masa</div>
                                            </div>
                                        </div>

                                        {/* ARAMA VE BÖLGE FİLTRELERİ */}
                                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '20px', paddingTop: '16px', borderTop: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb' }}>
                                            <div style={{ position: 'relative', width: isMobile ? '100%' : '280px' }}>
                                                <input
                                                    type="text"
                                                    placeholder="Masa veya salon ara..."
                                                    value={tableSearch}
                                                    onChange={(e) => setTableSearch(e.target.value)}
                                                    className="saray-input"
                                                    style={{ paddingLeft: '38px', width: '100%', fontSize: '13px' }}
                                                />
                                                <span className="material-symbols-outlined" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)', fontSize: '18px' }}>search</span>
                                            </div>

                                            {/* Alan/Bölge Butonları */}
                                            <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', maxWidth: '100%', paddingBottom: '4px' }}>
                                                {availableZones.map(z => (
                                                    <button
                                                        key={z}
                                                        type="button"
                                                        onClick={() => setTableZoneFilter(z)}
                                                        style={{
                                                            padding: '6px 12px',
                                                            borderRadius: '8px',
                                                            fontSize: '12px',
                                                            fontWeight: 600,
                                                            cursor: 'pointer',
                                                            whiteSpace: 'nowrap',
                                                            border: tableZoneFilter === z ? '1px solid #f2ca50' : (isDarkMode ? '1px solid rgba(255,255,255,0.08)' : '1px solid #e5e7eb'),
                                                            background: tableZoneFilter === z ? 'rgba(242,202,80,0.18)' : (isDarkMode ? 'rgba(255,255,255,0.03)' : '#f3f4f6'),
                                                            color: tableZoneFilter === z ? '#f2ca50' : 'var(--text-main)'
                                                        }}
                                                    >
                                                        {z === 'all' ? 'Tüm Bölgeler' : z}
                                                    </button>
                                                ))}
                                            </div>

                                            {/* Sıralama Seçenekleri */}
                                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                                                <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Sırala:</span>
                                                <select
                                                    value={tableSortField}
                                                    onChange={(e) => setTableSortField(e.target.value)}
                                                    className="saray-input"
                                                    style={{ padding: '6px 10px', fontSize: '12px', borderRadius: '8px' }}
                                                >
                                                    <option value="orderCount">Oturum Sayısı</option>
                                                    <option value="totalRevenue">Toplam Ciro</option>
                                                    <option value="avgOrder">Ortalama Hesap</option>
                                                    <option value="name">Masa Adı</option>
                                                </select>
                                                <button
                                                    type="button"
                                                    onClick={() => setTableSortDir(prev => prev === 'desc' ? 'asc' : 'desc')}
                                                    className="saray-btn-secondary"
                                                    style={{ padding: '6px 10px', fontSize: '12px', borderRadius: '8px' }}
                                                    title={tableSortDir === 'desc' ? 'Azalan' : 'Artan'}
                                                >
                                                    {tableSortDir === 'desc' ? '▼ Azalan' : '▲ Artan'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>

                                    {/* MASA RAPOR TABLOSU / KARTLARI */}
                                    <div className="glass-panel" style={{ padding: '0', borderRadius: '16px', overflow: 'hidden' }}>
                                        {isMobile ? (
                                            <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                {filtered.length === 0 ? (
                                                    <div style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>Masa bulunamadı</div>
                                                ) : (
                                                    filtered.map((item, index) => {
                                                        const rankMedal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `#${index + 1}`;
                                                        const percentage = maxOrderCount > 0 ? (item.orderCount / maxOrderCount) * 100 : 0;
                                                        const shareOfTotal = totalSeated > 0 ? ((item.orderCount / totalSeated) * 100).toFixed(1) : '0';

                                                        return (
                                                            <div key={item.id || index} style={{
                                                                background: isDarkMode ? 'rgba(255,255,255,0.03)' : '#ffffff',
                                                                border: isDarkMode ? '1px solid rgba(255,255,255,0.06)' : '1px solid #e5e7eb',
                                                                borderRadius: '12px',
                                                                padding: '16px',
                                                                display: 'flex',
                                                                flexDirection: 'column',
                                                                gap: '12px'
                                                            }}>
                                                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                        <span style={{ fontSize: '20px', fontWeight: 800 }}>{rankMedal}</span>
                                                                        <div>
                                                                            <strong style={{ fontSize: '16px', color: 'var(--text-main)', display: 'block' }}>{item.name}</strong>
                                                                            <span style={{ fontSize: '11px', color: 'var(--text-muted)', background: isDarkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb', padding: '2px 6px', borderRadius: '4px' }}>
                                                                                {item.zone || 'Salon'}
                                                                            </span>
                                                                        </div>
                                                                    </div>
                                                                    <div style={{ textAlign: 'right' }}>
                                                                        <div style={{ fontSize: '16px', fontWeight: 800, color: '#f2ca50' }}>{Number(item.totalRevenue).toLocaleString('tr-TR')} TL</div>
                                                                        <div style={{ fontSize: '12px', color: 'var(--text-main)', marginTop: '2px', fontWeight: 600 }}>{item.orderCount} Kez Oturuldu</div>
                                                                    </div>
                                                                </div>

                                                                {/* İlerleme Çubuğu */}
                                                                <div style={{ width: '100%', height: '6px', background: isDarkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb', borderRadius: '3px', overflow: 'hidden' }}>
                                                                    <div style={{ width: `${percentage}%`, height: '100%', background: 'linear-gradient(90deg, #f2ca50 0%, #eab308 100%)', borderRadius: '3px', transition: 'width 0.4s ease' }} />
                                                                </div>

                                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--text-muted)', borderTop: isDarkMode ? '1px solid rgba(255,255,255,0.04)' : '1px solid #f3f4f6', paddingTop: '8px' }}>
                                                                    <span>Toplamdaki Payı: <strong style={{ color: 'var(--text-main)' }}>%{shareOfTotal}</strong></span>
                                                                    <span>Ortalama Tutar: <strong style={{ color: 'var(--text-main)' }}>{Number(item.avgOrder).toLocaleString('tr-TR')} TL</strong></span>
                                                                </div>
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        ) : (
                                            <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                                <thead style={{ background: isDarkMode ? 'rgba(255,255,255,0.04)' : '#f9fafb' }}>
                                                    <tr style={{ borderBottom: isDarkMode ? '1px solid rgba(77,70,53,0.3)' : '1px solid #e5e7eb' }}>
                                                        <th style={{ textAlign: 'center', padding: '16px 20px', width: '70px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Sıra</th>
                                                        <th style={{ textAlign: 'left', padding: '16px 20px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Masa Adı</th>
                                                        <th style={{ textAlign: 'left', padding: '16px 20px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Bölge / Salon</th>
                                                        <th style={{ textAlign: 'center', padding: '16px 20px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Oturum Sayısı</th>
                                                        <th style={{ textAlign: 'left', padding: '16px 20px', width: '220px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Doluluk / Tercih Yoğunluğu</th>
                                                        <th style={{ textAlign: 'right', padding: '16px 20px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Ortalama Hesap</th>
                                                        <th style={{ textAlign: 'right', padding: '16px 20px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '13px' }}>Toplam Ciro</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {filtered.length === 0 ? (
                                                        <tr><td colSpan="7" style={{ textAlign: 'center', padding: '40px', color: 'var(--text-muted)' }}>Masa bulunamadı</td></tr>
                                                    ) : (
                                                        filtered.map((item, index) => {
                                                            const rankMedal = index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}`;
                                                            const percentage = maxOrderCount > 0 ? (item.orderCount / maxOrderCount) * 100 : 0;
                                                            const shareOfTotal = totalSeated > 0 ? ((item.orderCount / totalSeated) * 100).toFixed(1) : '0';

                                                            return (
                                                                <tr key={item.id || index} style={{ borderBottom: index === filtered.length - 1 ? 'none' : (isDarkMode ? '1px solid rgba(255,255,255,0.05)' : '1px solid #f3f4f6') }}>
                                                                    <td style={{ textAlign: 'center', padding: '16px 20px', fontSize: index < 3 ? '18px' : '14px', fontWeight: 700, color: index === 0 ? '#f2ca50' : index === 1 ? '#cbd5e1' : index === 2 ? '#d97706' : 'var(--text-muted)' }}>
                                                                        {rankMedal}
                                                                    </td>
                                                                    <td style={{ textAlign: 'left', padding: '16px 20px' }}>
                                                                        <div style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: '15px' }}>{item.name}</div>
                                                                    </td>
                                                                    <td style={{ textAlign: 'left', padding: '16px 20px' }}>
                                                                        <span style={{ fontSize: '12px', background: isDarkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb', color: 'var(--text-main)', padding: '3px 8px', borderRadius: '6px', fontWeight: 600 }}>
                                                                            {item.zone || 'Salon'}
                                                                        </span>
                                                                    </td>
                                                                    <td style={{ textAlign: 'center', padding: '16px 20px', color: 'var(--text-main)', fontWeight: 700 }}>
                                                                        <span style={{ background: isDarkMode ? 'rgba(242,202,80,0.12)' : 'rgba(242,202,80,0.2)', color: '#f2ca50', border: '1px solid rgba(242,202,80,0.3)', padding: '4px 10px', borderRadius: '8px' }}>
                                                                            {item.orderCount} Kez
                                                                        </span>
                                                                    </td>
                                                                    <td style={{ textAlign: 'left', padding: '16px 20px' }}>
                                                                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                                                            <div style={{ flex: 1, height: '6px', background: isDarkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb', borderRadius: '3px', overflow: 'hidden' }}>
                                                                                <div style={{ width: `${percentage}%`, height: '100%', background: 'linear-gradient(90deg, #f2ca50 0%, #eab308 100%)', borderRadius: '3px', transition: 'width 0.4s ease' }} />
                                                                            </div>
                                                                            <span style={{ fontSize: '12px', color: 'var(--text-muted)', minWidth: '45px', textAlign: 'right' }}>%{shareOfTotal}</span>
                                                                        </div>
                                                                    </td>
                                                                    <td style={{ textAlign: 'right', padding: '16px 20px', color: 'var(--text-main)', fontWeight: 600, fontSize: '14px' }}>
                                                                        {Number(item.avgOrder).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL
                                                                    </td>
                                                                    <td style={{ textAlign: 'right', padding: '16px 20px', color: '#f2ca50', fontWeight: 800, fontSize: '15px' }}>
                                                                        {Number(item.totalRevenue).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })
                                                    )}
                                                </tbody>
                                            </table>
                                        )}
                                        
                                        {/* Rapor Belgesi Alt Bilgi / Mühür */}
                                        <div style={{ padding: '16px 24px', background: isDarkMode ? 'rgba(255,255,255,0.02)' : '#f9fafb', borderTop: isDarkMode ? '1px solid rgba(255,255,255,0.05)' : '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', fontSize: '12px', color: 'var(--text-muted)' }}>
                                            <div>
                                                📌 Toplam Gösterilen: <strong style={{ color: 'var(--text-main)' }}>{filtered.length}</strong> masa | Toplam Oturum: <strong style={{ color: 'var(--text-main)' }}>{totalSeated}</strong> adet
                                            </div>
                                            <div>
                                                Adisyon POS Masalar Analiz Sistemi — Rapor Kağıdı
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })()
                    ) : activeTab === 'orders' ? (
                        /* ORDERS LIST TAB */
                        (() => {
                            const rawOrders = reportData.ordersList || [];
                            const filteredOrders = filterReceipts(rawOrders, false);

                            // Masa seçeneklerini oluştur (seçili kategoriye göre filtrele)
                            const tableSet = new Set();
                            (reportData.tablesList || []).forEach(tb => {
                                if (tb?.name) {
                                    const cat = getOrderCategory({ tableName: tb.name, tableZone: tb.zone });
                                    if (receiptTypeFilter === 'all' || cat === receiptTypeFilter) {
                                        tableSet.add(tb.name);
                                    }
                                }
                            });
                            rawOrders.forEach(o => {
                                if (o?.tableName) {
                                    const cat = getOrderCategory(o);
                                    if (receiptTypeFilter === 'all' || cat === receiptTypeFilter) {
                                        tableSet.add(o.tableName);
                                    }
                                }
                            });
                            const availableTableNames = Array.from(tableSet);

                            // Filtrelenen fişlerin toplam özeti
                            const filteredSummary = filteredOrders.reduce((acc, o) => {
                                const amt = parseFloat(o.totalAmount) || 0;
                                acc.total += amt;
                                const pm = o.paymentMethod || '';
                                if (pm === 'split' && Array.isArray(o.payments)) {
                                    o.payments.forEach(p => {
                                        const pAmt = parseFloat(p.amount) || 0;
                                        if (p.method === 'cash') acc.cash += pAmt;
                                        else if (p.method === 'pos' || p.method === 'credit_card') acc.pos += pAmt;
                                        else if (p.method === 'veresiye' || p.method === 'credit') acc.veresiye += pAmt;
                                    });
                                } else if (pm === 'cash') {
                                    acc.cash += amt;
                                } else if (pm === 'pos' || pm === 'credit_card') {
                                    acc.pos += amt;
                                } else if (pm === 'veresiye' || pm === 'credit') {
                                    acc.veresiye += amt;
                                }
                                return acc;
                            }, { cash: 0, pos: 0, veresiye: 0, total: 0 });

                            return (
                                <div className="glass-panel" style={{ padding: isMobile ? '16px' : '0', overflowX: 'auto' }}>
                                    {/* ÜST BAŞLIK & FİLTRELENMİŞ ÖZET */}
                                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: isMobile ? '0 0 16px 0' : '24px 24px 16px 24px', borderBottom: '1px solid rgba(255,255,255,0.05)', flexDirection: isMobile ? 'column' : 'row', gap: '12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                                            <h2 style={{ margin: 0, fontSize: isMobile ? '18px' : '20px' }}>📜 Geçmiş Fişler</h2>
                                            <span style={{ background: 'rgba(242, 202, 80, 0.15)', color: '#f2ca50', border: '1px solid rgba(242, 202, 80, 0.3)', padding: '4px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 700 }}>
                                                {hasActiveReceiptFilters ? `${filteredOrders.length} / ${rawOrders.length} Fiş` : `${rawOrders.length} Fiş`}
                                            </span>
                                        </div>
                                        <div style={{ display: 'flex', gap: '15px', fontSize: isMobile ? '13px' : '15px', fontWeight: 'bold', flexWrap: 'wrap', justifyContent: 'center' }}>
                                            <div style={{ color: '#4edea3' }}>Nakit: {filteredSummary.cash.toFixed(2)} TL</div>
                                            <div style={{ color: '#f2ca50' }}>POS: {filteredSummary.pos.toFixed(2)} TL</div>
                                            {filteredSummary.veresiye > 0 && (
                                                <div style={{ color: '#ffb74d' }}>Veresiye: {filteredSummary.veresiye.toFixed(2)} TL</div>
                                            )}
                                            <div style={{ color: 'var(--text-main)', borderLeft: '1px solid rgba(255,255,255,0.2)', paddingLeft: '15px' }}>
                                                {hasActiveReceiptFilters ? 'Filtreli Toplam:' : 'Toplam Ciro:'} {filteredSummary.total.toFixed(2)} TL
                                            </div>
                                        </div>
                                    </div>

                                    {/* GELİŞMİŞ FİŞ FİLTRELEME ÇUBUĞU */}
                                    <div style={{ padding: isMobile ? '12px 0' : '16px 24px', background: 'rgba(0,0,0,0.2)', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: isMobile ? '12px' : '0' }}>
                                        {/* Satır 1: Sipariş Türü Butonları + Masa Seçimi + Ödeme Yöntemi */}
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
                                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                                {[
                                                    { id: 'all', label: '📋 Tümü' },
                                                    { id: 'salon', label: '🍽️ Salon' },
                                                    { id: 'paket', label: '🛵 Paket' },
                                                    { id: 'gelal', label: '🛍️ Gel-Al' }
                                                ].map(tab => {
                                                    const active = receiptTypeFilter === tab.id;
                                                    return (
                                                        <button
                                                            key={tab.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setReceiptTypeFilter(tab.id);
                                                                setReceiptTableFilter('all');
                                                            }}
                                                            style={{
                                                                padding: '8px 14px',
                                                                borderRadius: '8px',
                                                                border: active ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                                                background: active ? 'rgba(242, 202, 80, 0.2)' : 'rgba(255,255,255,0.04)',
                                                                color: active ? '#f2ca50' : 'var(--text-main)',
                                                                fontWeight: active ? 700 : 500,
                                                                fontSize: '13px',
                                                                cursor: 'pointer'
                                                            }}
                                                        >
                                                            {tab.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flex: isMobile ? '1 1 100%' : '0 1 auto' }}>
                                                <select
                                                    value={receiptTableFilter}
                                                    onChange={(e) => setReceiptTableFilter(e.target.value)}
                                                    className="saray-input"
                                                    style={{ minWidth: '165px', padding: '8px 12px', fontSize: '13px' }}
                                                >
                                                    <option value="all">🪑 Tüm Masalar / Paketler</option>
                                                    {availableTableNames.map(name => (
                                                        <option key={name} value={name}>{name}</option>
                                                    ))}
                                                </select>

                                                <select
                                                    value={receiptMethodFilter}
                                                    onChange={(e) => setReceiptMethodFilter(e.target.value)}
                                                    className="saray-input"
                                                    style={{ minWidth: '175px', padding: '8px 12px', fontSize: '13px' }}
                                                >
                                                    <option value="all">💳 Tüm Ödeme Yöntemleri</option>
                                                    <option value="cash">💵 Nakit</option>
                                                    <option value="pos">💳 Kredi Kartı / POS</option>
                                                    <option value="veresiye">📒 Veresiye</option>
                                                    <option value="split">➗ Parçalı Ödeme</option>
                                                    <option value="ikram">🎁 İkram</option>
                                                </select>
                                            </div>
                                        </div>

                                        {/* Satır 2: Paket/Gel-Al İsim/Adres Arama + Fiyat Aralığı + Temizle */}
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                                            <div style={{ flex: '1 1 260px', position: 'relative' }}>
                                                <input
                                                    type="text"
                                                    value={receiptSearch}
                                                    onChange={(e) => setReceiptSearch(e.target.value)}
                                                    placeholder="🔍 Paket/Gel-Al müşteri ismi, adres, not, masa, fiş no veya ürün ara..."
                                                    className="saray-input"
                                                    style={{ width: '100%', padding: '9px 14px', fontSize: '13px' }}
                                                />
                                            </div>

                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flex: isMobile ? '1 1 100%' : '0 0 auto' }}>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={receiptMinPrice}
                                                    onChange={(e) => setReceiptMinPrice(e.target.value)}
                                                    placeholder="Min ₺"
                                                    className="saray-input"
                                                    style={{ width: isMobile ? '100%' : '105px', padding: '9px 10px', fontSize: '13px' }}
                                                />
                                                <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>-</span>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={receiptMaxPrice}
                                                    onChange={(e) => setReceiptMaxPrice(e.target.value)}
                                                    placeholder="Max ₺"
                                                    className="saray-input"
                                                    style={{ width: isMobile ? '100%' : '105px', padding: '9px 10px', fontSize: '13px' }}
                                                />
                                            </div>

                                            {hasActiveReceiptFilters && (
                                                <button
                                                    type="button"
                                                    onClick={clearReceiptFilters}
                                                    style={{
                                                        padding: '9px 14px',
                                                        borderRadius: '8px',
                                                        border: '1px solid rgba(255, 82, 82, 0.35)',
                                                        background: 'rgba(255, 82, 82, 0.12)',
                                                        color: '#ff6b6b',
                                                        fontWeight: 700,
                                                        fontSize: '13px',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    ✕ Filtreleri Temizle
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {isMobile ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            {filteredOrders.length === 0 ? (
                                                <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                                    {hasActiveReceiptFilters ? 'Filtrelere uygun fiş bulunamadı' : 'Sipariş kaydı yok'}
                                                </div>
                                            ) : (
                                                filteredOrders.map((order, index) => {
                                                    const badge = getOrderTypeBadge(order);
                                                    const firstTime = order.createdAt ? new Date(order.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
                                                    const lastTime = order.updatedAt ? new Date(order.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
                                                    const dateStr = order.updatedAt ? new Date(order.updatedAt).toLocaleDateString('tr-TR') : '';
                                                    return (
                                                        <div onClick={() => setSelectedReceipt(order)} key={order.id || index} style={{ cursor: 'pointer', padding: '16px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                    <span style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: '15px' }}>#{order.dailyOrderNumber || order.id}</span>
                                                                    <span style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, padding: '3px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>
                                                                        {badge.icon} {badge.label}
                                                                    </span>
                                                                </div>
                                                                <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{dateStr} • İlk: {firstTime} / Son: {lastTime}</span>
                                                            </div>

                                                            {(order.customerAddress || order.customerName || order.note) && (
                                                                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', background: 'rgba(255,255,255,0.03)', padding: '8px 10px', borderRadius: '8px', fontSize: '13px' }}>
                                                                    {order.customerAddress && (
                                                                        <div style={{ color: '#34d399', fontWeight: 700 }}>👤 {order.customerAddress}</div>
                                                                    )}
                                                                    {order.customerName && (
                                                                        <div style={{ color: '#ffb74d', fontWeight: 600 }}>📒 Veresiye: {order.customerName}</div>
                                                                    )}
                                                                    {order.note && (
                                                                        <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>📝 Not: {order.note}</div>
                                                                    )}
                                                                </div>
                                                            )}

                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: '10px' }}>
                                                                <div>
                                                                    <div style={{ fontSize: '12px', color: '#8a8070', marginBottom: '4px' }}>Yöntem</div>
                                                                    <div style={{ color: 'var(--text-main)', fontSize: '14px', fontWeight: 500 }}>
                                                                        {order.paymentMethod === 'split' ? (
                                                                            (() => {
                                                                                const _c = order.payments?.find(p => p.method === 'cash')?.amount || 0;
                                                                                const _p = order.payments?.find(p => p.method === 'pos' || p.method === 'credit_card')?.amount || 0;
                                                                                const _i = order.payments?.find(p => p.method === 'ikram')?.amount || 0;
                                                                                const _v = order.payments?.find(p => p.method === 'veresiye' || p.method === 'credit')?.amount || 0;
                                                                                const pts = [];
                                                                                if (_c > 0) pts.push(`N: ${_c}`);
                                                                                if (_p > 0) pts.push(`K: ${_p}`);
                                                                                if (_i > 0) pts.push(`🎁 İkram: ${_i}`);
                                                                                if (_v > 0) pts.push(`📒 Veresiye: ${_v}`);
                                                                                return pts.length ? pts.join(' / ') : 'Parçalı';
                                                                            })()
                                                                        ) : (
                                                                            order.paymentMethod === 'pos' || order.paymentMethod === 'credit_card' ? t('creditCard') :
                                                                                order.paymentMethod === 'cash' ? t('cash') :
                                                                                    order.paymentMethod === 'nakit_pos' ? `${t('cash')} / POS` :
                                                                                        order.paymentMethod === 'ikram' || order.status === 'completed' ? '🎁 İkram' :
                                                                                            (order.paymentMethod === 'veresiye' || order.paymentMethod === 'credit') ? `${t('credit')} (${order.customerName || '-'})` : '-'
                                                                        )}
                                                                    </div>
                                                                </div>
                                                                <div style={{ textAlign: 'right' }}>
                                                                    <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{Number(order.totalAmount || 0).toFixed(2)} TL</div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                    ) : (
                                        <div style={{ minHeight: openColumnMenu ? '340px' : 'auto' }} onClick={() => openColumnMenu && setOpenColumnMenu(null)}>
                                        <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                            <thead style={{ background: 'rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                                <tr>
                                                    {renderInteractiveHeaderCell({ field: 'receiptNo', label: t('receiptNo'), align: 'left', availableTableNames })}
                                                    {renderInteractiveHeaderCell({ field: 'table', label: 'Masa / Tür', align: 'left', availableTableNames })}
                                                    {renderInteractiveHeaderCell({ field: 'customer', label: 'Müşteri / Açıklama', align: 'left', availableTableNames })}
                                                    {renderInteractiveHeaderCell({ field: 'time', label: 'İlk / Son İşlem', align: 'left', availableTableNames })}
                                                    {renderInteractiveHeaderCell({ field: 'amount', label: t('amount'), align: 'left', availableTableNames })}
                                                    {renderInteractiveHeaderCell({ field: 'method', label: t('method'), align: 'left', availableTableNames })}
                                                    {renderInteractiveHeaderCell({ field: 'status', label: t('status'), align: 'right', availableTableNames })}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredOrders.map((order, index) => {
                                                    const badge = getOrderTypeBadge(order);
                                                    const firstTime = order.createdAt ? new Date(order.createdAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
                                                    const lastTime = order.updatedAt ? new Date(order.updatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '--:--';
                                                    const dateStr = order.updatedAt ? new Date(order.updatedAt).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
                                                    return (
                                                        <tr onClick={() => setSelectedReceipt(order)} key={order.id || index} style={{ cursor: 'pointer', borderBottom: index === filteredOrders.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                                            <td style={{ padding: '14px 20px', color: 'var(--text-main)', fontWeight: 700 }}>#{order.dailyOrderNumber || order.id}</td>
                                                            <td style={{ padding: '14px 20px' }}>
                                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>
                                                                    {badge.icon} {badge.label}
                                                                </span>
                                                            </td>
                                                            <td style={{ padding: '14px 20px', fontSize: '13px' }}>
                                                                {order.customerAddress ? (
                                                                    <div style={{ color: '#34d399', fontWeight: 700 }}>👤 {order.customerAddress}</div>
                                                                ) : null}
                                                                {order.customerName ? (
                                                                    <div style={{ color: '#ffb74d', fontWeight: 600 }}>📒 {order.customerName}</div>
                                                                ) : null}
                                                                {order.note ? (
                                                                    <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>📝 {order.note}</div>
                                                                ) : null}
                                                                {!order.customerAddress && !order.customerName && !order.note && (
                                                                    <span style={{ color: 'var(--text-muted)' }}>-</span>
                                                                )}
                                                            </td>
                                                            <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '13px' }}>
                                                                <div style={{ color: 'var(--text-main)', fontWeight: 600 }}>İlk: {firstTime} • Son: {lastTime}</div>
                                                                <div style={{ fontSize: '11px', opacity: 0.75 }}>{dateStr}</div>
                                                            </td>
                                                            <td style={{ padding: '14px 20px', color: '#f2ca50', fontWeight: 700, fontSize: '15px' }}>{Number(order.totalAmount || 0).toFixed(2)} TL</td>
                                                            <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '14px' }}>
                                                                {order.paymentMethod === 'split' ? (
                                                                    <span style={{ fontSize: '12px', background: 'rgba(255,255,255,0.1)', padding: '4px 8px', borderRadius: '4px' }}>
                                                                        {(() => {
                                                                            const _c = order.payments?.find(p => p.method === 'cash')?.amount || 0;
                                                                            const _p = order.payments?.find(p => p.method === 'pos' || p.method === 'credit_card')?.amount || 0;
                                                                            const _i = order.payments?.find(p => p.method === 'ikram')?.amount || 0;
                                                                            const _v = order.payments?.find(p => p.method === 'veresiye' || p.method === 'credit')?.amount || 0;
                                                                            const pts = [];
                                                                            if (_c > 0) pts.push(`N: ${_c}`);
                                                                            if (_p > 0) pts.push(`K: ${_p}`);
                                                                            if (_i > 0) pts.push(`🎁 İkram: ${_i}`);
                                                                            if (_v > 0) pts.push(`📒 Veresiye: ${_v}`);
                                                                            return pts.length ? pts.join(' / ') : 'Parçalı';
                                                                        })()}
                                                                    </span>
                                                                ) : (
                                                                    order.paymentMethod === 'pos' || order.paymentMethod === 'credit_card' ? t('creditCard') :
                                                                        order.paymentMethod === 'cash' ? t('cash') :
                                                                            order.paymentMethod === 'nakit_pos' ? `${t('cash')} / POS` :
                                                                                order.paymentMethod === 'ikram' || order.status === 'completed' ? '🎁 İkram' :
                                                                                    (order.paymentMethod === 'veresiye' || order.paymentMethod === 'credit') ? `${t('credit')} (${order.customerName || '-'})` : '-'
                                                                )}
                                                            </td>
                                                            <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                                                <span style={{ background: 'rgba(78,222,163,0.15)', color: '#4edea3', border: '1px solid rgba(78,222,163,0.3)', padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>{t('completed')}</span>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                                {filteredOrders.length === 0 && (
                                                    <tr>
                                                        <td colSpan="7" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>
                                                            {hasActiveReceiptFilters ? 'Filtrelere uygun fiş bulunamadı' : 'Sipariş kaydı yok'}
                                                        </td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                        </div>
                                    )}
                                </div>
                            );
                        })()
                    ) : (
                        /* CANCELLED ORDERS TAB */
                        (() => {
                            const rawCancelled = reportData.cancelledOrdersList || [];
                            const filteredCancelled = filterReceipts(rawCancelled, true);

                            const tableSet = new Set();
                            (reportData.tablesList || []).forEach(tb => {
                                if (tb?.name) {
                                    const cat = getOrderCategory({ tableName: tb.name, tableZone: tb.zone });
                                    if (receiptTypeFilter === 'all' || cat === receiptTypeFilter) {
                                        tableSet.add(tb.name);
                                    }
                                }
                            });
                            rawCancelled.forEach(o => {
                                if (o?.tableName) {
                                    const cat = getOrderCategory(o);
                                    if (receiptTypeFilter === 'all' || cat === receiptTypeFilter) {
                                        tableSet.add(o.tableName);
                                    }
                                }
                            });
                            const availableTableNames = Array.from(tableSet);

                            return (
                                <div className="glass-panel" style={{ padding: isMobile ? '16px' : '0', overflowX: 'auto' }}>
                                    {/* İPTALLER FİLTRE ÇUBUĞU */}
                                    <div style={{ padding: isMobile ? '12px 0' : '16px 24px', background: 'rgba(0,0,0,0.2)', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: '12px', marginBottom: isMobile ? '12px' : '0' }}>
                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', justifyContent: 'space-between' }}>
                                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                                {[
                                                    { id: 'all', label: '📋 Tümü' },
                                                    { id: 'salon', label: '🍽️ Salon' },
                                                    { id: 'paket', label: '🛵 Paket' },
                                                    { id: 'gelal', label: '🛍️ Gel-Al' }
                                                ].map(tab => {
                                                    const active = receiptTypeFilter === tab.id;
                                                    return (
                                                        <button
                                                            key={tab.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setReceiptTypeFilter(tab.id);
                                                                setReceiptTableFilter('all');
                                                            }}
                                                            style={{
                                                                padding: '8px 14px',
                                                                borderRadius: '8px',
                                                                border: active ? '1px solid #f2ca50' : '1px solid rgba(255,255,255,0.1)',
                                                                background: active ? 'rgba(242, 202, 80, 0.2)' : 'rgba(255,255,255,0.04)',
                                                                color: active ? '#f2ca50' : 'var(--text-main)',
                                                                fontWeight: active ? 700 : 500,
                                                                fontSize: '13px',
                                                                cursor: 'pointer'
                                                            }}
                                                        >
                                                            {tab.label}
                                                        </button>
                                                    );
                                                })}
                                            </div>

                                            <select
                                                value={receiptTableFilter}
                                                onChange={(e) => setReceiptTableFilter(e.target.value)}
                                                className="saray-input"
                                                style={{ minWidth: '170px', padding: '8px 12px', fontSize: '13px' }}
                                            >
                                                <option value="all">🪑 Tüm Masalar / Paketler</option>
                                                {availableTableNames.map(name => (
                                                    <option key={name} value={name}>{name}</option>
                                                ))}
                                            </select>
                                        </div>

                                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                                            <div style={{ flex: '1 1 260px' }}>
                                                <input
                                                    type="text"
                                                    value={receiptSearch}
                                                    onChange={(e) => setReceiptSearch(e.target.value)}
                                                    placeholder="🔍 İptal edilen fişte müşteri adı, adres, sebep, masa veya fiş no ara..."
                                                    className="saray-input"
                                                    style={{ width: '100%', padding: '9px 14px', fontSize: '13px' }}
                                                />
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={receiptMinPrice}
                                                    onChange={(e) => setReceiptMinPrice(e.target.value)}
                                                    placeholder="Min ₺"
                                                    className="saray-input"
                                                    style={{ width: '105px', padding: '9px 10px', fontSize: '13px' }}
                                                />
                                                <span style={{ color: 'var(--text-muted)', fontWeight: 700 }}>-</span>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={receiptMaxPrice}
                                                    onChange={(e) => setReceiptMaxPrice(e.target.value)}
                                                    placeholder="Max ₺"
                                                    className="saray-input"
                                                    style={{ width: '105px', padding: '9px 10px', fontSize: '13px' }}
                                                />
                                            </div>
                                            {hasActiveReceiptFilters && (
                                                <button
                                                    type="button"
                                                    onClick={clearReceiptFilters}
                                                    style={{
                                                        padding: '9px 14px',
                                                        borderRadius: '8px',
                                                        border: '1px solid rgba(255, 82, 82, 0.35)',
                                                        background: 'rgba(255, 82, 82, 0.12)',
                                                        color: '#ff6b6b',
                                                        fontWeight: 700,
                                                        fontSize: '13px',
                                                        cursor: 'pointer'
                                                    }}
                                                >
                                                    ✕ Filtreleri Temizle
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {isMobile ? (
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                            {filteredCancelled.length === 0 ? (
                                                <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>İptal edilen sipariş yok</div>
                                            ) : (
                                                filteredCancelled.map((order, index) => {
                                                    const badge = getOrderTypeBadge(order);
                                                    return (
                                                        <div onClick={() => setSelectedReceipt(order)} key={order.id || index} style={{ cursor: 'pointer', padding: '16px', background: 'rgba(255,82,82,0.05)', border: '1px solid rgba(255,82,82,0.15)', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                                                    <span style={{ color: 'var(--text-main)', fontWeight: 700, fontSize: '15px' }}>#{order.dailyOrderNumber || order.id}</span>
                                                                    <span style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, padding: '3px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>
                                                                        {badge.icon} {badge.label}
                                                                    </span>
                                                                </div>
                                                                <span style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{new Date(order.updatedAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                                            </div>
                                                            {order.customerAddress && (
                                                                <div style={{ color: '#34d399', fontWeight: 700, fontSize: '13px' }}>👤 {order.customerAddress}</div>
                                                            )}
                                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,82,82,0.1)', paddingTop: '12px' }}>
                                                                <div>
                                                                    <div style={{ fontSize: '12px', color: '#8a8070', marginBottom: '4px' }}>Sebep</div>
                                                                    <div style={{ color: '#ff5252', fontSize: '14px', fontWeight: 600 }}>{order.cancellationReason || '-'}</div>
                                                                </div>
                                                                <div style={{ textAlign: 'right' }}>
                                                                    <div style={{ fontSize: '18px', fontWeight: 800, color: '#f2ca50' }}>{Number(order.totalAmount || 0).toFixed(2)} TL</div>
                                                                </div>
                                                            </div>
                                                            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
                                                                <span style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>İptal Edildi</span>
                                                            </div>
                                                        </div>
                                                    );
                                                })
                                            )}
                                        </div>
                                    ) : (
                                        <div style={{ minHeight: openColumnMenu ? '340px' : 'auto' }} onClick={() => openColumnMenu && setOpenColumnMenu(null)}>
                                        <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                                            <thead style={{ background: 'rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                                <tr>
                                                    {renderInteractiveHeaderCell({ field: 'receiptNo', label: 'Fiş No', align: 'left', availableTableNames, isCancelledTab: true })}
                                                    {renderInteractiveHeaderCell({ field: 'table', label: 'Masa / Tür', align: 'left', availableTableNames, isCancelledTab: true })}
                                                    {renderInteractiveHeaderCell({ field: 'customer', label: 'Müşteri / Açıklama', align: 'left', availableTableNames, isCancelledTab: true })}
                                                    {renderInteractiveHeaderCell({ field: 'time', label: 'Saat', align: 'left', availableTableNames, isCancelledTab: true })}
                                                    {renderInteractiveHeaderCell({ field: 'amount', label: 'Tutar', align: 'left', availableTableNames, isCancelledTab: true })}
                                                    {renderInteractiveHeaderCell({ field: 'method', label: 'Sebep', align: 'left', availableTableNames, isCancelledTab: true })}
                                                    {renderInteractiveHeaderCell({ field: 'status', label: 'Durum', align: 'right', availableTableNames, isCancelledTab: true })}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredCancelled.map((order, index) => {
                                                    const badge = getOrderTypeBadge(order);
                                                    return (
                                                        <tr onClick={() => setSelectedReceipt(order)} key={order.id || index} style={{ cursor: 'pointer', borderBottom: index === filteredCancelled.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                                            <td style={{ padding: '14px 20px', color: 'var(--text-main)', fontWeight: 700 }}>#{order.dailyOrderNumber || order.id}</td>
                                                            <td style={{ padding: '14px 20px' }}>
                                                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>
                                                                    {badge.icon} {badge.label}
                                                                </span>
                                                            </td>
                                                            <td style={{ padding: '14px 20px', fontSize: '13px' }}>
                                                                {order.customerAddress ? <div style={{ color: '#34d399', fontWeight: 700 }}>👤 {order.customerAddress}</div> : '-'}
                                                            </td>
                                                            <td style={{ padding: '14px 20px', color: 'var(--text-muted)', fontSize: '13px' }}>{new Date(order.updatedAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                                                            <td style={{ padding: '14px 20px', color: '#f2ca50', fontWeight: 700, fontSize: '15px' }}>{Number(order.totalAmount || 0).toFixed(2)} TL</td>
                                                            <td style={{ padding: '14px 20px', color: '#ff5252', fontSize: '14px' }}>{order.cancellationReason || '-'}</td>
                                                            <td style={{ padding: '14px 20px', textAlign: 'right' }}>
                                                                <span style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '4px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>İptal Edildi</span>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                                {filteredCancelled.length === 0 && (
                                                    <tr>
                                                        <td colSpan="7" style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)' }}>İptal edilen sipariş yok</td>
                                                    </tr>
                                                )}
                                            </tbody>
                                        </table>
                                        </div>
                                    )}
                                </div>
                            );
                        })()
                    )}

                    {reportData && (activeTab === 'orders' || activeTab === 'cancelled') && (() => {
                        const pagination = activeTab === 'orders'
                            ? reportData.ordersPagination
                            : reportData.cancelledOrdersPagination;
                        if (!pagination || pagination.totalPages <= 1) return null;
                        
                        const getPageNumbers = () => {
                            const pages = [];
                            const { page, totalPages } = pagination;
                            let start = Math.max(1, page - 2);
                            let end = Math.min(totalPages, page + 2);
                            if (page <= 3) end = Math.min(totalPages, 5);
                            if (page >= totalPages - 2) start = Math.max(1, totalPages - 4);
                            
                            for (let i = start; i <= end; i++) {
                                pages.push(i);
                            }
                            return pages;
                        };

                        return (
                            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '6px', margin: '24px 0', flexWrap: 'wrap' }}>
                                <button
                                    className="app-btn-secondary"
                                    disabled={pagination.page <= 1}
                                    style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: pagination.page <= 1 ? 0.5 : 1, cursor: pagination.page <= 1 ? 'not-allowed' : 'pointer' }}
                                    onClick={() => changeReportPage(activeTab, 1)}
                                >{t('first') || 'İlk'}</button>
                                <button
                                    className="app-btn-secondary"
                                    disabled={pagination.page <= 1}
                                    style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: pagination.page <= 1 ? 0.5 : 1, cursor: pagination.page <= 1 ? 'not-allowed' : 'pointer' }}
                                    onClick={() => changeReportPage(activeTab, pagination.page - 1)}
                                >◀ {t('previous')}</button>
                                
                                {getPageNumbers().map(p => (
                                    <button
                                        key={p}
                                        onClick={() => changeReportPage(activeTab, p)}
                                        style={{ 
                                            width: '36px', height: '36px', borderRadius: '8px', border: p === pagination.page ? 'none' : '1px solid rgba(255,255,255,0.1)', 
                                            background: p === pagination.page ? '#f2ca50' : 'transparent', 
                                            color: p === pagination.page ? '#000' : 'var(--text-main)', 
                                            fontWeight: p === pagination.page ? 800 : 500, 
                                            cursor: 'pointer', transition: 'all 0.2s', display: 'flex', alignItems: 'center', justifyContent: 'center' 
                                        }}
                                    >
                                        {p}
                                    </button>
                                ))}
                                
                                <button
                                    className="app-btn-secondary"
                                    disabled={pagination.page >= pagination.totalPages}
                                    style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: pagination.page >= pagination.totalPages ? 0.5 : 1, cursor: pagination.page >= pagination.totalPages ? 'not-allowed' : 'pointer' }}
                                    onClick={() => changeReportPage(activeTab, pagination.page + 1)}
                                >{t('next')} ▶</button>
                                <button
                                    className="app-btn-secondary"
                                    disabled={pagination.page >= pagination.totalPages}
                                    style={{ padding: '8px 12px', fontSize: '13px', borderRadius: '8px', opacity: pagination.page >= pagination.totalPages ? 0.5 : 1, cursor: pagination.page >= pagination.totalPages ? 'not-allowed' : 'pointer' }}
                                    onClick={() => changeReportPage(activeTab, pagination.totalPages)}
                                >{t('last') || 'Son'}</button>
                            </div>
                        );
                    })()}


                    {selectedReceipt && (() => {
                        const badge = getOrderTypeBadge(selectedReceipt);
                        return (
                            <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.8)', zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '20px' }}>
                                <div className="glass-panel" style={{ width: '100%', maxWidth: '500px', maxHeight: '90vh', overflowY: 'auto', padding: '24px', position: 'relative' }}>
                                    <button 
                                        onClick={() => setSelectedReceipt(null)} 
                                        style={{ position: 'absolute', top: '24px', right: '24px', background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '24px' }}
                                    >×</button>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px', flexWrap: 'wrap' }}>
                                        <h3 style={{ margin: 0, color: 'var(--text-main)', fontSize: '20px' }}>Fiş Detayı #{selectedReceipt.dailyOrderNumber || selectedReceipt.id}</h3>
                                        <span style={{ background: badge.bg, color: badge.color, border: `1px solid ${badge.border}`, padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>
                                            {badge.icon} {badge.label}
                                        </span>
                                    </div>
                                    
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '16px', color: 'var(--text-muted)', fontSize: '13px', background: 'rgba(255,255,255,0.03)', padding: '12px', borderRadius: '10px' }}>
                                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                                            <span>İlk İşlem: <strong style={{ color: 'var(--text-main)' }}>{selectedReceipt.createdAt ? new Date(selectedReceipt.createdAt).toLocaleString('tr-TR') : '-'}</strong></span>
                                            <span>Durum: <strong style={{ color: selectedReceipt.cancellationReason ? '#ff5252' : '#4edea3' }}>{selectedReceipt.cancellationReason ? 'İptal Edildi' : 'Ödendi'}</strong></span>
                                        </div>
                                        <div>
                                            <span>Son İşlem: <strong style={{ color: 'var(--text-main)' }}>{selectedReceipt.updatedAt ? new Date(selectedReceipt.updatedAt).toLocaleString('tr-TR') : '-'}</strong></span>
                                        </div>
                                        {selectedReceipt.customerAddress && (
                                            <div style={{ color: '#34d399', fontWeight: 700, marginTop: '4px' }}>
                                                👤 Müşteri / Adres: {selectedReceipt.customerAddress}
                                            </div>
                                        )}
                                        {selectedReceipt.customerName && (
                                            <div style={{ color: '#ffb74d', fontWeight: 600 }}>
                                                📒 Veresiye Müşterisi: {selectedReceipt.customerName}
                                            </div>
                                        )}
                                        {selectedReceipt.note && (
                                            <div style={{ color: 'var(--text-main)' }}>
                                                📝 Sipariş Notu: {selectedReceipt.note}
                                            </div>
                                        )}
                                    </div>
                                    
                                    <div style={{ background: 'rgba(255,255,255,0.03)', borderRadius: '12px', padding: '16px', marginBottom: '24px' }}>
                                        {selectedReceipt.OrderItems && selectedReceipt.OrderItems.length > 0 ? (
                                            selectedReceipt.OrderItems.map((item, idx) => (
                                                <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: idx === selectedReceipt.OrderItems.length - 1 ? '0' : '12px', borderBottom: idx === selectedReceipt.OrderItems.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)', paddingBottom: idx === selectedReceipt.OrderItems.length - 1 ? '0' : '12px' }}>
                                                    <div>
                                                        <div style={{ color: 'var(--text-main)', fontWeight: 600 }}>{item.quantity}x {item.Product ? item.Product.name : 'Ürün'}</div>
                                                        {item.notes && <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Not: {item.notes}</div>}
                                                    </div>
                                                    <div style={{ color: (item.isWaste || selectedReceipt.status === 'cancelled' || selectedReceipt.cancellationReason) ? '#ff5252' : '#f2ca50', fontWeight: 700, textAlign: 'right' }}>
                                                        {item.totalPrice || ((parseFloat(item.price) || 0) * (parseInt(item.quantity, 10) || 1)).toFixed(2)} TL
                                                        {(item.isWaste || selectedReceipt.status === 'cancelled' || selectedReceipt.cancellationReason) && (
                                                            <div style={{ fontSize: '11px', marginTop: '4px' }}>(İptal Edildi)</div>
                                                        )}
                                                    </div>
                                                </div>
                                            ))
                                        ) : (
                                            <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '16px' }}>Ürün detayı bulunamadı</div>
                                        )}
                                    </div>
                                    
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '16px' }}>
                                        <span style={{ color: 'var(--text-muted)', fontSize: '16px', fontWeight: 600 }}>Toplam</span>
                                        <span style={{ color: '#f2ca50', fontSize: '24px', fontWeight: 800 }}>{Number(selectedReceipt.totalAmount || 0).toFixed(2)} TL</span>
                                    </div>
                                    
                                    {!selectedReceipt.cancellationReason && (
                                        <div style={{ display: 'flex', gap: '8px', marginTop: '16px', justifyContent: 'center' }}>
                                            <button onClick={() => setEditPaymentModal({ isOpen: true, order: selectedReceipt })} style={{ background: 'var(--warning-color)', padding: '10px 16px', border: 'none', borderRadius: '8px', cursor: 'pointer', color: 'white', fontWeight: 700 }}>
                                                ✏️ Ödeme Yöntemini Düzenle
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })()}

            {/* EDIT PAYMENT MODAL */}
            {editPaymentModal.isOpen && editPaymentModal.order && (
                <div className="saray-modal-overlay">
                    <div className="saray-modal-content" style={{ maxWidth: '400px' }}>
                        <h2>Ödeme Yöntemi Düzenle</h2>
                        <p style={{ marginBottom: '1rem', color: 'var(--text-muted)' }}>
                            Bu işlem geçmiş siparişin ödeme yöntemini değiştirecek ve raporları etkileyecektir.
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                            <button onClick={() => handleEditPaymentSubmit(editPaymentModal.order.id, 'cash')} className="saray-btn" style={{ background: 'var(--success-color)' }}>Nakit Olarak Değiştir</button>
                            <button onClick={() => handleEditPaymentSubmit(editPaymentModal.order.id, 'pos')} className="saray-btn" style={{ background: 'var(--info-color)' }}>POS Olarak Değiştir</button>
                            <button onClick={() => setEditPaymentModal({ isOpen: false, order: null })} className="saray-btn" style={{ background: 'var(--danger-color)' }}>İptal Et</button>
                        </div>
                    </div>
                </div>
            )}
                    <ConfirmationModal
                        isOpen={resetConfirmOpen}
                        title={t('resetRevenueConfirmTitle')}
                        message={t('resetRevenueConfirmMessage').replace('{date}', startDate)}
                        onConfirm={confirmReset}
                        onCancel={() => setResetConfirmOpen(false)}
                    />

                </div>
            ) : null}
        </div>
    );
}



function ExpensesManagement({ isMobile, setConfirmModal, confirmModal }) {
    const { t } = useLanguage();
    const [expenses, setExpenses] = useState([]);
    const [expensePage, setExpensePage] = useState(1);
    const [expenseTotalPages, setExpenseTotalPages] = useState(1);
    const [newExpense, setNewExpense] = useState({ description: '', amount: '', category: 'Genel', date: new Date().toISOString().split('T')[0] });

    useEffect(() => {
        fetchExpenses();
    }, []);

    function fetchExpenses(page = 1) {
        fetch(`/api/expenses?page=${page}&limit=20`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        }).then(res => res.json()).then(data => {
            if(data.expenses) {
                setExpenses(data.expenses);
                setExpensePage(data.currentPage);
                setExpenseTotalPages(data.totalPages);
            } else {
                setExpenses(Array.isArray(data) ? data : []);
            }
        });
    };

    const handleAddExpense = (e) => {
        e.preventDefault();
        fetch('/api/expenses', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(newExpense)
        }).then(() => {
            setNewExpense({ description: '', amount: '', category: 'Genel', date: new Date().toISOString().split('T')[0] });
            fetchExpenses();
        });
    };

    const handleDeleteExpense = (id) => {
        setConfirmModal({
            isOpen: true,
            title: t('confirm'),
            message: 'Gideri silmek istediğinize emin misiniz?',
            onConfirm: () => {
                fetch(`/api/expenses/${id}`, {
                    method: 'DELETE',
                    headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
                })
                    .then(() => {
                        fetchExpenses();
                        setConfirmModal(prev => ({ ...prev, isOpen: false }));
                    });
            },
            singleButton: false
        });
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <h2 style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#f2ca50' }}>{t('expenseManagement')}</h2>
            
            <div className="glass-panel" style={{ padding: '24px' }}>
                <form onSubmit={handleAddExpense} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '16px' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>{t('date')}</label>
                            <input
                                type="date" value={newExpense.date} onChange={e => setNewExpense({ ...newExpense, date: e.target.value })} required
                                className="saray-input" style={{ width: '100%' }}
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>{t('category')}</label>
                            <select
                                value={newExpense.category} onChange={e => setNewExpense({ ...newExpense, category: e.target.value })} required
                                className="saray-input" style={{ width: '100%' }}
                            >
                                <option value="Genel">Genel</option>
                                <option value="Mutfak">Mutfak/Malzeme</option>
                                <option value="Personel">Personel/Maaş</option>
                                <option value="Kira">Kira/Fatura</option>
                                <option value="Diğer">Diğer</option>
                            </select>
                        </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '2fr 1fr auto', gap: '16px', alignItems: 'end' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>{t('description')}</label>
                            <input
                                type="text" placeholder={t('expenseDescriptionPlaceholder')} value={newExpense.description} onChange={e => setNewExpense({ ...newExpense, description: e.target.value })} required
                                className="saray-input" style={{ width: '100%' }}
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>{t('amount')} (TL)</label>
                            <input
                                type="number" placeholder="0.00" value={newExpense.amount} onChange={e => setNewExpense({ ...newExpense, amount: e.target.value })} required
                                className="saray-input" style={{ width: '100%' }}
                            />
                        </div>
                        <button type="submit" className="saray-btn-primary" style={{ height: '42px', padding: '0 32px' }}>{t('add')}</button>
                    </div>
                </form>
            </div>

            <div className="glass-panel" style={{ padding: 0, overflowX: 'auto' }}>
                <table className="saray-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead style={{ background: 'rgba(255,255,255,0.05)' }}>
                        <tr style={{ borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                            <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('date')}</th>
                            <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('category')}</th>
                            <th style={{ textAlign: 'left', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('description')}</th>
                            <th style={{ textAlign: 'right', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('amount')}</th>
                            <th style={{ textAlign: 'right', padding: '16px 24px', color: 'var(--text-muted)', fontWeight: 600, fontSize: '14px' }}>{t('action')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {expenses.length > 0 ? expenses.map((exp, index) => (
                            <tr key={exp.id} style={{ borderBottom: index === expenses.length - 1 ? 'none' : '1px solid rgba(255,255,255,0.05)' }}>
                                <td style={{ padding: '16px 24px', color: 'var(--text-main)', fontSize: '14px' }}>{exp.date}</td>
                                <td style={{ padding: '16px 24px', color: 'var(--text-muted)', fontSize: '14px' }}>
                                    <span style={{ background: 'rgba(255,255,255,0.1)', padding: '4px 8px', borderRadius: '4px', fontSize: '12px' }}>{exp.category}</span>
                                </td>
                                <td style={{ padding: '16px 24px', color: 'var(--text-main)', fontSize: '15px' }}>{exp.description}</td>
                                <td style={{ padding: '16px 24px', textAlign: 'right', color: '#ff5252', fontWeight: 700, fontSize: '15px' }}>{exp.amount} TL</td>
                                <td style={{ padding: '16px 24px', textAlign: 'right' }}>
                                    <button onClick={() => handleDeleteExpense(exp.id)} style={{ background: 'rgba(255,82,82,0.15)', color: '#ff5252', border: '1px solid rgba(255,82,82,0.3)', padding: '6px 12px', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }} onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.25)'; }} onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,82,82,0.15)'; }}>{t('delete')}</button>
                                </td>
                            </tr>
                        )) : (
                            <tr>
                                <td colSpan="5" style={{ textAlign: 'center', padding: '32px', color: 'var(--text-muted)' }}>{t('noExpenseRecord')}</td>
                            </tr>
                        )}
                    </tbody>
                </table>
                {expenseTotalPages > 1 && (
                    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '16px 24px', borderTop: '1px solid rgba(77,70,53,0.3)', gap: '16px', background: 'rgba(255,255,255,0.02)' }}>
                        <button 
                            disabled={expensePage <= 1} 
                            onClick={() => fetchExpenses(expensePage - 1)}
                            className="saray-btn-secondary" style={{ opacity: expensePage <= 1 ? 0.5 : 1, cursor: expensePage <= 1 ? 'not-allowed' : 'pointer' }}>
                            {t('previous')}
                        </button>
                        <span style={{ fontWeight: 600, color: 'var(--text-muted)', fontSize: '14px' }}>{t('page')} {expensePage} / {expenseTotalPages}</span>
                        <button 
                            disabled={expensePage >= expenseTotalPages} 
                            onClick={() => fetchExpenses(expensePage + 1)}
                            className="saray-btn-secondary" style={{ opacity: expensePage >= expenseTotalPages ? 0.5 : 1, cursor: expensePage >= expenseTotalPages ? 'not-allowed' : 'pointer' }}>
                            {t('next')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

function QRMenuManagement({ isMobile }) {
    const { t } = useLanguage();
    const { shopName, shopLogo, phoneLandline: ctxLandline, phoneMobile: ctxMobile, googleMapsUrl: ctxMaps, googleMenuPairings: ctxPairings, updateBulkSettings } = useSettings();
    const [tables, setTables] = useState([]);
    const [loading, setLoading] = useState(false);
    const [selectedTable, setSelectedTable] = useState(null);
    const [qrTab, setQrTab] = useState('tables'); // 'tables' | 'googlemenu'
    const [visitStats, setVisitStats] = useState(null);
    const [visitLoading, setVisitLoading] = useState(false);
    const [visitDays, setVisitDays] = useState(7);
    const [pairingCats, setPairingCats] = useState([]);
    const [selectedPairings, setSelectedPairings] = useState([]);
    const [pairingSearch, setPairingSearch] = useState('');
    const [pairingSaving, setPairingSaving] = useState(false);

    const fetchVisitStats = async (days = visitDays) => {
        setVisitLoading(true);
        try {
            const res = await fetch(`/api/admin/menu-visits?days=${days}&source=google`, {
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });
            if (res.ok) {
                const data = await res.json();
                setVisitStats(data);
            }
        } catch (err) {
            console.error('Menu visits fetch error:', err);
        } finally {
            setVisitLoading(false);
        }
    };

    const resetVisitStats = async () => {
        if (!window.confirm('Tüm Google Menü ziyaret istatistikleri sıfırlansın mı?')) return;
        try {
            const res = await fetch('/api/admin/menu-visits', {
                method: 'DELETE',
                headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
            });
            if (res.ok) fetchVisitStats(visitDays);
        } catch (err) {
            console.error('Menu visits reset error:', err);
        }
    };

    useEffect(() => {
        if (qrTab === 'googlemenu') {
            fetchVisitStats(visitDays);
            if (pairingCats.length === 0) {
                fetch('/api/public/menu')
                    .then(r => r.json())
                    .then(data => {
                        if (Array.isArray(data)) setPairingCats(data.filter(c => c.name !== 'Sistem'));
                    })
                    .catch(() => {});
            }
        }
    }, [qrTab, visitDays]);

    useEffect(() => {
        if (!ctxPairings) {
            setSelectedPairings([]);
            return;
        }
        try {
            const parsed = JSON.parse(ctxPairings);
            if (Array.isArray(parsed)) setSelectedPairings(parsed.map(Number).filter(Boolean));
        } catch (_) {}
    }, [ctxPairings]);

    const togglePairing = (prodId) => {
        setSelectedPairings(prev => (
            prev.includes(prodId) ? prev.filter(id => id !== prodId) : [...prev, prodId]
        ));
    };

    const savePairings = async (idsToSave = selectedPairings) => {
        setPairingSaving(true);
        try {
            const result = await updateBulkSettings({ googleMenuPairings: JSON.stringify(idsToSave) });
            if (result?.success) {
                setSelectedPairings(idsToSave);
                alert(idsToSave.length > 0 ? 'Yanında İyi Gider ürünleri kaydedildi!' : 'Öneriler otomatik moda döndürüldü!');
            } else {
                alert(result?.error || 'Kaydedilirken bir hata oluştu.');
            }
        } catch (err) {
            console.error(err);
            alert('Kaydedilirken bir hata oluştu.');
        } finally {
            setPairingSaving(false);
        }
    };

    // Get host IP dynamically or from local storage
    const protocol = window.location.protocol;
    const host = window.location.hostname;
    const port = window.location.port;
    const defaultBaseUrl = `${protocol}//${host}${port ? ':' + port : ''}`;
    
    const [customBaseUrl, setCustomBaseUrl] = useState(() => localStorage.getItem('qrCustomBaseUrl') || '');
    const baseUrl = customBaseUrl.trim() !== '' ? customBaseUrl : defaultBaseUrl;

    const [googleMapsUrl, setGoogleMapsUrl] = useState(ctxMaps || localStorage.getItem('googleMapsUrl') || '');
    const [phoneLandline, setPhoneLandline] = useState(ctxLandline || '');
    const [phoneMobile, setPhoneMobile] = useState(ctxMobile || '');

    useEffect(() => {
        if (ctxMaps) setGoogleMapsUrl(ctxMaps);
        if (ctxLandline) setPhoneLandline(ctxLandline);
        if (ctxMobile) setPhoneMobile(ctxMobile);
    }, [ctxMaps, ctxLandline, ctxMobile]);

    const handleCustomUrlChange = (e) => {
        setCustomBaseUrl(e.target.value);
        localStorage.setItem('qrCustomBaseUrl', e.target.value);
    };

    const handleMapsUrlChange = (e) => {
        setGoogleMapsUrl(e.target.value);
        localStorage.setItem('googleMapsUrl', e.target.value);
    };

    const saveContactSettings = async () => {
        try {
            const result = await updateBulkSettings({ googleMapsUrl, phoneLandline, phoneMobile });
            if (result?.success) {
                localStorage.setItem('googleMapsUrl', googleMapsUrl);
                alert('İletişim bilgileri başarıyla kaydedildi!');
            } else {
                alert(result?.error || 'Kaydedilirken bir hata oluştu.');
            }
        } catch (err) {
            console.error(err);
            alert('Kaydedilirken bir hata oluştu.');
        }
    };

    const googleMenuUrl = `${baseUrl}/menu`;
    const tableMenuBase = `${baseUrl}/menu/qr`;

    useEffect(() => {
        setLoading(true);
        fetch('/api/tables', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(res => res.json())
            .then(data => {
                const normalTables = Array.isArray(data)
                    ? data.filter(t => !t.name.toLowerCase().startsWith('paket') && !t.name.toLowerCase().startsWith('gel-al') && !t.name.toLowerCase().startsWith('gel al'))
                    : [];
                setTables(normalTables);
                setLoading(false);
            })
            .catch(() => setLoading(false));
    }, []);

    const handlePrintQR = () => {
        const printWindow = window.open('', '_blank', 'width=900,height=700');
        if (!printWindow) { alert('Popup engellendi! Lütfen tarayıcınızın popup engelleyicisini devre dışı bırakın.'); return; }

        // Her masa için QR canvas'ını data URL'e çevir
        const qrCanvases = document.querySelectorAll('.qr-grid .qr-card');
        
        let cardsHtml = '';
        qrCanvases.forEach((card) => {
            const canvas = card.querySelector('canvas');
            const shopNameEl = card.querySelector('.qr-card-shop-name');
            const menuLabelEl = card.querySelector('.qr-card-menu-label');
            const tableNameEl = card.querySelector('.qr-card-table-name');
            const imgEl = card.querySelector('img');

            const qrDataUrl = canvas ? canvas.toDataURL('image/png') : '';
            const shopNameText = escapeHtml(shopNameEl ? shopNameEl.textContent : '');
            const menuLabelText = escapeHtml(menuLabelEl ? menuLabelEl.textContent : '');
            const tableNameText = escapeHtml(tableNameEl ? tableNameEl.textContent : '');
            const logoSrc = imgEl ? imgEl.src : '';

            cardsHtml += `
                <div class="qr-card">
                    <div class="qr-card-shop-name">${shopNameText}</div>
                    ${qrDataUrl ? `<div class="qr-wrapper"><img src="${qrDataUrl}" class="qr-img" alt="QR" /></div>` : ''}
                    <div class="qr-card-menu-label">${menuLabelText}</div>
                    <div class="qr-card-table-name">${tableNameText}</div>
                </div>`;
        });

        printWindow.document.write(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>QR Kodlar</title>
<style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4 portrait; margin: 8mm; }
    body { background: white; font-family: sans-serif; }
    .qr-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 5mm;
        width: 100%;
    }
    .qr-card {
        height: 92mm;
        border: 1.5px solid #555;
        border-radius: 5mm;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 2mm;
        padding: 3mm 2mm;
        background: white;
        page-break-inside: avoid;
        break-inside: avoid;
        overflow: hidden;
    }
    .qr-card-shop-name { font-size: 13pt; font-weight: 800; color: #111; text-align: center; }
    .qr-wrapper {
        border: 2px solid #111;
        border-radius: 4px;
        padding: 4px;
        background: white;
        display: flex;
        align-items: center;
        justify-content: center;
    }
    .qr-img { width: 58mm; height: 58mm; display: block; }
    .qr-card-menu-label { font-size: 5.5pt; color: #555; letter-spacing: 0.2em; text-transform: uppercase; text-align: center; }
    .qr-card-table-name { font-size: 13pt; font-weight: 900; color: #000; line-height: 1; text-align: center; }
</style></head>
<body><div class="qr-grid">${cardsHtml}</div>
<script>window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; };<\/script>
</body></html>`);
        printWindow.document.close();
    };

    const handlePrintSingle = (tableId) => {
        const card = document.querySelector(`.qr-grid .qr-card[data-tableid="${tableId}"]`);
        if (!card) { window.print(); return; }

        const printWindow = window.open('', '_blank', 'width=600,height=500');
        if (!printWindow) return;

        const canvas = card.querySelector('canvas');
        const shopNameEl = card.querySelector('.qr-card-shop-name');
        const menuLabelEl = card.querySelector('.qr-card-menu-label');
        const tableNameEl = card.querySelector('.qr-card-table-name');
        const imgEl = card.querySelector('img');

        const qrDataUrl = canvas ? canvas.toDataURL('image/png') : '';
        const shopNameText = escapeHtml(shopNameEl ? shopNameEl.textContent : '');
        const menuLabelText = escapeHtml(menuLabelEl ? menuLabelEl.textContent : '');
        const tableNameText = escapeHtml(tableNameEl ? tableNameEl.textContent : '');
        const logoSrc = imgEl ? imgEl.src : '';

        printWindow.document.write(`<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>${tableNameText}</title>
<style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: A4 portrait; margin: 10mm; }
    body { background: white; font-family: sans-serif; display: flex; justify-content: center; padding-top: 20mm; }
    .qr-card {
        width: 80mm; border: 1px solid #888; border-radius: 5mm;
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 3mm; padding: 6mm 4mm; background: white;
    }
    .qr-card-shop-name { font-size: 16pt; font-weight: 800; color: #111; text-align: center; }
    .qr-wrapper { border: 2px solid #222; border-radius: 5px; padding: 4px; background: white; }
    .qr-img { width: 60mm; height: 60mm; display: block; }
    .qr-card-menu-label { font-size: 7pt; color: #555; letter-spacing: 0.2em; text-transform: uppercase; text-align: center; }
    .qr-card-table-name { font-size: 18pt; font-weight: 900; color: #000; text-align: center; }
</style></head>
<body><div class="qr-card">
    <div class="qr-card-shop-name">${shopNameText}</div>
    ${qrDataUrl ? `<div class="qr-wrapper"><img src="${qrDataUrl}" class="qr-img" alt="QR" /></div>` : ''}
    <div class="qr-card-menu-label">${menuLabelText}</div>
    <div class="qr-card-table-name">${tableNameText}</div>
</div>
<script>window.onload = function() { window.print(); window.onafterprint = function() { window.close(); }; };<\/script>
</body></html>`);
        printWindow.document.close();

    };

    const QRCodeCanvas = React.lazy(() => import('qrcode.react').then(module => ({ default: module.QRCodeCanvas })));


    if (loading) {
        return <div style={{ textAlign: 'center', padding: '3rem' }}>⏳ Yükleniyor...</div>;
    }

    return (
        <div className="report-print-container">
            {/* Print Styles */}
            <style>{`
                @media print {
                    @page {
                        margin: 8mm;
                        size: A4 portrait;
                    }
                    html, body {
                        margin: 0 !important;
                        padding: 0 !important;
                        background: white !important;
                        width: 210mm !important;
                    }
                    /* Tüm elementleri gizle */
                    body * {
                        visibility: hidden !important;
                    }
                    /* Sadece QR container ve içini göster */
                    .report-print-container,
                    .report-print-container * {
                        visibility: visible !important;
                    }
                    /* CRITICAL: position:static → çok sayfalı baskı çalışır */
                    .report-print-container {
                        position: static !important;
                        width: 100% !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        background: white !important;
                        display: block !important;
                    }
                    /* no-print gizle */
                    .no-print,
                    .no-print * {
                        display: none !important;
                        visibility: hidden !important;
                    }
                    /* 3 sütunlu grid */
                    .qr-grid {
                        display: grid !important;
                        grid-template-columns: repeat(3, 1fr) !important;
                        gap: 5mm !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        width: 100% !important;
                        box-sizing: border-box !important;
                    }
                    /* Kart */
                    .qr-card {
                        height: 87mm !important;
                        max-height: 87mm !important;
                        border: 1px solid #888 !important;
                        border-radius: 5mm !important;
                        break-inside: avoid !important;
                        page-break-inside: avoid !important;
                        display: flex !important;
                        flex-direction: column !important;
                        align-items: center !important;
                        justify-content: center !important;
                        gap: 2mm !important;
                        padding: 3mm 2mm !important;
                        background: white !important;
                        color: black !important;
                        box-sizing: border-box !important;
                        overflow: hidden !important;
                    }
                    /* Logo */
                    .qr-card img {
                        height: 18px !important;
                        width: auto !important;
                        max-width: 50px !important;
                        object-fit: contain !important;
                    }
                    /* Dükkan adı */
                    .qr-card-shop-name {
                        font-size: 7.5pt !important;
                        color: #111 !important;
                        font-weight: 700 !important;
                        margin: 0 !important;
                        text-align: center !important;
                        line-height: 1.1 !important;
                    }
                    /* QR wrapper */
                    .qr-card-qr-wrapper {
                        padding: 3px !important;
                        border: 1.5px solid #222 !important;
                        border-radius: 4px !important;
                        background: white !important;
                        display: flex !important;
                        align-items: center !important;
                        justify-content: center !important;
                        flex-shrink: 0 !important;
                        overflow: hidden !important;
                    }
                    /* QR canvas boyutu: 194mm / 3 ≈ 64mm per col, 46mm QR sığar */
                    .qr-card-qr-wrapper canvas {
                        width: 46mm !important;
                        height: 46mm !important;
                        display: block !important;
                    }
                    /* MENÜ etiketi */
                    .qr-card-menu-label {
                        font-size: 6pt !important;
                        color: #555 !important;
                        letter-spacing: 0.2em !important;
                        text-transform: uppercase !important;
                        margin: 0 !important;
                        text-align: center !important;
                    }
                    /* Masa adı */
                    .qr-card-table-name {
                        font-size: 14pt !important;
                        font-weight: 900 !important;
                        color: #000 !important;
                        line-height: 1 !important;
                        margin: 0 !important;
                        text-align: center !important;
                    }
                    .qr-card-divider { display: none !important; visibility: hidden !important; }
                    .qr-card-single-print { display: none !important; visibility: hidden !important; }
                    button.no-print { display: none !important; visibility: hidden !important; }
                }
                @media screen {
                    .qr-card-single-print { display: none; }
                }
            `}</style>


            <h2 className="mb-md no-print">{t('qrMenuManagement')}</h2>

            {/* === 2 SEKME BUTON === */}
            <div className="no-print" style={{ display: 'flex', gap: '16px', marginBottom: '24px' }}>
                <button
                    onClick={() => setQrTab('tables')}
                    style={{
                        flex: 1,
                        padding: '16px 24px',
                        borderRadius: '12px',
                        border: `2px solid ${qrTab === 'tables' ? '#f2ca50' : 'rgba(77,70,53,0.3)'}`,
                        background: qrTab === 'tables' ? 'rgba(242,202,80,0.1)' : 'rgba(255,255,255,0.02)',
                        color: qrTab === 'tables' ? '#f2ca50' : 'var(--text-muted)',
                        fontWeight: 600,
                        fontSize: '15px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        transition: 'all .2s'
                    }}
                >
                    🪑 Masalar &amp; QR Kodlar
                </button>
                <button
                    onClick={() => setQrTab('googlemenu')}
                    style={{
                        flex: 1,
                        padding: '16px 24px',
                        borderRadius: '12px',
                        border: `2px solid ${qrTab === 'googlemenu' ? '#4285f4' : 'rgba(77,70,53,0.3)'}`,
                        background: qrTab === 'googlemenu' ? 'rgba(66,133,244,0.1)' : 'rgba(255,255,255,0.02)',
                        color: qrTab === 'googlemenu' ? '#4285f4' : 'var(--text-muted)',
                        fontWeight: 600,
                        fontSize: '15px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                        transition: 'all .2s'
                    }}
                >
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <svg width="18" height="18" viewBox="0 0 48 48" style={{flexShrink:0}}>
                            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.18 1.48-4.97 2.31-8.16 2.31-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                        </svg>
                        Google Menüsü
                    </span>
                </button>
            </div>
            {/* === MASALAR SEKMESİ === */}
            {qrTab === 'tables' && (<>
            <div className="glass-panel no-print" style={{ padding: '24px', marginBottom: '32px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div>
                        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: '14px' }}>Her masa için benzersiz QR kodu. Müşteriler okutarak sipariş verebilir.</p>
                        <p style={{ margin: '8px 0 0', fontSize: '13px', color: 'var(--text-main)' }}>Toplam: <strong style={{ color: '#f2ca50' }}>{tables.length}</strong> masa</p>
                    </div>
                    <button onClick={handlePrintQR} className="saray-btn-primary">
                        🖨️ {t('print')} (Tümü)
                    </button>
                </div>

                <div style={{ background: 'rgba(255,255,255,0.03)', padding: '16px', borderRadius: '12px', border: '1px solid rgba(77,70,53,0.3)' }}>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: 600, marginBottom: '8px', color: '#f2ca50' }}>
                        🔗 Sabit QR Linki (Opsiyonel)
                    </label>
                    <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px', lineHeight: 1.5 }}>
                        Eğer bilgisayarınızın IP adresi her yeniden başlatmada değişiyorsa, barkodların linkleri bozulur.
                        Cihazınızın statik IP'sini (ör: http://192.168.1.50:5623) veya tünel adresinizi (ngrok) buraya yazarak karekodları sabitleyebilirsiniz.
                    </p>
                    <input 
                        type="text" 
                        className="saray-input" 
                        placeholder={defaultBaseUrl}
                        value={customBaseUrl}
                        onChange={handleCustomUrlChange}
                        style={{ maxWidth: '400px', width: '100%' }}
                    />
                </div>
            </div>

            <div className="qr-grid" style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(auto-fill, minmax(220px, 1fr))', gap: '24px' }}>
                {tables.map(table => {
                const slug = table.name.replace(/\s+/g, '').toLowerCase();
                const tableUrl = `${tableMenuBase}?table=${slug}&name=${encodeURIComponent(table.name)}&token=${encodeURIComponent(table.qrToken || '')}`;
                    return (
                        <div key={table.id} className="qr-card saray-menu-card" data-tableid={table.id} style={{
                            padding: '24px',
                            textAlign: 'center',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: '12px'
                        }}>
                            {/* Üst: Dükkan adı + logo */}
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                                <div className="qr-card-shop-name" style={{ fontSize: '14px', fontWeight: 700, color: '#f2ca50', letterSpacing: '0.02em' }}>
                                    {shopName}
                                </div>
                                <div className="qr-card-divider" style={{ width: '48px', height: '2px', background: 'rgba(242,202,80,0.3)', borderRadius: '2px' }}></div>
                            </div>

                            {/* Orta: QR Kodu */}
                            <div className="qr-card-qr-wrapper" style={{
                                background: 'white',
                                padding: '12px',
                                borderRadius: '12px',
                                border: '4px solid #f2ca50',
                                display: 'inline-block'
                            }}>
                                <React.Suspense fallback={<div style={{ width: 150, height: 150, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>⏳</div>}>
                                    <QRCodeCanvas 
                                        value={tableUrl} 
                                        size={150} 
                                        level="H" 
                                        imageSettings={shopLogo ? {
                                            src: shopLogo,
                                            height: 38,
                                            width: 38,
                                            excavate: true
                                        } : undefined}
                                    />
                                </React.Suspense>
                            </div>

                            {/* Alt: masa adı */}
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                                <div className="qr-card-menu-label" style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.12em', fontWeight: 600 }}>
                                    Menü
                                </div>
                                <div className="qr-card-table-name" style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-main)', lineHeight: 1.1 }}>
                                    {table.name}
                                </div>
                            </div>

                            {/* Yazdır butonu (ekranda görünür, baskıda gizli) */}
                            <button
                                onClick={() => handlePrintSingle(table.id)}
                                className="no-print saray-btn-secondary"
                                style={{
                                    marginTop: '8px',
                                    padding: '8px 24px',
                                    fontSize: '13px',
                                    width: '100%'
                                }}
                            >
                                🖨️ Yazdır
                            </button>
                        </div>
                    );
                })}
            </div>
            </>)}

            {/* === GOOGLE MENÜ SEKMESİ === */}
            {qrTab === 'googlemenu' && (
            <div>
                {/* Google Menü Ziyaret İstatistikleri */}
                <div className="glass-panel no-print" style={{ padding: '24px', marginBottom: '24px', borderTop: '2px solid #34a853' }}>
                    <style>{`
                        .menu-visits-table-wrap {
                            overflow: auto;
                            max-inline-size: 100%;
                            max-block-size: min(420px, 65vh);
                            container-type: inline-size;
                            border-radius: 10px;
                            border: 1px solid rgba(255,255,255,0.08);
                        }
                        .menu-visits-table {
                            width: 100%;
                            border-collapse: separate;
                            border-spacing: 0;
                            font-size: 13px;
                            text-align: left;
                            --label-1: "Tarih / Saat";
                            --label-2: "Cihaz";
                            --label-3: "Sistem / Tarayıcı";
                            --label-4: "Konum";
                            --label-5: "Kaynak";
                        }
                        .menu-visits-table caption {
                            text-align: left;
                            padding: 10px 12px;
                            font-size: 12px;
                            font-weight: 600;
                            color: var(--text-muted);
                        }
                        .menu-visits-table thead {
                            position: sticky;
                            inset-block-start: 0;
                            z-index: 1;
                            background: var(--bg-card, #181a20);
                        }
                        .menu-visits-table th,
                        .menu-visits-table td {
                            padding: 10px 12px;
                            border-bottom: 1px solid rgba(255,255,255,0.06);
                            white-space: nowrap;
                        }
                        .menu-visits-table tbody th {
                            position: sticky;
                            inset-inline-start: 0;
                            background: var(--bg-card, #181a20);
                            font-weight: 600;
                            color: var(--text-main);
                        }
                        @container (width < 600px) {
                            .menu-visits-table,
                            .menu-visits-table thead,
                            .menu-visits-table tbody,
                            .menu-visits-table tr,
                            .menu-visits-table th,
                            .menu-visits-table td {
                                display: block;
                            }
                            .menu-visits-table thead {
                                display: none;
                            }
                            .menu-visits-table tr {
                                margin-block-end: 12px;
                                border: 1px solid rgba(255,255,255,0.1);
                                border-radius: 10px;
                                overflow: hidden;
                            }
                            .menu-visits-table tbody th {
                                position: sticky;
                                inset-block-start: 0;
                                z-index: 2;
                                background: rgba(242,202,80,0.08);
                            }
                            .menu-visits-table td {
                                white-space: normal;
                            }
                            .menu-visits-table td:nth-child(2)::before { content: var(--label-2) ": "; font-weight: 600; color: var(--text-muted); }
                            .menu-visits-table td:nth-child(3)::before { content: var(--label-3) ": "; font-weight: 600; color: var(--text-muted); }
                            .menu-visits-table td:nth-child(4)::before { content: var(--label-4) ": "; font-weight: 600; color: var(--text-muted); }
                            .menu-visits-table td:nth-child(5)::before { content: var(--label-5) ": "; font-weight: 600; color: var(--text-muted); }
                        }
                    `}</style>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '20px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <span style={{ fontSize: '28px' }}>📊</span>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Google Menü Ziyaret İstatistikleri (/menu)</h3>
                                <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '13px' }}>Günlük tekil kişi, cihaz ve şehir/ülke konum dağılımı</p>
                            </div>
                        </div>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {[
                                { label: 'Bugün', val: 1 },
                                { label: 'Son 7 Gün', val: 7 },
                                { label: 'Son 30 Gün', val: 30 }
                            ].map(opt => (
                                <button
                                    key={opt.val}
                                    onClick={() => setVisitDays(opt.val)}
                                    className={visitDays === opt.val ? 'saray-btn-primary' : 'saray-btn-secondary'}
                                    style={{ padding: '6px 14px', fontSize: '13px' }}
                                >
                                    {opt.label}
                                </button>
                            ))}
                            <button
                                onClick={() => fetchVisitStats(visitDays)}
                                disabled={visitLoading}
                                className="saray-btn-secondary"
                                style={{ padding: '6px 12px', fontSize: '13px' }}
                            >
                                {visitLoading ? '⏳' : '🔄 Yenile'}
                            </button>
                            <button
                                onClick={resetVisitStats}
                                disabled={visitLoading}
                                className="saray-btn-secondary"
                                style={{ padding: '6px 12px', fontSize: '13px', color: '#ef4444', borderColor: 'rgba(239,68,68,0.35)' }}
                            >
                                🗑️ Sıfırla
                            </button>
                        </div>
                    </div>

                    {visitStats ? (
                        <>
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                                <div style={{ background: 'rgba(52,168,83,0.08)', border: '1px solid rgba(52,168,83,0.25)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Bugün Tekil Kişi</div>
                                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#34a853', marginTop: '4px' }}>{visitStats.today?.unique ?? 0}</div>
                                </div>
                                <div style={{ background: 'rgba(66,133,244,0.08)', border: '1px solid rgba(66,133,244,0.25)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Bugün Açılma</div>
                                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#4285f4', marginTop: '4px' }}>{visitStats.today?.total ?? 0}</div>
                                </div>
                                <div style={{ background: 'rgba(242,202,80,0.08)', border: '1px solid rgba(242,202,80,0.25)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Son {visitStats.range?.days} Gün Tekil</div>
                                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#f2ca50', marginTop: '4px' }}>{visitStats.range?.unique ?? 0}</div>
                                </div>
                                <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Son {visitStats.range?.days} Gün Toplam</div>
                                    <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-main)', marginTop: '4px' }}>{visitStats.range?.total ?? 0}</div>
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '20px' }}>
                                {/* Günlük Dağılım */}
                                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#f2ca50', marginBottom: '10px' }}>📅 Günlük Tıklama</div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                                        {(visitStats.daily || []).slice().reverse().map(d => (
                                            <div key={d.date} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                                                <span style={{ color: 'var(--text-muted)' }}>{d.date}</span>
                                                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{d.unique} kişi <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({d.total})</span></span>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                {/* Cihaz & Sistem */}
                                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#4285f4', marginBottom: '10px' }}>📱 Cihaz & Sistem</div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                                        {(visitStats.devices?.byType || []).map(x => (
                                            <span key={x.name} style={{ fontSize: '12px', padding: '4px 8px', borderRadius: '8px', background: 'rgba(66,133,244,0.12)', color: '#8ab4f8' }}>
                                                {x.name}: <strong>{x.count}</strong>
                                            </span>
                                        ))}
                                    </div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                                        {(visitStats.devices?.byOs || []).map(x => (
                                            <div key={x.name} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px' }}>
                                                <span style={{ color: 'var(--text-muted)' }}>{x.name}</span>
                                                <span style={{ fontWeight: 600, color: 'var(--text-main)' }}>{x.count}</span>
                                            </div>
                                        ))}
                                        {(!visitStats.devices?.byOs?.length) && <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Henüz veri yok</span>}
                                    </div>
                                </div>

                                {/* Konumlar */}
                                <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', padding: '14px' }}>
                                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#ea4335', marginBottom: '10px' }}>📍 Konumlar</div>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '180px', overflowY: 'auto' }}>
                                        {(visitStats.locations || []).map(loc => (
                                            <div key={loc.location} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                                                <span style={{ color: 'var(--text-main)' }}>{loc.location}</span>
                                                <span style={{ fontWeight: 600, color: '#f2ca50' }}>{loc.unique} kişi <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({loc.count})</span></span>
                                            </div>
                                        ))}
                                        {(!visitStats.locations?.length) && <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Henüz veri yok</span>}
                                    </div>
                                </div>
                            </div>

                            {/* Son Ziyaretler Tablosu */}
                            {visitStats.recent?.length > 0 && (
                                <div tabIndex={0} role="region" aria-labelledby="menu-visits-table-caption" className="table-wrapper menu-visits-table-wrap">
                                    <table className="menu-visits-table">
                                        <caption id="menu-visits-table-caption">Son {visitStats.recent.length} Google Menü Ziyareti</caption>
                                        <thead>
                                            <tr>
                                                <th>Tarih / Saat</th>
                                                <th>Cihaz</th>
                                                <th>Sistem / Tarayıcı</th>
                                                <th>Konum</th>
                                                <th>Kaynak</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {visitStats.recent.map(v => (
                                                <tr key={v.id}>
                                                    <th>{new Date(v.createdAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</th>
                                                    <td>{v.deviceType}</td>
                                                    <td>{v.os} / {v.browser}</td>
                                                    <td>{[v.city, v.country].filter(Boolean).join(', ') || 'Bilinmiyor'}</td>
                                                    <td>{v.referrer || 'Doğrudan'}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </>
                    ) : (
                        <div style={{ color: 'var(--text-muted)', fontSize: '13px' }}>{visitLoading ? 'İstatistikler yükleniyor...' : 'Veri yüklenemedi.'}</div>
                    )}
                </div>

                <div className="glass-panel no-print" style={{ padding: '24px', marginBottom: '24px', borderTop: '2px solid #4285f4' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
                        <span style={{ fontSize: '32px' }}>🌐</span>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Google Business Menü Linki</h3>
                            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '14px' }}>Bu link Google Business profilinize eklenebilir. Menü her zaman sisteminizle senkronize çalışır.</p>
                        </div>
                    </div>
                    <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
                        <code style={{ background: 'rgba(255,255,255,0.05)', padding: '12px 16px', borderRadius: '8px', fontSize: '14px', border: '1px solid rgba(255,255,255,0.1)', flex: 1, wordBreak: 'break-all', color: '#f2ca50' }}>
                            {googleMenuUrl}
                        </code>
                        <button onClick={() => window.open(googleMenuUrl, '_blank')} className="saray-btn-primary" style={{ whiteSpace: 'nowrap', background: '#4285f4', color: 'white', borderColor: '#4285f4' }}>
                            🔗 Menüyü Aç
                        </button>
                        <button onClick={() => navigator.clipboard.writeText(googleMenuUrl)} className="saray-btn-secondary" style={{ whiteSpace: 'nowrap' }}>
                            📋 Kopyala
                        </button>
                    </div>
                </div>

                <div className="glass-panel no-print" style={{ padding: '24px', marginBottom: '24px' }}>
                    <label style={{ display: 'block', fontSize: '14px', fontWeight: 600, marginBottom: '8px', color: '#f2ca50' }}>🔗 Sabit Menü Linki (Opsiyonel)</label>
                    <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px', lineHeight: 1.5 }}>
                        Cihazınızın statik IP'sini (ör: http://192.168.1.50:5623) veya ngrok adresinizi buraya yazın.
                    </p>
                    <input type="text" className="saray-input" placeholder={defaultBaseUrl} value={customBaseUrl} onChange={handleCustomUrlChange} style={{ maxWidth: '420px', width: '100%' }} />
                </div>

                {/* Contact and Maps URL */}
                <div className="glass-panel no-print" style={{ padding: '24px', marginBottom: '24px', borderTop: '2px solid #ea4335' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '16px' }}>
                        <span style={{ fontSize: '32px' }}>📍</span>
                        <div>
                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>İletişim & Konum (Google Menü)</h3>
                            <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '14px' }}>Menü sayfasında müşterilere numaranızı ve konumunuzu gösteren butonlar ekler.</p>
                        </div>
                    </div>
                    
                    <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginBottom: '16px' }}>
                        <div style={{ flex: 1, minWidth: '200px' }}>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>Sabit Telefon</label>
                            <input type="text" className="saray-input" placeholder="0xxx xxx xx xx" value={phoneLandline} onChange={e => setPhoneLandline(e.target.value)} style={{ width: '100%' }} />
                        </div>
                        <div style={{ flex: 1, minWidth: '200px' }}>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>GSM (Cep)</label>
                            <input type="text" className="saray-input" placeholder="05xx xxx xx xx" value={phoneMobile} onChange={e => setPhoneMobile(e.target.value)} style={{ width: '100%' }} />
                        </div>
                    </div>

                    <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'end', marginBottom: '24px' }}>
                        <div style={{ flex: 1, minWidth: '260px' }}>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>Google Maps Linki</label>
                            <input
                                type="text"
                                className="saray-input"
                                placeholder="https://www.google.com/maps/place/..."
                                value={googleMapsUrl}
                                onChange={handleMapsUrlChange}
                                style={{ width: '100%' }}
                            />
                        </div>
                        {googleMapsUrl && (
                            <button onClick={() => window.open(googleMapsUrl, '_blank')} className="saray-btn-secondary" style={{ whiteSpace: 'nowrap', height: '42px' }}>
                                📍 Haritayı Aç
                            </button>
                        )}
                    </div>
                    
                    <button onClick={saveContactSettings} className="saray-btn-primary" style={{ width: '100%', background: '#ea4335', color: 'white', borderColor: '#ea4335' }}>
                        💾 İletişim ve Konum Bilgilerini Kaydet
                    </button>
                    
                </div>

                {/* Yanında İyi Gider Önerileri */}
                <div className="glass-panel no-print" style={{ padding: '24px', marginBottom: '24px', borderTop: '2px solid #f2ca50' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '14px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                            <span style={{ fontSize: '28px' }}>✨</span>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Yanında İyi Gider Ürünleri (Google Menü)</h3>
                                <p style={{ margin: '4px 0 0', color: 'var(--text-muted)', fontSize: '13px' }}>
                                    Ürün detayında önerilecek ürünleri seçin. Hiçbiri seçili değilse İçecek/Tatlı/Salata/Meze kategorilerinden otomatik seçilir.
                                </p>
                            </div>
                        </div>
                        <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 10px', borderRadius: '999px', background: 'rgba(242,202,80,0.14)', color: '#f2ca50' }}>
                            {selectedPairings.length > 0 ? `${selectedPairings.length} ürün seçili` : 'Otomatik Mod'}
                        </span>
                    </div>

                    <input
                        type="text"
                        className="saray-input"
                        placeholder="Ürün ara..."
                        value={pairingSearch}
                        onChange={e => setPairingSearch(e.target.value)}
                        style={{ width: '100%', maxWidth: '340px', marginBottom: '14px' }}
                    />

                    <div style={{ maxHeight: '260px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '12px', paddingRight: '4px', marginBottom: '16px' }}>
                        {pairingCats.map(cat => {
                            const prods = (cat.Products || []).filter(p =>
                                !pairingSearch.trim() || p.name.toLowerCase().includes(pairingSearch.toLowerCase())
                            );
                            if (prods.length === 0) return null;
                            return (
                                <div key={`pair-cat-${cat.id}`}>
                                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#f2ca50', marginBottom: '6px' }}>{cat.name}</div>
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                                        {prods.map(p => {
                                            const active = selectedPairings.includes(p.id);
                                            return (
                                                <button
                                                    key={`pair-prod-${p.id}`}
                                                    type="button"
                                                    onClick={() => togglePairing(p.id)}
                                                    style={{
                                                        padding: '6px 12px',
                                                        borderRadius: '999px',
                                                        fontSize: '13px',
                                                        fontWeight: 600,
                                                        cursor: 'pointer',
                                                        border: `1px solid ${active ? '#f2ca50' : 'rgba(255,255,255,0.12)'}`,
                                                        background: active ? 'rgba(242,202,80,0.18)' : 'rgba(255,255,255,0.03)',
                                                        color: active ? '#f2ca50' : 'var(--text-main)'
                                                    }}
                                                >
                                                    {active ? '✓ ' : ''}{p.name} ({p.price}₺)
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            );
                        })}
                    </div>

                    <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                        <button
                            type="button"
                            onClick={() => savePairings(selectedPairings)}
                            disabled={pairingSaving}
                            className="saray-btn-primary"
                            style={{ flex: 1, minWidth: '180px' }}
                        >
                            {pairingSaving ? '⏳ Kaydediliyor...' : '💾 Önerileri Kaydet'}
                        </button>
                        {selectedPairings.length > 0 && (
                            <button
                                type="button"
                                onClick={() => savePairings([])}
                                disabled={pairingSaving}
                                className="saray-btn-secondary"
                            >
                                🔄 Otomatik Moda Döndür
                            </button>
                        )}
                    </div>
                </div>

                <div className="glass-panel no-print" style={{ padding: '24px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                        <h3 style={{ margin: 0, color: '#f2ca50', fontSize: '18px' }}>📱 Canlı Önizleme</h3>
                        <button onClick={() => window.open(googleMenuUrl, '_blank')} className="saray-btn-secondary" style={{ fontSize: '13px' }}>Tam Ekran Aç</button>
                    </div>
                    <div style={{ borderRadius: '16px', overflow: 'hidden', border: '2px solid rgba(77,70,53,0.3)', height: '600px', background: 'white' }}>
                        <iframe src={googleMenuUrl} style={{ width: '100%', height: '100%', border: 'none' }} title="Google Menü Önizleme" />
                    </div>
                    <p style={{ marginTop: '16px', fontSize: '13px', color: 'var(--text-muted)' }}>
                        ✅ Menü otomatik olarak sisteminizle senkronize çalışır. Ürün ekleyip sildikçe bu sayfa güncellenir.
                    </p>
                </div>
            </div>
            )}

        </div>
    );
}

function GeneralSettings({ isMobile, isCompact, setConfirmModal, confirmModal, isDarkMode }) {
    const { t } = useLanguage();
    const {
        shopName, shopLogo, allowTakeaway, allowGelAl, receiptFooter,
        shopType, tableHourlyRate, enableTableFee,
        enableExperimental, allowRevenueReset, roundingRule,
        enableStockTracking, receiptPosition, mergePaymentButtons, splitButtonLabel, showSaveButton, showLoginQR, enableCashierKitchenPanel, showStatusButtons,
        allowQrOrdering, kitchenSoundEnabled, kitchenUrgentMinutes, allowExtraItem, autoGreenPackageOnServed,
        syncRole, syncServerUrl, syncBranchId, syncSecret, syncAutoEnabled,
        updateBulkSettings, uploadLogo, refreshSettings
    } = useSettings();

    // Form data state (Local buffer)
    const [formData, setFormData] = useState({
        shopName: '',
        shopType: '',
        allowTakeaway: true,
        allowGelAl: true,
        receiptFooter: '',
        enableTableFee: false,
        tableHourlyRate: '',
        roundingRule: '5.00',
        enableExperimental: false,
        allowRevenueReset: false,
        syncRole: 'branch',
        syncServerUrl: '',
        syncBranchId: '',
        syncSecret: '',
        syncAutoEnabled: false,
        enableStockTracking: true,
        receiptPosition: 'left',
        mergePaymentButtons: false,
        splitButtonLabel: 'parcali',
        showSaveButton: false,
        showLoginQR: true,
        enableCashierKitchenPanel: false,
        showStatusButtons: true,
        allowQrOrdering: true,
        kitchenSoundEnabled: true,
        kitchenUrgentMinutes: 15,
        allowExtraItem: true,
        autoGreenPackageOnServed: true
    });

    // Logo state
    const [logoFile, setLogoFile] = useState(null);
    const [logoPreview, setLogoPreview] = useState(null);
    const [isUploading, setIsUploading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });

    // Sync loadings
    const [syncActionLoading, setSyncActionLoading] = useState('');

    // Lisans state
    const [mevcutKey, setMevcutKey] = useState(() => localStorage.getItem('lisansKey') || '');
    const [cihazID, setCihazID] = useState('');
    const [lisansDurum, setLisansDurum] = useState('');
    const [lisansBitis, setLisansBitis] = useState('');
    const [yeniKey, setYeniKey] = useState('');
    const [lisansYukleniyor, setLisansYukleniyor] = useState(false);
    const [lisansKontrolEdiliyor, setLisansKontrolEdiliyor] = useState(false);
    const [kopyalandiTip, setKopyalandiTip] = useState('');
    const [lisansMesaj, setLisansMesaj] = useState({ type: '', text: '' });

    const handleKopyala = (metin, tip) => {
        if (!metin) return;
        navigator.clipboard?.writeText(metin);
        setKopyalandiTip(tip);
        setTimeout(() => setKopyalandiTip(''), 1800);
    };

    const handleLisansCanliKontrol = async () => {
        setLisansKontrolEdiliyor(true);
        try {
            const r = await fetch('/api/license/status');
            const d = await r.json();
            await new Promise(res => setTimeout(res, 450));
            if (d) {
                if (d.licenseKey) {
                    setMevcutKey(d.licenseKey);
                    localStorage.setItem('lisansKey', d.licenseKey);
                }
                if (d.cihazID) setCihazID(d.cihazID);
                if (d.status) setLisansDurum(d.status);
                if (d.licenseExpiry) setLisansBitis(d.licenseExpiry);
                setLisansMesaj({
                    type: d.status === 'GECERLI' ? 'success' : 'error',
                    text: d.status === 'GECERLI'
                        ? `✅ Lisans aktif ve doğrulandı (Son kontrol: ${new Date().toLocaleTimeString('tr-TR')})`
                        : (d.message || 'Lisans doğrulanamadı.')
                });
            }
        } catch {
            setLisansMesaj({ type: 'error', text: 'Sunucu bağlantı kontrolü başarısız.' });
        } finally {
            setLisansKontrolEdiliyor(false);
        }
    };

    useEffect(() => {
        authFetch('/api/settings')
            .then(r => r.json())
            .then(d => {
                if (d) {
                    const dbKey = d.licenseKey || d.lisansKey;
                    if (dbKey) {
                        setMevcutKey(dbKey);
                        localStorage.setItem('lisansKey', dbKey);
                    }
                    if (d.cihazID) setCihazID(d.cihazID);
                    if (d.licenseExpiry) setLisansBitis(d.licenseExpiry);
                }
            })
            .catch(() => {});
        fetch('/api/license/status')
            .then(r => r.json())
            .then(d => {
                if (d) {
                    if (d.licenseKey) {
                        setMevcutKey(d.licenseKey);
                        localStorage.setItem('lisansKey', d.licenseKey);
                    }
                    if (d.cihazID) setCihazID(d.cihazID);
                    if (d.status) setLisansDurum(d.status);
                    if (d.licenseExpiry) setLisansBitis(d.licenseExpiry);
                }
            })
            .catch(() => {});
    }, []);

    function formatKey(val) {
        const temiz = val.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 20);
        return (temiz.match(/.{1,4}/g) || []).join('-');
    }

    async function handleLisansGuncelle(e) {
        e.preventDefault();
        const FORMAT = /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;
        if (!FORMAT.test(yeniKey)) {
            setLisansMesaj({ type: 'error', text: 'Geçersiz format. XXXX-XXXX-XXXX-XXXX-XXXX şeklinde girin.' });
            return;
        }
        setLisansYukleniyor(true);
        setLisansMesaj({ type: '', text: '' });
        try {
            const res = await authFetch('/api/settings/activate-license', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ key: yeniKey })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                localStorage.setItem('lisansKey', yeniKey);
                localStorage.setItem('lisansOnaylandi', 'true');
                setMevcutKey(yeniKey);
                setLisansDurum(data.status || 'GECERLI');
                setLisansMesaj({ type: 'success', text: '✅ Lisans anahtarı başarıyla doğrulandı ve kaydedildi!' });
                setYeniKey('');
            } else {
                setLisansMesaj({ type: 'error', text: data.message || data.error || 'Lisans doğrulanamadı.' });
            }
        } catch {
            setLisansMesaj({ type: 'error', text: 'Sunucu ile bağlantı kurulamadı.' });
        } finally {
            setLisansYukleniyor(false);
        }
    }

    const handleFactoryReset = () => {
        setConfirmModal({
            isOpen: true,
            title: 'Sistemi Sıfırla',
            message: 'TÜM veriler (ürünler, masalar, siparişler, ayarlar) silinecek ve fabrika ayarlarına dönülecektir. Bu işlem KESİNLİKLE geri alınamaz! Onaylıyor musunuz?',
            onConfirm: async () => {
                setConfirmModal(prev => ({ ...prev, isOpen: false }));
                try {
                    const res = await authFetch('/api/settings/factory-reset', { method: 'POST' });
                    const data = await res.json();
                    if (data.success) {
                        alert('Sistem başarıyla sıfırlandı. Sayfa yeniden yükleniyor...');
                        window.location.reload();
                    } else {
                        alert(data.error || 'Sıfırlama başarısız.');
                    }
                } catch (err) {
                    alert('Bir hata oluştu: ' + err.message);
                }
            }
        });
    };

    // Initialize form data from context
    useEffect(() => {
        setFormData({
            shopName: shopName || '',
            shopType: shopType || 'restaurant',
            allowTakeaway: allowTakeaway ?? true,
            allowGelAl: allowGelAl ?? true,
            receiptFooter: receiptFooter || '',
            enableTableFee: enableTableFee ?? false,
            tableHourlyRate: tableHourlyRate || '0',
            roundingRule: roundingRule || '5.00',
            enableExperimental: enableExperimental ?? false,
            allowRevenueReset: allowRevenueReset ?? false,
            syncRole: syncRole || 'branch',
            syncServerUrl: syncServerUrl || '',
            syncBranchId: syncBranchId || '',
            syncSecret: syncSecret || '',
            syncAutoEnabled: syncAutoEnabled ?? false,
            enableStockTracking: enableStockTracking ?? true,
            receiptPosition: receiptPosition || 'left',
            mergePaymentButtons: mergePaymentButtons ?? false,
            splitButtonLabel: splitButtonLabel || 'parcali',
            showSaveButton: showSaveButton ?? false,
            showLoginQR: showLoginQR ?? true,
            enableCashierKitchenPanel: enableCashierKitchenPanel ?? false,
            showStatusButtons: showStatusButtons ?? true,
            allowQrOrdering: allowQrOrdering ?? true,
            kitchenSoundEnabled: kitchenSoundEnabled ?? true,
            kitchenUrgentMinutes: kitchenUrgentMinutes || 15,
            allowExtraItem: allowExtraItem ?? true,
            autoGreenPackageOnServed: autoGreenPackageOnServed ?? true
        });
    }, [shopName, shopType, allowTakeaway, allowGelAl, receiptFooter, enableTableFee, tableHourlyRate, enableExperimental, allowRevenueReset, roundingRule, syncRole, syncServerUrl, syncBranchId, syncSecret, syncAutoEnabled, enableStockTracking, receiptPosition, mergePaymentButtons, splitButtonLabel, showSaveButton, showLoginQR, enableCashierKitchenPanel, showStatusButtons, allowQrOrdering, kitchenSoundEnabled, kitchenUrgentMinutes, allowExtraItem, autoGreenPackageOnServed]);

    // Logo preview logic
    useEffect(() => {
        if (!logoFile) {
            setLogoPreview(null);
            return;
        }
        const objectUrl = URL.createObjectURL(logoFile);
        setLogoPreview(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [logoFile]);

    const handleInputChange = (key, value) => {
        setFormData(prev => ({ ...prev, [key]: value }));
    };

    const handleSaveAll = async () => {
        setIsSaving(true);
        setMessage({ type: '', text: '' });
        try {
            const res = await updateBulkSettings(formData);
            if (res.success) {
                setMessage({ type: 'success', text: t('settingsSaved') });
                setTimeout(() => setMessage({ type: '', text: '' }), 3000);
            } else {
                setMessage({ type: 'error', text: res.error || t('saveError') });
            }
        } catch (err) {
            setMessage({ type: 'error', text: t('networkError') });
        } finally {
            setIsSaving(false);
        }
    };

    const handleLogoUpload = async (e) => {
        e.preventDefault();
        if (!logoFile) return;

        setIsUploading(true);
        try {
            const res = await uploadLogo(logoFile);
            if (res.success) {
                setMessage({ type: 'success', text: t('logoUpdated') });
                setLogoFile(null);
                setLogoPreview(null);
                setTimeout(() => setMessage({ type: '', text: '' }), 3000);
            } else {
                setMessage({ type: 'error', text: res.error || t('uploadFailed') });
            }
        } catch (err) {
            setMessage({ type: 'error', text: t('logoUploadError') });
        } finally {
            setIsUploading(false);
        }
    };

    const triggerSyncAction = async (type) => {
        const endpoint = type === 'pull' ? '/api/admin/sync/pull-now' : '/api/admin/sync/now';
        const loadingKey = type === 'pull' ? 'pull' : 'push';
        setSyncActionLoading(loadingKey);

        try {
            const res = await authFetch(endpoint, { method: 'POST' });
            const data = await res.json();
            if (!res.ok || (!data.success && !data.skipped)) {
                throw new Error(data.message || data.error || t('syncFailed'));
            }
            await refreshSettings();
            setConfirmModal({
                isOpen: true,
                title: data.skipped ? 'Bilgi' : 'Başarılı',
                message: data.message || t('operationCompleted'),
                onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                singleButton: true
            });
        } catch (error) {
            setConfirmModal({
                isOpen: true,
                title: t('error'),
                message: error.message,
                onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                singleButton: true
            });
        } finally {
            setSyncActionLoading('');
        }
    };

    const isBranchSync = formData.syncRole === 'branch';

        return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', paddingBottom: '32px', maxWidth: '1200px', margin: '0 auto' }}>
            {/* Page Header & Global Actions */}
            <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', justifyContent: 'space-between', alignItems: isMobile ? 'flex-start' : 'center', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                    <span style={{ fontSize: '32px' }}>⚙️</span>
                    <div>
                        <h2 style={{ margin: 0, fontSize: '24px', fontWeight: 700, color: '#f2ca50' }}>Genel Ayarlar</h2>
                        <p style={{ margin: '4px 0 0', fontSize: '14px', color: 'var(--text-muted)' }}>Sistem yapılandırması ve modül yönetimi</p>
                    </div>
                </div>
                <button
                    onClick={handleSaveAll}
                    disabled={isSaving}
                    className="saray-btn-primary"
                    style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '12px 24px', height: '48px', fontSize: '15px' }}
                >
                    💾 {isSaving ? t('saving') : 'Güncelle'}
                </button>
            </div>

            {message.text && (
                <div style={{ padding: '16px', borderRadius: '12px', color: isDarkMode ? 'white' : '#111827', background: message.type === 'success' ? 'rgba(46, 204, 113, 0.2)' : 'rgba(231, 76, 60, 0.2)', border: `1px solid ${message.type === 'success' ? '#2ecc71' : '#e74c3c'}` }}>
                    {message.text}
                </div>
            )}

            {/* Layout for Settings */}
            <div style={{ display: 'grid', gridTemplateColumns: (isMobile || isCompact) ? '1fr' : '2fr 1fr', gap: '24px' }}>
                {/* Left Column */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    {/* Restaurant Setup */}
                    <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '24px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>İşletme Adı</label>
                                <input
                                    type="text"
                                    value={formData.shopName}
                                    onChange={(e) => handleInputChange('shopName', e.target.value)}
                                    className="saray-input" style={{ width: '100%' }}
                                />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px', fontWeight: 600 }}>İşletme Türü</label>
                                <select
                                    value={formData.shopType}
                                    onChange={(e) => handleInputChange('shopType', e.target.value)}
                                    className="saray-input" style={{ width: '100%' }}
                                >
                                    <option value="restaurant">{t('restaurant')}</option>
                                    <option value="patisserie">{t('patisserie')}</option>
                                    <option value="cafe">{t('cafe')}</option>
                                    <option value="buffet">{t('buffet')}</option>
                                </select>
                            </div>
                        </div>

                        {/* Logo Upload Section */}
                        <div style={{ paddingTop: '24px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                            <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px', fontWeight: 600 }}>İşletme Logosu</label>
                            <div style={{ display: 'flex', flexDirection: isMobile ? 'column' : 'row', alignItems: 'center', gap: '24px' }}>
                                <img
                                    src={logoPreview || shopLogo}
                                    alt="Shop Logo"
                                    style={{ width: '96px', height: '96px', objectFit: 'contain', padding: '8px', borderRadius: '12px', background: 'rgba(255,255,255,0.05)', border: logoPreview ? '2px dashed #f2ca50' : '1px solid rgba(77,70,53,0.3)' }}
                                />
                                <div style={{ flex: 1, width: '100%' }}>
                                    <input
                                        type="file"
                                        id="logoUploadInput"
                                        accept=".png,.jpg,.jpeg"
                                        onChange={(e) => setLogoFile(e.target.files[0])}
                                        style={{ display: 'none' }}
                                    />
                                    <div style={{ display: 'flex', gap: '16px' }}>
                                        <button
                                            type="button"
                                            onClick={() => document.getElementById('logoUploadInput').click()}
                                            className="saray-btn-secondary"
                                        >
                                            📁 Dosya Seç
                                        </button>
                                        <button
                                            type="button"
                                            onClick={handleLogoUpload}
                                            disabled={!logoFile || isUploading}
                                            className="saray-btn-primary"
                                            style={{ opacity: (!logoFile || isUploading) ? 0.5 : 1 }}
                                        >
                                            {isUploading ? '⏳' : '⬆️'} Yükle
                                        </button>
                                    </div>
                                    <p style={{ fontSize: '12px', marginTop: '12px', color: 'var(--text-muted)' }}>
                                        {logoFile ? `Seçilen: ${logoFile.name}` : 'Mevcut logoyu değiştirmek için yeni bir görsel seçin.'}
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Fiş Alt Bilgisi (Receipt Footer) */}
                    <div className="glass-panel" style={{ padding: '24px', borderTop: '2px solid #f2ca50' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <span style={{ fontSize: '24px' }}>🧾</span>
                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Fiş Alt Bilgisi</h3>
                        </div>
                        <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>Fişin sonunda görünecek genel mesajlar ve iletişim bilgileri.</p>
                        <textarea
                            value={formData.receiptFooter}
                            onChange={(e) => handleInputChange('receiptFooter', e.target.value)}
                            className="saray-input" style={{ width: '100%', minHeight: '80px', resize: 'vertical' }}
                            rows="3"
                        />
                    </div>

                    {/* Fiyat Yuvarlama (Price Rounding) */}
                    <div className="glass-panel" style={{ padding: '24px', borderTop: '2px solid #2ecc71' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <span style={{ fontSize: '24px' }}>🧮</span>
                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Fiyat Yuvarlama</h3>
                        </div>
                        <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginBottom: '16px' }}>Toplam tutar hesaplamalarında kullanılacak yuvarlama kuralı.</p>
                        <select
                            value={formData.roundingRule}
                            onChange={(e) => handleInputChange('roundingRule', e.target.value)}
                            className="saray-input" style={{ width: '100%' }}
                        >
                            <option value="none">{t('noData')} (107.82 TL -&gt; 107.82 TL)</option>
                            <option value="0.50">0.50 TL (107.82 TL -&gt; 108.00 TL)</option>
                            <option value="1.00">1.00 TL (107.82 TL -&gt; 108.00 TL)</option>
                            <option value="5.00">5.00 TL (107.82 TL -&gt; 110.00 TL)</option>
                        </select>
                    </div>

                    {/* Operasyon, Mutfak & QR Ayarları */}
                    <div className="glass-panel" style={{ padding: '24px', borderTop: '2px solid #4edea3' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <span style={{ fontSize: '22px' }}>⚡</span>
                            <div>
                                <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Operasyon, Mutfak & QR Ayarları</h3>
                                <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>QR sipariş, mutfak uyarısı, ekstra ürün ve paket kartı davranışı</p>
                            </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: '14px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(77,70,53,0.28)' }}>
                                <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>📱 QR Menü Sipariş İzni</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Kapalıyken sadece menü görünür</p>
                                </div>
                                <div className={`toggle-track ${formData.allowQrOrdering ? 'active' : ''}`} onClick={() => handleInputChange('allowQrOrdering', !formData.allowQrOrdering)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(77,70,53,0.28)' }}>
                                <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>🔔 Mutfak Bildirim Sesi</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Yeni siparişte uyarı sesi çal</p>
                                </div>
                                <div className={`toggle-track ${formData.kitchenSoundEnabled ? 'active' : ''}`} onClick={() => handleInputChange('kitchenSoundEnabled', !formData.kitchenSoundEnabled)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(77,70,53,0.28)' }}>
                                <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>➕ Özel "+ Ekstra" Girişi</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Kasiyer ve garsonda "+ Ekstra" butonu</p>
                                </div>
                                <div className={`toggle-track ${formData.allowExtraItem ? 'active' : ''}`} onClick={() => handleInputChange('allowExtraItem', !formData.allowExtraItem)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(77,70,53,0.28)' }}>
                                <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>🛵 Paket Otomatik Yeşil</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Mutfak "Pakete Çıktı" ile yeşil yap</p>
                                </div>
                                <div className={`toggle-track ${formData.autoGreenPackageOnServed ? 'active' : ''}`} onClick={() => handleInputChange('autoGreenPackageOnServed', !formData.autoGreenPackageOnServed)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>

                            <div style={{ gridColumn: isMobile ? 'auto' : '1 / -1', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(77,70,53,0.28)' }}>
                                <div style={{ minWidth: 0 }}>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>⏱️ Mutfak Acil Dakika Eşiği</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Bekleyen sipariş bu süreyi geçince kırmızı acil uyarı verir</p>
                                </div>
                                <select
                                    value={formData.kitchenUrgentMinutes || 15}
                                    onChange={(e) => handleInputChange('kitchenUrgentMinutes', Number(e.target.value))}
                                    className="saray-input"
                                    style={{ width: '110px', flexShrink: 0 }}
                                >
                                    <option value={5}>5 dk</option>
                                    <option value={10}>10 dk</option>
                                    <option value={15}>15 dk</option>
                                    <option value={20}>20 dk</option>
                                    <option value={25}>25 dk</option>
                                    <option value={30}>30 dk</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Uygulama Sıfırlama */}
                    <div className="glass-panel" style={{ padding: '24px', borderTop: '2px solid #e74c3c' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <span style={{ fontSize: '24px' }}>⚠️</span>
                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Uygulama Sıfırlama</h3>
                        </div>
                        <p style={{ margin: '0 0 16px', fontSize: '13px', color: 'var(--text-muted)' }}>
                            Tüm verileri (siparişler, masalar, ürünler) silerek sistemi ilk haline döndürür. Bu işlem geri alınamaz!
                        </p>
                        <button 
                            type="button" 
                            onClick={handleFactoryReset} 
                            className="saray-btn-primary" 
                            style={{ background: '#e74c3c', borderColor: '#c0392b' }}
                        >
                            <span className="material-icons-round" style={{ fontSize: '20px' }}>warning</span>
                            Sistemi Sıfırla
                        </button>
                    </div>
                </div>

                {/* Right Column (Modules & Toggles) */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
                    {/* Aktif Modüller (Active Modules) */}
                    <div className="glass-panel" style={{ padding: 0, overflow: 'hidden', borderTop: '2px solid #f2ca50' }}>
                        <div style={{ padding: '24px', borderBottom: '1px solid rgba(77,70,53,0.3)', background: 'rgba(255,255,255,0.02)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                                <span style={{ fontSize: '24px' }}>🧩</span>
                                <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Aktif Modüller</h3>
                            </div>
                            <p style={{ margin: '8px 0 0', fontSize: '13px', color: 'var(--text-muted)' }}>Sistem özelliklerini aç/kapat</p>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                            {/* Takeaway Toggle */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                <p style={{ margin: 0, fontSize: '15px', color: 'var(--text-main)', fontWeight: 600 }}>Paket Servis Modülü</p>
                                <div className={`toggle-track ${formData.allowTakeaway ? 'active' : ''}`} onClick={() => handleInputChange('allowTakeaway', !formData.allowTakeaway)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                            
                            {/* Gel-Al Toggle */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                <p style={{ margin: 0, fontSize: '15px', color: 'var(--text-main)', fontWeight: 600 }}>Gel-Al Servis Modülü</p>
                                <div className={`toggle-track ${formData.allowGelAl ? 'active' : ''}`} onClick={() => handleInputChange('allowGelAl', !formData.allowGelAl)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                            
                            {/* Stock Tracking Toggle */}
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '24px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>
                                <p style={{ margin: 0, fontSize: '15px', color: 'var(--text-main)', fontWeight: 600 }}>Stok Takibi Modülü</p>
                                <div className={`toggle-track ${formData.enableStockTracking ? 'active' : ''}`} onClick={() => handleInputChange('enableStockTracking', !formData.enableStockTracking)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>

                            {/* Table Fee Toggle */}
                            <div style={{ display: 'flex', flexDirection: 'column', padding: '24px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <div>
                                        <p style={{ margin: 0, fontSize: '15px', color: 'var(--text-main)', fontWeight: 600 }}>Masa Kullanım Ücreti</p>
                                        <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Masalara saatlik ücret eklensin mi?</p>
                                    </div>
                                    <div className={`toggle-track ${formData.enableTableFee ? 'active' : ''}`} onClick={() => handleInputChange('enableTableFee', !formData.enableTableFee)}>
                                        <div className="toggle-thumb"></div>
                                    </div>
                                </div>
                                {formData.enableTableFee && (
                                    <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px dashed rgba(77,70,53,0.3)' }}>
                                        <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>Saatlik Ücret (TL)</label>
                                        <input
                                            type="number"
                                            value={formData.tableHourlyRate}
                                            onChange={(e) => handleInputChange('tableHourlyRate', e.target.value)}
                                            className="saray-input" style={{ width: '100%' }}
                                            min="0"
                                        />
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Operational Preferences */}
                    <div className="glass-panel" style={{ padding: '24px' }}>
                        <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)', paddingBottom: '16px', borderBottom: '1px solid rgba(77,70,53,0.3)' }}>Operasyonel Tercihler</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', marginTop: '24px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '14px', color: 'var(--text-main)', marginBottom: '4px', fontWeight: 600 }}>Adisyon Pozisyonu</label>
                                <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '12px' }}>Kasiyer ekranında adisyon sağda mı solda mı gösterilsin?</p>
                                <select
                                    value={formData.receiptPosition}
                                    onChange={(e) => handleInputChange('receiptPosition', e.target.value)}
                                    className="saray-input" style={{ width: '100%' }}
                                >
                                    <option value="left">Sol</option>
                                    <option value="right">Sağ</option>
                                </select>
                            </div>
                            
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                                <div>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>Ödeme Butonları</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Ödeme butonu tek olsun mu?</p>
                                </div>
                                <div className={`toggle-track ${formData.mergePaymentButtons ? 'active' : ''}`} onClick={() => handleInputChange('mergePaymentButtons', !formData.mergePaymentButtons)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                                <div>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>Parçalı Buton Yazısı</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Parçalı ödeme butonunda ne yazsın?</p>
                                </div>
                                <select
                                    value={formData.splitButtonLabel}
                                    onChange={(e) => handleInputChange('splitButtonLabel', e.target.value)}
                                    className="saray-input" style={{ width: '150px' }}
                                >
                                    <option value="parcali">PARÇALI ÖDEME</option>
                                    <option value="masadan_dus">MASADAN DÜŞ</option>
                                </select>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                                <div>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>Sipariş Onay (Kaydet) Butonu</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Siparişi kaydetmek için özel buton eklensin mi?</p>
                                </div>
                                <div className={`toggle-track ${formData.showSaveButton ? 'active' : ''}`} onClick={() => handleInputChange('showSaveButton', !formData.showSaveButton)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                            
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                                <div>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>Karekod Butonları</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Sunucu IP adresini gösteren karekod butonları gösterilsin mi?</p>
                                </div>
                                <div className={`toggle-track ${formData.showLoginQR ? 'active' : ''}`} onClick={() => handleInputChange('showLoginQR', !formData.showLoginQR)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                            
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                                <div>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>Kasiyer Mutfak Paneli</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Kasiyer ekranında mutfak paneli gösterilsin mi?</p>
                                </div>
                                <div className={`toggle-track ${formData.enableCashierKitchenPanel ? 'active' : ''}`} onClick={() => handleInputChange('enableCashierKitchenPanel', !formData.enableCashierKitchenPanel)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                            
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', paddingTop: '16px', borderTop: '1px solid rgba(77,70,53,0.3)' }}>
                                <div>
                                    <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>🍽️ Ürünler Hazırlandı / Gitti Butonları</p>
                                    <p style={{ margin: '4px 0 0', fontSize: '12px', color: 'var(--text-muted)' }}>Kasiyer ve garson ekranındaki durum güncelleme butonlarını göster/gizle</p>
                                </div>
                                <div className={`toggle-track ${formData.showStatusButtons ? 'active' : ''}`} onClick={() => handleInputChange('showStatusButtons', !formData.showStatusButtons)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Lisans Yönetimi */}
                    <div className="glass-panel" style={{
                        padding: '24px',
                        borderTop: '2px solid #f2ca50',
                        boxShadow: lisansKontrolEdiliyor ? '0 0 28px rgba(78,222,163,0.22)' : undefined,
                        transition: 'all 0.35s ease'
                    }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                <span style={{ fontSize: '24px', display: 'inline-block', animation: lisansKontrolEdiliyor ? 'bounce-sm 0.6s infinite' : 'none' }}>🔑</span>
                                <div>
                                    <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Lisans Bilgileri</h3>
                                    <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>Donanım kilidi & bulut doğrulama</span>
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <button
                                    type="button"
                                    onClick={handleLisansCanliKontrol}
                                    disabled={lisansKontrolEdiliyor}
                                    style={{
                                        background: 'rgba(242,202,80,0.12)',
                                        color: '#f2ca50',
                                        border: '1px solid rgba(242,202,80,0.3)',
                                        borderRadius: '8px',
                                        padding: '5px 10px',
                                        fontSize: '12px',
                                        fontWeight: 600,
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: '5px'
                                    }}
                                    title="Lisans durumunu şimdi kontrol et"
                                >
                                    <span className={lisansKontrolEdiliyor ? 'spin-anim' : ''}>🔄</span>
                                    {lisansKontrolEdiliyor ? 'Kontrol...' : 'Doğrula'}
                                </button>
                                {lisansDurum && (
                                    <span style={{
                                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                                        padding: '5px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 700,
                                        background: lisansDurum === 'GECERLI' ? 'rgba(78,222,163,0.15)' : 'rgba(255,82,82,0.15)',
                                        color: lisansDurum === 'GECERLI' ? '#4edea3' : '#ff5252',
                                        border: `1px solid ${lisansDurum === 'GECERLI' ? 'rgba(78,222,163,0.35)' : 'rgba(255,82,82,0.35)'}`
                                    }}>
                                        <span className={`live-pulse-dot ${lisansDurum === 'GECERLI' ? '' : 'danger'}`} />
                                        {lisansDurum === 'GECERLI' ? 'AKTİF' : lisansDurum}
                                    </span>
                                )}
                            </div>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                    <label style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Aktif Lisans Anahtarı</label>
                                    {mevcutKey && (
                                        <button
                                            type="button"
                                            onClick={() => handleKopyala(mevcutKey, 'key')}
                                            style={{
                                                background: kopyalandiTip === 'key' ? 'rgba(78,222,163,0.18)' : 'rgba(255,255,255,0.06)',
                                                color: kopyalandiTip === 'key' ? '#4edea3' : 'var(--text-main)',
                                                border: '1px solid rgba(255,255,255,0.12)',
                                                borderRadius: '6px', padding: '2px 8px', fontSize: '11px', fontWeight: 600, cursor: 'pointer'
                                            }}
                                        >
                                            {kopyalandiTip === 'key' ? '✓ Kopyalandı!' : '📋 Kopyala'}
                                        </button>
                                    )}
                                </div>
                                <div
                                    onClick={() => handleKopyala(mevcutKey, 'key')}
                                    style={{
                                        background: 'rgba(0,0,0,0.3)',
                                        border: lisansKontrolEdiliyor ? '1px solid #4edea3' : '1px solid rgba(242,202,80,0.35)',
                                        boxShadow: lisansKontrolEdiliyor ? '0 0 18px rgba(78,222,163,0.25)' : 'inset 0 1px 6px rgba(0,0,0,0.4)',
                                        borderRadius: '10px', padding: '12px 14px', fontFamily: 'monospace',
                                        fontSize: '15px', fontWeight: 700, letterSpacing: '0.09em',
                                        color: mevcutKey ? '#f2ca50' : 'var(--text-muted)',
                                        userSelect: 'all', wordBreak: 'break-all', cursor: 'pointer',
                                        transition: 'all 0.3s ease'
                                    }}
                                    title="Kopyalamak için tıklayın"
                                >
                                    {mevcutKey || '— Lisans anahtarı kayıtlı değil —'}
                                </div>
                            </div>
                            {cihazID && (
                                <div style={{
                                    background: 'rgba(255,255,255,0.03)',
                                    border: '1px solid rgba(255,255,255,0.07)',
                                    borderRadius: '8px',
                                    padding: '10px 12px',
                                    display: 'flex', flexDirection: 'column', gap: '8px'
                                }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', color: 'var(--text-muted)' }}>
                                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '72%' }}>
                                            Cihaz ID: <code style={{ color: 'var(--text-main)' }}>{cihazID.slice(0, 18)}...</code>
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => handleKopyala(cihazID, 'cihaz')}
                                            style={{
                                                background: kopyalandiTip === 'cihaz' ? 'rgba(78,222,163,0.18)' : 'transparent',
                                                color: kopyalandiTip === 'cihaz' ? '#4edea3' : 'var(--text-muted)',
                                                border: '1px solid rgba(255,255,255,0.12)',
                                                borderRadius: '5px', padding: '2px 7px', fontSize: '11px', cursor: 'pointer'
                                            }}
                                        >
                                            {kopyalandiTip === 'cihaz' ? '✓ ID Kopyalandı' : 'ID Kopyala'}
                                        </button>
                                    </div>
                                    {lisansBitis && (() => {
                                        const kalanGun = lisansBitis === 'SINIRSIZ'
                                            ? null
                                            : Math.max(0, Math.ceil((new Date(lisansBitis) - new Date()) / (1000 * 60 * 60 * 24)));
                                        const yuzde = kalanGun === null ? 100 : Math.min(100, Math.max(8, Math.round((kalanGun / 365) * 100)));
                                        return (
                                            <div>
                                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '5px' }}>
                                                    <span style={{ color: 'var(--text-muted)' }}>Bitiş Tarihi: <strong style={{ color: 'var(--text-main)' }}>{lisansBitis}</strong></span>
                                                    <span style={{ color: '#4edea3', fontWeight: 700 }}>
                                                        {kalanGun === null ? '∞ Sınırsız' : `${kalanGun} gün kaldı`}
                                                    </span>
                                                </div>
                                                <div style={{ width: '100%', height: '6px', background: 'rgba(255,255,255,0.08)', borderRadius: '999px', overflow: 'hidden' }}>
                                                    <div style={{
                                                        width: `${yuzde}%`,
                                                        height: '100%',
                                                        borderRadius: '999px',
                                                        background: 'linear-gradient(90deg, #f2ca50, #4edea3, #f2ca50)',
                                                        backgroundSize: '200% 100%',
                                                        animation: 'barShimmer 3s linear infinite',
                                                        transition: 'width 0.6s cubic-bezier(0.22, 1, 0.36, 1)'
                                                    }} />
                                                </div>
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}
                            <form onSubmit={handleLisansGuncelle} style={{ display: 'flex', gap: '8px', marginTop: '4px' }}>
                                <input
                                    type="text"
                                    value={yeniKey}
                                    onChange={(e) => setYeniKey(formatKey(e.target.value))}
                                    placeholder="XXXX-XXXX-XXXX-XXXX-XXXX"
                                    maxLength={24}
                                    disabled={lisansYukleniyor}
                                    className="saray-input"
                                    style={{ flex: 1, fontFamily: 'monospace', letterSpacing: '0.08em', textTransform: 'uppercase' }}
                                />
                                <button
                                    type="submit"
                                    disabled={lisansYukleniyor || !yeniKey}
                                    className="saray-btn-primary"
                                    style={{ padding: '10px 14px', whiteSpace: 'nowrap' }}
                                >
                                    <span className={lisansYukleniyor ? 'spin-anim' : ''}>{lisansYukleniyor ? '⏳' : '🔑'}</span>
                                    {lisansYukleniyor ? 'Doğrulanıyor...' : 'Güncelle'}
                                </button>
                            </form>
                            {lisansMesaj.text && (
                                <div className="anim-fade-in-up" style={{
                                    padding: '10px 12px', borderRadius: '8px', fontSize: '13px',
                                    background: lisansMesaj.type === 'success' ? 'rgba(78,222,163,0.12)' : 'rgba(255,82,82,0.12)',
                                    color: lisansMesaj.type === 'success' ? '#4edea3' : '#ff5252',
                                    borderLeft: `3px solid ${lisansMesaj.type === 'success' ? '#4edea3' : '#ff5252'}`
                                }}>
                                    {lisansMesaj.text}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Senkronizasyon */}
                    <div className="glass-panel" style={{ padding: '24px', borderTop: '2px solid #3498db' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <span style={{ fontSize: '24px' }}>🔄</span>
                            <h3 style={{ margin: 0, fontSize: '18px', color: 'var(--text-main)' }}>Senkronizasyon</h3>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>Cihaz Rolü</label>
                                <select value={formData.syncRole} onChange={(e) => handleInputChange('syncRole', e.target.value)} className="saray-input" style={{ width: '100%' }}>
                                    <option value="branch">Şube</option>
                                    <option value="main">Merkez</option>
                                    <option value="none">Kapalı</option>
                                </select>
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>Merkez Sunucu URL</label>
                                <input type="text" value={formData.syncServerUrl} onChange={(e) => handleInputChange('syncServerUrl', e.target.value)} className="saray-input" style={{ width: '100%' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>Şube Kimliği</label>
                                <input type="text" value={formData.syncBranchId} onChange={(e) => handleInputChange('syncBranchId', e.target.value)} className="saray-input" style={{ width: '100%' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '13px', color: 'var(--text-muted)', marginBottom: '8px' }}>Gizli Anahtar (Secret)</label>
                                <input type="password" value={formData.syncSecret} onChange={(e) => handleInputChange('syncSecret', e.target.value)} className="saray-input" style={{ width: '100%' }} />
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '8px' }}>
                                <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)', fontWeight: 600 }}>Otomatik Senkronizasyon</p>
                                <div className={`toggle-track ${formData.syncAutoEnabled ? 'active' : ''}`} onClick={() => handleInputChange('syncAutoEnabled', !formData.syncAutoEnabled)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Tehlikeli Bölge */}
                    <div className="glass-panel" style={{ padding: '24px', border: '1px solid rgba(231, 76, 60, 0.3)', borderTop: '2px solid #e74c3c' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
                            <span style={{ fontSize: '24px' }}>⚠️</span>
                            <h3 style={{ margin: 0, fontSize: '18px', color: '#e74c3c' }}>Tehlikeli Bölge</h3>
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)' }}>Deneysel Özellikleri Aç</p>
                                <div className={`toggle-track ${formData.enableExperimental ? 'active' : ''}`} onClick={() => handleInputChange('enableExperimental', !formData.enableExperimental)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <p style={{ margin: 0, fontSize: '14px', color: 'var(--text-main)' }}>Ciro Sıfırlamaya İzin Ver</p>
                                <div className={`toggle-track ${formData.allowRevenueReset ? 'active' : ''}`} onClick={() => handleInputChange('allowRevenueReset', !formData.allowRevenueReset)}>
                                    <div className="toggle-thumb"></div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}


function OverviewPanel({ isMobile }) {
    const { t } = useLanguage();
    const navigate = useNavigate();
    const [stats, setStats] = useState({
        totalRevenue: 0,
        cashRevenue: 0,
        totalExpenses: 0,
        posRevenue: 0,
        activeTables: 0,
        totalOrders: 0
    });

    useEffect(() => {
        const token = localStorage.getItem('token');
        const authHeaders = { headers: { 'Authorization': `Bearer ${token}` } };
        Promise.all([
            fetch('/api/reports/daily', authHeaders).then(res => res.json()).catch(() => ({})),
            fetch('/api/tables', authHeaders).then(res => res.json()).catch(() => [])
        ]).then(([report, tables]) => {
            setStats({
                totalRevenue: report.totalRevenue || 0,
                cashRevenue: report.paymentBreakdown?.cash || 0,
                totalExpenses: report.totalExpenses || 0,
                posRevenue: report.paymentBreakdown?.pos || 0,
                activeTables: Array.isArray(tables) ? tables.filter(t => t.status === 'occupied').length : 0,
                totalOrders: report.productSales ? report.productSales.reduce((acc, curr) => acc + curr.quantity, 0) : 0
            });
        });
    }, []);

    return (
        <div>
            <div style={{ marginBottom: isMobile ? '20px' : '24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                    <h2 style={{ margin: 0, fontSize: isMobile ? '22px' : '24px', fontWeight: 800, color: '#f2ca50' }}>👋 {t('welcome')}</h2>
                    <p style={{ margin: '4px 0 0 0', color: 'var(--text-muted)', fontSize: isMobile ? '13px' : '15px' }}>{t('dailyOverview')} Özeti</p>
                </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr 1fr' : 'repeat(3, 1fr)', gap: isMobile ? '12px' : '24px', marginBottom: '32px' }}>
                
                {/* Ciro Kartı (Mobilde tam genişlik) */}
                <div className="glass-panel" style={{ padding: isMobile ? '20px' : '24px', display: 'flex', flexDirection: 'column', gap: '8px', gridColumn: isMobile ? '1 / -1' : 'auto', background: 'linear-gradient(135deg, rgba(242,202,80,0.12) 0%, rgba(242,202,80,0.02) 100%)', border: '1px solid rgba(242,202,80,0.2)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '13px', color: '#f2ca50', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('dailyTurnover')}</div>
                        <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: 'rgba(242,202,80,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px' }}>💰</div>
                    </div>
                    <div style={{ fontSize: isMobile ? '36px' : '32px', fontWeight: 800, color: '#f2ca50', marginTop: '4px', letterSpacing: '-0.02em' }}>
                        {Number(stats.totalRevenue).toFixed(2)} <span style={{ fontSize: '18px', fontWeight: 600, opacity: 0.8 }}>TL</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '4px', paddingTop: '12px', borderTop: '1px solid rgba(242,202,80,0.15)' }}>
                        <div>
                            <div style={{ fontSize: '11px', color: 'rgba(242,202,80,0.7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Net Nakit</div>
                            <div style={{ fontSize: '15px', color: '#f2ca50', fontWeight: 700 }}>{Number((stats.cashRevenue || 0) - (stats.totalExpenses || 0)).toFixed(2)} TL</div>
                            {stats.totalExpenses > 0 && (
                                <div style={{ fontSize: '10px', color: 'rgba(244,63,94,0.85)', fontWeight: 600, marginTop: '2px' }}>Gider: -{Number(stats.totalExpenses).toFixed(2)} TL</div>
                            )}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                            <div style={{ fontSize: '11px', color: 'rgba(242,202,80,0.7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>POS</div>
                            <div style={{ fontSize: '15px', color: '#f2ca50', fontWeight: 700 }}>{Number(stats.posRevenue).toFixed(2)} TL</div>
                        </div>
                    </div>
                </div>

                {/* Dolu Masa Kartı (Mobilde yan yana) */}
                <div className="glass-panel" style={{ padding: isMobile ? '16px' : '24px', display: 'flex', flexDirection: 'column', gap: '8px', background: 'linear-gradient(135deg, rgba(78,222,163,0.12) 0%, rgba(78,222,163,0.02) 100%)', border: '1px solid rgba(78,222,163,0.2)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '12px', color: '#4edea3', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('occupiedTables')}</div>
                        <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(78,222,163,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px' }}>🪑</div>
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: 800, color: '#4edea3', marginTop: '4px' }}>{stats.activeTables}</div>
                </div>

                {/* Sipariş Sayısı Kartı (Mobilde yan yana) */}
                <div className="glass-panel" style={{ padding: isMobile ? '16px' : '24px', display: 'flex', flexDirection: 'column', gap: '8px', background: 'linear-gradient(135deg, rgba(179,136,255,0.12) 0%, rgba(179,136,255,0.02) 100%)', border: '1px solid rgba(179,136,255,0.2)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div style={{ fontSize: '12px', color: '#b388ff', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{t('totalOrdersCount')}</div>
                        <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: 'rgba(179,136,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px' }}>🧾</div>
                    </div>
                    <div style={{ fontSize: '28px', fontWeight: 800, color: '#b388ff', marginTop: '4px' }}>{stats.totalOrders}</div>
                </div>

            </div>

            <div className="glass-panel" style={{ padding: isMobile ? '20px' : '28px', background: 'rgba(255,255,255,0.015)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
                    <h3 style={{ fontSize: isMobile ? '17px' : '19px', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>⚡ Hızlı İşlemler</h3>
                    <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Tek tıkla yönetim</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, 1fr)' : 'repeat(3, 1fr)', gap: '12px' }}>
                    {[
                        { label: t('cashierPanel'), icon: 'point_of_sale', color: '#22c55e', route: '/cashier' },
                        { label: t('menuManagement'), icon: 'restaurant_menu', color: '#f2ca50', route: '/admin/menu' },
                        { label: t('reports'), icon: 'analytics', color: '#38bdf8', route: '/admin/reports' },
                        { label: t('tableManagement'), icon: 'table_restaurant', color: '#a78bfa', route: '/admin/tables' },
                        { label: t('staffManagement'), icon: 'badge', color: '#fb923c', route: '/admin/users' },
                        { label: t('expenseManagement'), icon: 'payments', color: '#f43f5e', route: '/admin/expenses' }
                    ].map(action => (
                        <button
                            key={action.route}
                            onClick={() => navigate(action.route)}
                            style={{
                                display: 'flex', alignItems: 'center', gap: '12px', padding: isMobile ? '14px 12px' : '16px 18px',
                                borderRadius: '12px', border: '1px solid var(--border-color)', background: 'var(--bg-surface)',
                                color: 'var(--text-main)', cursor: 'pointer', textAlign: 'left', fontWeight: 600, fontSize: isMobile ? '13px' : '14px',
                                transition: 'transform 0.15s ease, border-color 0.15s ease'
                            }}
                            onMouseEnter={(e) => { e.currentTarget.style.borderColor = action.color; e.currentTarget.style.transform = 'translateY(-2px)'; }}
                            onMouseLeave={(e) => { e.currentTarget.style.borderColor = 'var(--border-color)'; e.currentTarget.style.transform = 'translateY(0)'; }}
                        >
                            <span className="material-symbols-outlined" style={{ color: action.color, fontSize: '22px' }}>{action.icon}</span>
                            <span>{action.label}</span>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
}

// ─── HAMMADDE & REÇETE YÖNETİMİ BİLEŞENİ ──────────────────────────────────────
function IngredientsManagement({ isMobile, setConfirmModal, t }) {
    const [activeSubTab, setActiveSubTab] = useState('ingredients'); // 'ingredients' | 'recipes'
    const [ingredients, setIngredients] = useState([]);
    const [products, setProducts] = useState([]);
    const [loading, setLoading] = useState(true);

    // Hammadde Ekle / Düzenle Modal
    const [ingModalOpen, setIngModalOpen] = useState(false);
    const [editingIng, setEditingIng] = useState(null);
    const [ingForm, setIngForm] = useState({ name: '', stock: '', unit: 'kg', minStock: '0', costPerUnit: '0' });

    // Reçete Yönetimi State
    const [selectedProductId, setSelectedProductId] = useState('');
    const [recipeItems, setRecipeItems] = useState([]);
    const [recipeForm, setRecipeForm] = useState({ IngredientId: '', quantity: '', unit: 'g' });
    const [loadingRecipe, setLoadingRecipe] = useState(false);

    useEffect(() => {
        loadIngredients();
        loadProducts();
    }, []);

    const loadIngredients = () => {
        setLoading(true);
        fetch('/api/ingredients', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(r => r.json())
            .then(d => { setIngredients(Array.isArray(d) ? d : []); setLoading(false); })
            .catch(() => setLoading(false));
    };

    const loadProducts = () => {
        fetch('/api/products', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(r => r.json())
            .then(d => {
                const list = Array.isArray(d) ? d : [];
                setProducts(list);
                if (list.length > 0) setSelectedProductId(String(list[0].id));
            })
            .catch(err => console.error(err));
    };

    useEffect(() => {
        if (selectedProductId) {
            loadRecipe(selectedProductId);
        }
    }, [selectedProductId]);

    const loadRecipe = (productId) => {
        setLoadingRecipe(true);
        fetch(`/api/products/${productId}/recipe`, {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(r => r.json())
            .then(d => { setRecipeItems(Array.isArray(d) ? d : []); setLoadingRecipe(false); })
            .catch(() => setLoadingRecipe(false));
    };

    const handleSaveIngredient = (e) => {
        e.preventDefault();
        const url = editingIng ? `/api/ingredients/${editingIng.id}` : '/api/ingredients';
        const method = editingIng ? 'PUT' : 'POST';

        fetch(url, {
            method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(editingIng ? editingIng : ingForm)
        })
            .then(r => r.json())
            .then(data => {
                if (data.id) {
                    loadIngredients();
                    setIngModalOpen(false);
                    setEditingIng(null);
                    setIngForm({ name: '', stock: '', unit: 'kg', minStock: '0', costPerUnit: '0' });
                } else {
                    alert(data.error || 'Hata oluştu');
                }
            });
    };

    const handleDeleteIngredient = (id, name) => {
        if (!window.confirm(`"${name}" hammaddesini silmek istediğinize emin misiniz?`)) return;
        fetch(`/api/ingredients/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(() => loadIngredients());
    };

    const handleAddRecipeItem = (e) => {
        e.preventDefault();
        if (!selectedProductId || !recipeForm.IngredientId || !recipeForm.quantity) return;

        fetch(`/api/products/${selectedProductId}/recipe`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${localStorage.getItem('token')}`
            },
            body: JSON.stringify(recipeForm)
        })
            .then(r => r.json())
            .then(data => {
                if (data.id) {
                    loadRecipe(selectedProductId);
                    setRecipeForm({ IngredientId: '', quantity: '', unit: 'g' });
                } else {
                    alert(data.error || 'Hata');
                }
            });
    };

    const handleDeleteRecipeItem = (ingredientId) => {
        fetch(`/api/products/${selectedProductId}/recipe/${ingredientId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(() => loadRecipe(selectedProductId));
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* Header & Sub-Tabs */}
            <div className="glass-panel" style={{ padding: '20px', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'rgba(242,202,80,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '22px' }}>📦</div>
                    <div>
                        <h2 style={{ fontSize: '20px', fontWeight: 800, margin: 0, color: 'var(--text-main)' }}>Hammadde & Reçete Yönetimi</h2>
                        <p style={{ fontSize: '12px', margin: '2px 0 0', color: 'var(--text-muted)' }}>Ürünlerin reçetelerini tanımlayın, sipariş verdikçe stoktan otomatik düşsün.</p>
                    </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', background: 'rgba(255,255,255,0.05)', padding: '4px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.1)' }}>
                    <button
                        onClick={() => setActiveSubTab('ingredients')}
                        style={{
                            padding: '8px 16px', borderRadius: '8px', border: 'none', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                            background: activeSubTab === 'ingredients' ? '#f2ca50' : 'transparent',
                            color: activeSubTab === 'ingredients' ? '#1a1a1a' : 'var(--text-muted)'
                        }}
                    >
                        🥩 Hammaddeler
                    </button>
                    <button
                        onClick={() => setActiveSubTab('recipes')}
                        style={{
                            padding: '8px 16px', borderRadius: '8px', border: 'none', fontSize: '13px', fontWeight: 700, cursor: 'pointer',
                            background: activeSubTab === 'recipes' ? '#f2ca50' : 'transparent',
                            color: activeSubTab === 'recipes' ? '#1a1a1a' : 'var(--text-muted)'
                        }}
                    >
                        📜 Ürün Reçeteleri
                    </button>
                </div>
            </div>

            {/* TAB 1: HAMMADDELER */}
            {activeSubTab === 'ingredients' && (
                <div className="glass-panel" style={{ padding: '20px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
                        <h3 style={{ margin: 0, fontSize: '16px', color: '#f2ca50' }}>Stoktaki Hammaddeler</h3>
                        <button
                            onClick={() => {
                                setEditingIng(null);
                                setIngForm({ name: '', stock: '', unit: 'kg', minStock: '0', costPerUnit: '0' });
                                setIngModalOpen(true);
                            }}
                            className="saray-btn-primary"
                            style={{ padding: '8px 16px', fontSize: '13px', background: 'linear-gradient(135deg, #f2ca50, #d97706)', color: '#1a1a1a', border: 'none', fontWeight: 700, borderRadius: '8px', cursor: 'pointer' }}
                        >
                            + Yeni Hammadde Ekle
                        </button>
                    </div>

                    {loading ? (
                        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Yükleniyor...</div>
                    ) : ingredients.length === 0 ? (
                        <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Henüz hammadde eklenmemiş. Örn: Et, Un, Domates</div>
                    ) : (
                        <div style={{ overflowX: 'auto' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                                <thead>
                                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-muted)', textAlign: 'left' }}>
                                        <th style={{ padding: '12px' }}>Hammadde</th>
                                        <th style={{ padding: '12px' }}>Mevcut Stok</th>
                                        <th style={{ padding: '12px' }}>Birim</th>
                                        <th style={{ padding: '12px' }}>Kritik Eşik</th>
                                        <th style={{ padding: '12px' }}>Birim Maliyet</th>
                                        <th style={{ padding: '12px' }}>Durum</th>
                                        <th style={{ padding: '12px', textAlign: 'right' }}>İşlemler</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {ingredients.map(ing => {
                                        const isLow = ing.minStock > 0 && ing.stock <= ing.minStock;
                                        return (
                                            <tr key={ing.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                                <td style={{ padding: '12px', fontWeight: 700 }}>{ing.name}</td>
                                                <td style={{ padding: '12px', fontSize: '16px', fontWeight: 800, color: isLow ? '#ef4444' : '#10b981' }}>
                                                    {ing.stock} {ing.unit}
                                                </td>
                                                <td style={{ padding: '12px', color: 'var(--text-muted)' }}>{ing.unit}</td>
                                                <td style={{ padding: '12px', color: 'var(--text-muted)' }}>{ing.minStock} {ing.unit}</td>
                                                <td style={{ padding: '12px' }}>{ing.costPerUnit || 0} TL</td>
                                                <td style={{ padding: '12px' }}>
                                                    {isLow ? (
                                                        <span style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', padding: '3px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>⚠️ Kritik Stok</span>
                                                    ) : (
                                                        <span style={{ background: 'rgba(16,185,129,0.15)', color: '#10b981', border: '1px solid rgba(16,185,129,0.3)', padding: '3px 8px', borderRadius: '6px', fontSize: '12px', fontWeight: 700 }}>Normal</span>
                                                    )}
                                                </td>
                                                <td style={{ padding: '12px', textAlign: 'right' }}>
                                                    <button
                                                        onClick={() => {
                                                            setEditingIng(ing);
                                                            setIngModalOpen(true);
                                                        }}
                                                        style={{ background: 'rgba(242,202,80,0.15)', color: '#f2ca50', border: '1px solid rgba(242,202,80,0.3)', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', marginRight: '6px', cursor: 'pointer' }}
                                                    >
                                                        Düzenle
                                                    </button>
                                                    <button
                                                        onClick={() => handleDeleteIngredient(ing.id, ing.name)}
                                                        style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}
                                                    >
                                                        Sil
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
            )}

            {/* TAB 2: ÜRÜN REÇETELERİ */}
            {activeSubTab === 'recipes' && (
                <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '320px 1fr', gap: '20px' }}>
                    {/* Sol taraf: Ürün Seçimi */}
                    <div className="glass-panel" style={{ padding: '20px' }}>
                        <h3 style={{ margin: '0 0 14px', fontSize: '15px', color: '#f2ca50' }}>🍔 Ürün Seçin</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '500px', overflowY: 'auto' }}>
                            {products.map(p => (
                                <button
                                    key={p.id}
                                    onClick={() => setSelectedProductId(String(p.id))}
                                    style={{
                                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                                        padding: '10px 14px', borderRadius: '8px', border: 'none', textTransform: 'none',
                                        textAlign: 'left', cursor: 'pointer',
                                        background: String(selectedProductId) === String(p.id) ? '#f2ca50' : 'rgba(255,255,255,0.03)',
                                        color: String(selectedProductId) === String(p.id) ? '#1a1a1a' : 'var(--text-main)',
                                        fontWeight: String(selectedProductId) === String(p.id) ? 700 : 500
                                    }}
                                >
                                    <span>{p.name}</span>
                                    <span style={{ fontSize: '12px', opacity: 0.8 }}>{p.price} TL</span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Sağ taraf: Seçilen Ürünün Reçetesi */}
                    <div className="glass-panel" style={{ padding: '20px' }}>
                        {selectedProductId ? (
                            <>
                                <h3 style={{ margin: '0 0 16px', fontSize: '16px', color: '#f2ca50' }}>
                                    📜 <span style={{ color: 'var(--text-main)' }}>{products.find(p => String(p.id) === String(selectedProductId))?.name}</span> Reçetesi
                                </h3>

                                {/* Reçeteye Ekleme Formu */}
                                <form onSubmit={handleAddRecipeItem} style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginBottom: '20px', background: 'rgba(255,255,255,0.03)', padding: '12px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.08)' }}>
                                    <select
                                        value={recipeForm.IngredientId}
                                        onChange={e => setRecipeForm({ ...recipeForm, IngredientId: e.target.value })}
                                        style={{ flex: 2, minWidth: '140px', padding: '8px 12px', borderRadius: '6px', background: 'var(--bg-body)', color: 'var(--text-main)', border: '1px solid rgba(255,255,255,0.15)' }}
                                        required
                                    >
                                        <option value="">-- Hammadde Seç --</option>
                                        {ingredients.map(ing => (
                                            <option key={ing.id} value={ing.id}>{ing.name} (Stok: {ing.stock} {ing.unit})</option>
                                        ))}
                                    </select>

                                    <input
                                        type="number"
                                        step="any"
                                        placeholder="Miktar (Örn: 100)"
                                        value={recipeForm.quantity}
                                        onChange={e => setRecipeForm({ ...recipeForm, quantity: e.target.value })}
                                        style={{ flex: 1, minWidth: '100px', padding: '8px 12px', borderRadius: '6px', background: 'var(--bg-body)', color: 'var(--text-main)', border: '1px solid rgba(255,255,255,0.15)' }}
                                        required
                                    />

                                    <select
                                        value={recipeForm.unit}
                                        onChange={e => setRecipeForm({ ...recipeForm, unit: e.target.value })}
                                        style={{ flex: 1, minWidth: '80px', padding: '8px 12px', borderRadius: '6px', background: 'var(--bg-body)', color: 'var(--text-main)', border: '1px solid rgba(255,255,255,0.15)' }}
                                    >
                                        <option value="g">Gram (g)</option>
                                        <option value="kg">Kilogram (kg)</option>
                                        <option value="ml">Milisaniye / ml</option>
                                        <option value="litre">Litre (l)</option>
                                        <option value="piece">Adet</option>
                                    </select>

                                    <button
                                        type="submit"
                                        style={{ padding: '8px 16px', background: 'linear-gradient(135deg, #10b981, #059669)', color: 'white', border: 'none', borderRadius: '6px', fontWeight: 700, cursor: 'pointer' }}
                                    >
                                        + Reçeteye Ekle
                                    </button>
                                </form>

                                {/* Mevcut Reçete Listesi */}
                                {loadingRecipe ? (
                                    <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text-muted)' }}>Reçete yükleniyor...</div>
                                ) : recipeItems.length === 0 ? (
                                    <div style={{ padding: '30px', textAlign: 'center', color: 'var(--text-muted)', border: '1px dashed rgba(255,255,255,0.1)', borderRadius: '10px' }}>
                                        Bu ürün için henüz reçete maddesi eklenmemiş. Yukarıdaki formdan hammadde ekleyebilirsiniz.
                                    </div>
                                ) : (
                                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px' }}>
                                        <thead>
                                            <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', color: 'var(--text-muted)', textAlign: 'left' }}>
                                                <th style={{ padding: '10px' }}>Hammadde</th>
                                                <th style={{ padding: '10px' }}>Reçetedeki Kullanım Miktarı</th>
                                                <th style={{ padding: '10px', textAlign: 'right' }}>İşlem</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {recipeItems.map(item => (
                                                <tr key={item.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                                                    <td style={{ padding: '10px', fontWeight: 700 }}>{item.Ingredient?.name || 'Hammadde'}</td>
                                                    <td style={{ padding: '10px', fontSize: '15px', color: '#f2ca50', fontWeight: 700 }}>
                                                        1 Porsiyon = {item.quantity} {item.unit}
                                                    </td>
                                                    <td style={{ padding: '10px', textAlign: 'right' }}>
                                                        <button
                                                            onClick={() => handleDeleteRecipeItem(item.IngredientId)}
                                                            style={{ background: 'rgba(239,68,68,0.15)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', cursor: 'pointer' }}
                                                        >
                                                            Çıkar
                                                        </button>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </>
                        ) : (
                            <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>Lütfen reçetesini düzenlemek istediğiniz bir ürün seçin.</div>
                        )}
                    </div>
                </div>
            )}

            {/* HAMMADDE EKLE / DÜZENLE MODAL */}
            {ingModalOpen && (
                <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
                    <div className="glass-panel" style={{ width: '100%', maxWidth: '480px', padding: '24px', background: 'var(--bg-card)', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.15)' }}>
                        <h3 style={{ margin: '0 0 16px', color: '#f2ca50', fontSize: '18px' }}>
                            {editingIng ? '✏️ Hammadde Düzenle' : '➕ Yeni Hammadde Ekle'}
                        </h3>
                        <form onSubmit={handleSaveIngredient} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Hammadde Adı</label>
                                <input
                                    type="text"
                                    placeholder="Örn: Dana Eti, Un, Şeker, Süt"
                                    value={editingIng ? editingIng.name : ingForm.name}
                                    onChange={e => editingIng ? setEditingIng({ ...editingIng, name: e.target.value }) : setIngForm({ ...ingForm, name: e.target.value })}
                                    style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'var(--bg-body)', color: 'var(--text-main)', boxSizing: 'border-box' }}
                                    required
                                />
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Mevcut Stok Miktarı</label>
                                    <input
                                        type="number"
                                        step="any"
                                        placeholder="Örn: 100"
                                        value={editingIng ? editingIng.stock : ingForm.stock}
                                        onChange={e => editingIng ? setEditingIng({ ...editingIng, stock: e.target.value }) : setIngForm({ ...ingForm, stock: e.target.value })}
                                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'var(--bg-body)', color: 'var(--text-main)', boxSizing: 'border-box' }}
                                        required
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Stok Ölçü Birimi</label>
                                    <select
                                        value={editingIng ? editingIng.unit : ingForm.unit}
                                        onChange={e => editingIng ? setEditingIng({ ...editingIng, unit: e.target.value }) : setIngForm({ ...ingForm, unit: e.target.value })}
                                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'var(--bg-body)', color: 'var(--text-main)', boxSizing: 'border-box' }}
                                    >
                                        <option value="kg">Kilogram (kg)</option>
                                        <option value="g">Gram (g)</option>
                                        <option value="litre">Litre (l)</option>
                                        <option value="ml">Milisaniye / ml</option>
                                        <option value="piece">Adet</option>
                                    </select>
                                </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Kritik Stok Uyarısı Eşiği</label>
                                    <input
                                        type="number"
                                        step="any"
                                        placeholder="Örn: 10 (10 kg kalırsa uyar)"
                                        value={editingIng ? editingIng.minStock : ingForm.minStock}
                                        onChange={e => editingIng ? setEditingIng({ ...editingIng, minStock: e.target.value }) : setIngForm({ ...ingForm, minStock: e.target.value })}
                                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'var(--bg-body)', color: 'var(--text-main)', boxSizing: 'border-box' }}
                                    />
                                </div>
                                <div>
                                    <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Birim Alış Maliyeti (TL)</label>
                                    <input
                                        type="number"
                                        step="any"
                                        placeholder="Örn: 350"
                                        value={editingIng ? editingIng.costPerUnit : ingForm.costPerUnit}
                                        onChange={e => editingIng ? setEditingIng({ ...editingIng, costPerUnit: e.target.value }) : setIngForm({ ...ingForm, costPerUnit: e.target.value })}
                                        style={{ width: '100%', padding: '10px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'var(--bg-body)', color: 'var(--text-main)', boxSizing: 'border-box' }}
                                    />
                                </div>
                            </div>

                            <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                                <button type="submit" style={{ flex: 1, padding: '10px', background: 'linear-gradient(135deg, #f2ca50, #d97706)', color: '#1a1a1a', border: 'none', borderRadius: '8px', fontWeight: 700, cursor: 'pointer' }}>
                                    Kaydet
                                </button>
                                <button type="button" onClick={() => { setIngModalOpen(false); setEditingIng(null); }} style={{ padding: '10px 20px', background: 'transparent', color: 'var(--text-muted)', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px', cursor: 'pointer' }}>
                                    İptal
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}

// ─── ROOT ŞİFRE SIFIRLAMA EKRANI ────────────────────────────────────────────
function RootPasswordReset({ onLogout, isDark }) {
    const [users, setUsers] = React.useState([]);
    const [loading, setLoading] = React.useState(true);
    const [targetUser, setTargetUser] = React.useState(null);
    const [newPass, setNewPass] = React.useState('');
    const [newPass2, setNewPass2] = React.useState('');
    const [message, setMessage] = React.useState(null);
    const [saving, setSaving] = React.useState(false);

    React.useEffect(() => {
        fetch('/api/users', {
            headers: { 'Authorization': `Bearer ${localStorage.getItem('token')}` }
        })
            .then(r => r.json())
            .then(d => { setUsers(Array.isArray(d) ? d : []); setLoading(false); })
            .catch(() => setLoading(false));
    }, []);

    const handleSave = async (e) => {
        e.preventDefault();
        if (!targetUser) return;
        if (newPass.length < 3) { setMessage({ text: 'Şifre en az 3 karakter olmalı.', type: 'error' }); return; }
        if (newPass !== newPass2) { setMessage({ text: 'Şifreler eşleşmiyor.', type: 'error' }); return; }
        setSaving(true);
        try {
            const res = await fetch(`/api/users/${targetUser.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${localStorage.getItem('token')}` },
                body: JSON.stringify({ password: newPass, username: targetUser.username, role: targetUser.role })
            });
            const data = await res.json();
            if (data.id) {
                setMessage({ text: `✅ "${targetUser.username}" kullanıcısının şifresi güncellendi.`, type: 'success' });
                setTargetUser(null); setNewPass(''); setNewPass2('');
            } else {
                setMessage({ text: data.error || 'Bir hata oluştu.', type: 'error' });
            }
        } catch { setMessage({ text: 'Sunucu hatası.', type: 'error' }); }
        setSaving(false);
    };

    const roleLabel = (role) => ({ admin: '🔑 Admin', cashier: '🧾 Kasiyer', waiter: '🍽️ Garson', kitchen: '👨‍🍳 Mutfak', courier: '🛵 Kurye' }[role] || role);
    const bg = isDark ? '#1a1a1a' : '#f5f5f5';
    const card = isDark ? '#2a2a2a' : '#ffffff';
    const border = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.1)';
    const textColor = isDark ? '#e0e0e0' : '#111111';
    const muted = isDark ? '#888' : '#666';

    return (
        <div className="safe-area-page" style={{ minHeight: '100vh', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
            <div style={{ width: '100%', maxWidth: '640px' }}>
                <div style={{ textAlign: 'center', marginBottom: '32px' }}>
                    <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: 'linear-gradient(135deg, #f2ca50, #d97706)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '36px', margin: '0 auto 16px', boxShadow: '0 8px 32px rgba(242,202,80,0.3)' }}>🔐</div>
                    <h1 style={{ fontSize: '26px', fontWeight: 800, color: '#f2ca50', margin: '0 0 6px' }}>Root — Şifre Sıfırlama</h1>
                    <p style={{ color: muted, fontSize: '14px', margin: 0 }}>Kullanıcıların şifrelerini buradan sıfırlayabilirsiniz.</p>
                </div>
                <div style={{ background: card, borderRadius: '16px', border: `1px solid ${border}`, overflow: 'hidden', marginBottom: '24px', boxShadow: isDark ? '0 8px 32px rgba(0,0,0,0.4)' : '0 8px 32px rgba(0,0,0,0.08)' }}>
                    <div style={{ padding: '16px 20px', borderBottom: `1px solid ${border}` }}>
                        <span style={{ color: '#f2ca50', fontWeight: 700, fontSize: '15px' }}>👤 Kullanıcılar</span>
                    </div>
                    {loading ? (
                        <div style={{ padding: '32px', textAlign: 'center', color: muted }}>Yükleniyor...</div>
                    ) : users.length === 0 ? (
                        <div style={{ padding: '32px', textAlign: 'center', color: muted }}>Kullanıcı bulunamadı.</div>
                    ) : (
                        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                            {users.map((u, i) => (
                                <li key={u.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px', borderBottom: i < users.length - 1 ? `1px solid ${border}` : 'none', background: targetUser?.id === u.id ? (isDark ? 'rgba(242,202,80,0.08)' : 'rgba(242,202,80,0.06)') : 'transparent', transition: 'background 0.2s' }}>
                                    <div>
                                        <div style={{ fontWeight: 700, color: textColor, fontSize: '15px' }}>{u.username}</div>
                                        <div style={{ color: muted, fontSize: '12px', marginTop: '2px' }}>{roleLabel(u.role)}</div>
                                    </div>
                                    <button onClick={() => { setTargetUser(u); setNewPass(''); setNewPass2(''); setMessage(null); }} style={{ background: targetUser?.id === u.id ? '#f2ca50' : (isDark ? 'rgba(242,202,80,0.15)' : 'rgba(242,202,80,0.2)'), color: targetUser?.id === u.id ? '#1a1a1a' : '#f2ca50', border: '1px solid rgba(242,202,80,0.4)', borderRadius: '8px', padding: '7px 16px', fontSize: '13px', fontWeight: 600, cursor: 'pointer', transition: 'all 0.2s' }}>
                                        {targetUser?.id === u.id ? '✏️ Seçildi' : 'Şifre Değiştir'}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                {targetUser && (
                    <div style={{ background: card, borderRadius: '16px', border: `1px solid ${border}`, padding: '24px', marginBottom: '16px', boxShadow: isDark ? '0 8px 32px rgba(0,0,0,0.4)' : '0 8px 32px rgba(0,0,0,0.08)' }}>
                        <h3 style={{ margin: '0 0 20px', fontSize: '16px' }}>🔑 <span style={{ color: '#f2ca50' }}>{targetUser.username}</span> <span style={{ color: textColor }}>için yeni şifre</span></h3>
                        <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: muted, marginBottom: '6px', textTransform: 'uppercase' }}>Yeni Şifre</label>
                                <input type="password" value={newPass} onChange={e => setNewPass(e.target.value)} placeholder="Yeni şifre girin..." autoFocus style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: `1px solid ${border}`, background: isDark ? '#1a1a1a' : '#f9f9f9', color: textColor, fontSize: '14px', boxSizing: 'border-box', outline: 'none' }} />
                            </div>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: muted, marginBottom: '6px', textTransform: 'uppercase' }}>Şifre Tekrar</label>
                                <input type="password" value={newPass2} onChange={e => setNewPass2(e.target.value)} placeholder="Şifreyi tekrar girin..." style={{ width: '100%', padding: '10px 14px', borderRadius: '8px', border: `1px solid ${border}`, background: isDark ? '#1a1a1a' : '#f9f9f9', color: textColor, fontSize: '14px', boxSizing: 'border-box', outline: 'none' }} />
                            </div>
                            {message && (
                                <div style={{ padding: '10px 14px', borderRadius: '8px', background: message.type === 'success' ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)', color: message.type === 'success' ? '#10b981' : '#ef4444', fontSize: '13px', fontWeight: 600 }}>{message.text}</div>
                            )}
                            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
                                <button type="submit" disabled={saving} style={{ flex: 1, background: 'linear-gradient(135deg, #f2ca50, #d97706)', color: '#1a1a1a', border: 'none', borderRadius: '10px', padding: '11px', fontWeight: 700, fontSize: '14px', cursor: 'pointer' }}>{saving ? 'Kaydediliyor...' : '💾 Şifreyi Güncelle'}</button>
                                <button type="button" onClick={() => { setTargetUser(null); setMessage(null); }} style={{ padding: '11px 20px', borderRadius: '10px', border: `1px solid ${border}`, background: 'transparent', color: muted, cursor: 'pointer', fontSize: '14px' }}>İptal</button>
                            </div>
                        </form>
                    </div>
                )}
                <button onClick={onLogout} style={{ width: '100%', padding: '12px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.3)', fontWeight: 700, fontSize: '14px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                    🚪 Çıkış Yap
                </button>
            </div>
        </div>
    );
}
