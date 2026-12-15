import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';

import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { useSettings } from '../contexts/SettingsContext';
import { useSocket } from '../contexts/SocketContext';
import QRCodeModal from '../components/QRCodeModal';
import LanguageSelector from '../components/LanguageSelector';

export default function Login() {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const sessionExpired = searchParams.get('reason') === 'session_expired';
    const returnTo = searchParams.get('from') || null;
    const { t } = useLanguage();
    const { theme, toggleTheme } = useTheme();
    const { shopName, shopLogo, showLoginQR, refreshSettings } = useSettings();
    const { isConnected } = useSocket();
    const [isQRModalOpen, setIsQRModalOpen] = useState(false);
    const [deferredPrompt, setDeferredPrompt] = useState(null);

    useEffect(() => {
        const token = localStorage.getItem('token');
        const userStr = localStorage.getItem('currentUser');
        if (token && userStr && !sessionExpired) {
            try {
                const user = JSON.parse(userStr);
                if (user.role === 'admin' || user.role === 'root') navigate('/admin');
                else if (user.role === 'cashier') navigate('/cashier');
                else if (user.role === 'waiter') navigate('/waiter');
                else if (user.role === 'kitchen') navigate('/kitchen');
                else if (user.role === 'courier') navigate('/courier');
            } catch (e) {}
        }
    }, [navigate, sessionExpired]);

    useEffect(() => {
        const handleBeforeInstallPrompt = (e) => {
            e.preventDefault();
            setDeferredPrompt(e);
        };
        window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
        return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    }, []);

    const handleInstallClick = () => {
        if (deferredPrompt) {
            deferredPrompt.prompt();
            deferredPrompt.userChoice.then((choiceResult) => {
                if (choiceResult.outcome === 'accepted') {
                    console.log('User accepted the install prompt');
                }
                setDeferredPrompt(null);
            });
        } else {
             alert(t('installNotAvailable') || 'Uygulama yükleme şu an kullanılamıyor veya zaten yüklü.');
        }
    };

    const handleLogin = (e) => {
        e.preventDefault();
        setError('');

        fetch(`${window.location.origin}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        })
            .then(res => res.json())
            .then(async data => {
                if (data.success) {
                    localStorage.setItem('currentUser', JSON.stringify(data.user));
                    if (data.token) {
                        localStorage.setItem('token', data.token);
                        window.dispatchEvent(new Event('auth-login'));
                        document.cookie = `auth_token=${data.token}; path=/; max-age=604800; SameSite=Lax`;
                    }

                    if (refreshSettings) await refreshSettings();

                    const isSafeReturn = returnTo &&
                        returnTo.startsWith('/') &&
                        !returnTo.startsWith('//') &&
                        returnTo !== '/login';
                    if (isSafeReturn) { navigate(returnTo); return; }

                    if (data.user.role === 'admin' || data.user.role === 'root') navigate('/admin');
                    else if (data.user.role === 'cashier') navigate('/cashier');
                    else if (data.user.role === 'waiter') navigate('/waiter');
                    else if (data.user.role === 'kitchen') navigate('/kitchen');
                    else if (data.user.role === 'courier') navigate('/courier');
                } else {
                    setError(data.message || t('loginFail'));
                }
            })
            .catch(err => {
                console.error(err);
                setError(t('serverError'));
            });
    };

    const [showPassword, setShowPassword] = useState(false);
    const isDark = theme === 'dark';

    return (
        <div className="safe-area-page" style={{
            height: '100vh',
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: isDark ? '#0a0a0a' : '#f3f4f6',
            position: 'relative',
            fontFamily: "'Inter', sans-serif"
        }}>
            {/* Top right actions */}
            <div style={{ position: 'absolute', top: 'max(20px, env(safe-area-inset-top, 20px))', right: 'max(20px, env(safe-area-inset-right, 20px))', display: 'flex', gap: '10px', zIndex: 1000 }}>
                {showLoginQR && (
                    <button onClick={() => setIsQRModalOpen(true)} className="toggle-btn" title={t('qrCode')} style={{ background: isDark ? '#1a1a1a' : '#fff', border: `1px solid ${isDark ? '#2a2a2a' : '#e5e7eb'}`, color: isDark ? '#fff' : '#000' }}>📱</button>
                )}
                <button onClick={toggleTheme} className="toggle-btn" title={t('changeTheme')} style={{ background: isDark ? '#1a1a1a' : '#fff', border: `1px solid ${isDark ? '#2a2a2a' : '#e5e7eb'}`, color: isDark ? '#fff' : '#000' }}>
                    {theme === 'dark' ? '☀️' : '🌙'}
                </button>
                <div><LanguageSelector /></div>
            </div>

            {/* Install App Button */}
            <button
                onClick={handleInstallClick}
                style={{
                    background: '#002213',
                    border: '1px solid #004526',
                    borderRadius: '8px',
                    padding: '8px 24px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    cursor: 'pointer',
                    color: '#28C76F',
                    fontSize: '0.9rem',
                    fontWeight: '500',
                    marginBottom: '32px',
                    transition: 'all 0.2s',
                    boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)'
                }}
            >
                {shopLogo && (
                    <img src={shopLogo} alt="Logo" style={{ height: '24px', width: '24px', borderRadius: '50%', objectFit: 'cover' }} onError={(e) => e.target.style.display = 'none'} />
                )}
                <span>{shopName} Uygulamasını Yükle</span>
            </button>

            {/* Main Card */}
            <div style={{
                background: isDark ? '#141414' : '#ffffff',
                padding: '40px',
                borderRadius: '16px',
                width: 'calc(100% - 40px)',
                maxWidth: '400px',
                boxShadow: isDark ? '0 8px 32px rgba(0, 0, 0, 0.5)' : '0 8px 32px rgba(0, 0, 0, 0.1)',
                border: `1px solid ${isDark ? '#2a2a2a' : '#e5e7eb'}`,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center'
            }}>
                {/* Logo Area */}
                <div style={{ 
                    background: isDark ? 'linear-gradient(145deg, #1f1f1f, #111111)' : 'linear-gradient(145deg, #ffffff, #f3f4f6)', 
                    padding: '20px', 
                    borderRadius: '16px',
                    marginBottom: '16px',
                    boxShadow: isDark ? '0 4px 16px rgba(0,0,0,0.4)' : '0 4px 16px rgba(0,0,0,0.05)',
                    border: `1px solid ${isDark ? '#2a2a2a' : '#e5e7eb'}`
                }}>
                    <img src={shopLogo} alt="Logo" style={{ height: '60px', objectFit: 'contain' }} onError={(e) => e.target.style.display = 'none'} />
                </div>
                
                <h1 style={{ color: '#d4af37', marginBottom: '8px', fontSize: '1.1rem', fontWeight: '500', textAlign: 'center' }}>{shopName}</h1>
                <p style={{ color: isDark ? '#ffffff' : '#111827', marginBottom: '32px', letterSpacing: '6px', fontSize: '0.85rem', textAlign: 'center' }}>ADİSYON</p>

                {/* Form */}
                <form onSubmit={handleLogin} style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    {sessionExpired && !error && (
                        <div style={{ color: '#d4af37', fontSize: '0.9rem', textAlign: 'center' }}>{t('sessionExpiredMsg')}</div>
                    )}
                    {error && <div style={{ color: '#ef4444', fontSize: '0.9rem', textAlign: 'center' }}>{error}</div>}

                    {/* Username Input */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <label style={{ color: '#9ca3af', fontSize: '0.85rem', paddingLeft: '4px' }}>{t('username') || 'Kullanıcı Adı'}</label>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                            <span className="material-symbols-outlined" style={{ position: 'absolute', left: '16px', color: '#9ca3af', fontSize: '20px' }}>person</span>
                            <input
                                type="text"
                                placeholder="Kullanıcı adınızı girin"
                                value={username}
                                onChange={e => setUsername(e.target.value)}
                                required
                                style={{
                                    width: '100%',
                                    padding: '14px 14px 14px 48px',
                                    borderRadius: '8px',
                                    border: `1px solid ${isDark ? '#2a2a2a' : '#d1d5db'}`,
                                    background: isDark ? '#1a1a1a' : '#f9fafb',
                                    color: isDark ? '#fff' : '#111827',
                                    fontSize: '0.95rem',
                                    outline: 'none'
                                }}
                            />
                        </div>
                    </div>

                    {/* Password Input */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <label style={{ color: '#9ca3af', fontSize: '0.85rem', paddingLeft: '4px' }}>{t('password') || 'Şifre'}</label>
                        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                            <span className="material-symbols-outlined" style={{ position: 'absolute', left: '16px', color: '#9ca3af', fontSize: '20px' }}>lock</span>
                            <input
                                type={showPassword ? "text" : "password"}
                                placeholder="••••••••"
                                value={password}
                                onChange={e => setPassword(e.target.value)}
                                required
                                style={{
                                    width: '100%',
                                    padding: '14px 48px 14px 48px',
                                    borderRadius: '8px',
                                    border: `1px solid ${isDark ? '#2a2a2a' : '#d1d5db'}`,
                                    background: isDark ? '#1a1a1a' : '#f9fafb',
                                    color: isDark ? '#fff' : '#111827',
                                    fontSize: '0.95rem',
                                    outline: 'none',
                                    letterSpacing: password && !showPassword ? '4px' : 'normal'
                                }}
                            />
                            <span 
                                className="material-symbols-outlined" 
                                onClick={() => setShowPassword(!showPassword)}
                                style={{ position: 'absolute', right: '16px', color: '#9ca3af', fontSize: '20px', cursor: 'pointer' }}>
                                {showPassword ? 'visibility_off' : 'visibility'}
                            </span>
                        </div>
                    </div>

                    {/* Submit Button */}
                    <button
                        type="submit"
                        style={{
                            width: '100%',
                            padding: '14px',
                            background: '#d4af37',
                            color: '#000',
                            fontWeight: '600',
                            fontSize: '1rem',
                            borderRadius: '8px',
                            marginTop: '8px',
                            cursor: 'pointer',
                            border: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            transition: 'background 0.2s'
                        }}
                    >
                        {t('login') || 'Giriş Yap'}
                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>login</span>
                    </button>
                </form>

                {/* Footer Links */}
                <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '32px' }}>
                    <span
                        onClick={() => alert('Personel şifrenizi sıfırlamak için işletme yöneticinize (Admin) başvurun. Yönetici şifresini unuttuysanız Root hesabı ile giriş yaparak sıfırlayabilirsiniz.')}
                        style={{ color: '#9ca3af', fontSize: '0.85rem', cursor: 'pointer' }}
                    >
                        Şifremi Unuttum
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <div style={{ width: '6px', height: '6px', borderRadius: '50%', background: isConnected ? '#28c76f' : '#f59e0b' }}></div>
                        <span style={{ color: '#9ca3af', fontSize: '0.85rem' }}>
                            {isConnected ? 'Sistem Çevrimiçi' : 'Bağlantı Bekleniyor'}
                        </span>
                    </div>
                </div>

                {import.meta.env.DEV && (
                    <div style={{ marginTop: '2rem', paddingTop: '1rem', borderTop: '1px solid #2a2a2a', fontSize: '0.8rem', color: '#6b7280', width: '100%', textAlign: 'center' }}>
                        Geliştirici: admin/123, kasiyer/123, garson/123, mutfak/123
                    </div>
                )}
            </div>



            <QRCodeModal 
                isOpen={isQRModalOpen} 
                onClose={() => setIsQRModalOpen(false)} 
            />
        </div>
    );
}
