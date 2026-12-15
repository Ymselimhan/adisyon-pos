import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useSettings } from '../contexts/SettingsContext';
import QRCodeModal from './QRCodeModal';
import LanguageSelector from './LanguageSelector';

export default function DashboardHeader({ title, children, extraActionBeforeLogout, hideDefaultActions = false, onLogoClick, leftActions }) {
    const navigate = useNavigate();
    const { theme, toggleTheme } = useTheme();
    const { t } = useLanguage();
    const { shopLogo, showLoginQR } = useSettings();
    const [isQRModalOpen, setIsQRModalOpen] = useState(false);

    
    return (
        <header className="dashboard-header">
            <div className="dashboard-header__brand" 
                onClick={() => {
                    if (onLogoClick) {
                        onLogoClick();
                    } else {
                        const basePath = `/${window.location.pathname.split('/')[1] || ''}`;
                        navigate(basePath);
                    }
                }}
                style={{ cursor: 'pointer' }}
                title="Ana Sayfaya Dön"
            >
                <img
                    className="dashboard-header__logo"
                    src={shopLogo}
                    alt="Logo"
                    onError={(e) => {
                        e.target.style.display = 'none';
                    }}
                />
                <h1 className="dashboard-header__title">{title}</h1>
            </div>

            {leftActions && (
                <div className="dashboard-header__left-actions" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}>
                    {leftActions}
                </div>
            )}

            <div className="dashboard-header__actions">
                {children}

                {!hideDefaultActions && (
                    <>
                        {showLoginQR && (
                            <button
                                onClick={() => setIsQRModalOpen(true)}
                                className="toggle-btn dashboard-header__icon-btn"
                                title={t('qrCode')}
                                style={{ fontSize: '1.2rem' }}
                            >
                                📱
                            </button>
                        )}

                        <button
                            onClick={toggleTheme}
                            className="toggle-btn dashboard-header__icon-btn"
                            title="Tema Degistir"
                        >
                            {theme === 'dark' ? '☀️' : '🌙'}
                        </button>

                        <LanguageSelector />

                        {extraActionBeforeLogout}

                        <button
                            onClick={() => {
                                localStorage.removeItem('currentUser');
                                localStorage.removeItem('token');
                                localStorage.removeItem('authToken'); // eski key (uyumluluk)
                                window.location.replace('/');
                            }}
                            className="dashboard-header__logout"
                        >
                            {t('logout')}
                        </button>
                    </>
                )}
            </div>

            <QRCodeModal 
                isOpen={isQRModalOpen} 
                onClose={() => setIsQRModalOpen(false)} 
            />
        </header>
    );
}
