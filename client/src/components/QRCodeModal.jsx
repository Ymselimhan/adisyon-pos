import React from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { useLanguage } from '../contexts/LanguageContext';

const QRCodeModal = ({ isOpen, onClose }) => {
    const { t } = useLanguage();
    
    if (!isOpen) return null;

    const currentUrl = window.location.origin;

    return (
        <div style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 3000,
            backdropFilter: 'blur(5px)'
        }} onClick={onClose}>
            <div style={{
                background: 'var(--bg-card)',
                padding: '2.5rem',
                borderRadius: '24px',
                width: '450px',
                maxWidth: '92%',
                boxShadow: '0 20px 40px rgba(0,0,0,0.4)',
                border: '1px solid var(--border-color)',
                textAlign: 'center',
                position: 'relative'
            }} onClick={e => e.stopPropagation()}>
                <button 
                    onClick={onClose}
                    style={{
                        position: 'absolute',
                        top: '15px',
                        right: '15px',
                        background: 'transparent',
                        border: 'none',
                        color: 'var(--text-secondary)',
                        fontSize: '1.5rem',
                        cursor: 'pointer',
                        padding: '5px'
                    }}
                >
                    ✕
                </button>

                <h2 style={{ marginBottom: '0.5rem', color: 'var(--accent-color)' }}>{t('qrCode')}</h2>
                <p style={{ marginBottom: '2rem', color: 'var(--text-muted)', fontSize: '0.95rem' }}>{t('scanToAccess')}</p>

                <div style={{
                    background: 'white',
                    padding: '20px',
                    borderRadius: '16px',
                    display: 'inline-block',
                    marginBottom: '1.5rem',
                    boxShadow: '0 8px 16px rgba(0,0,0,0.2)'
                }}>
                    <QRCodeCanvas 
                        value={currentUrl} 
                        size={256}
                        level={"H"}
                        includeMargin={false}
                    />
                </div>

                <div style={{
                    marginTop: '1rem',
                    padding: '12px',
                    background: 'var(--bg-secondary)',
                    borderRadius: '12px',
                    border: '1px solid var(--border-color)',
                    wordBreak: 'break-all'
                }}>
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '4px' }}>{t('currentAddress')}</p>
                    <p style={{ fontWeight: 'bold', color: 'var(--text-primary)', fontSize: '1.1rem' }}>{currentUrl}</p>
                </div>

                <button
                    onClick={onClose}
                    style={{
                        marginTop: '2rem',
                        padding: '12px 30px',
                        background: 'var(--accent-color)',
                        color: 'black',
                        border: 'none',
                        borderRadius: '12px',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        fontSize: '1rem',
                        width: '100%',
                        boxShadow: 'var(--shadow-md)'
                    }}
                >
                    {t('close')}
                </button>
            </div>
        </div>
    );
};

export default React.memo(QRCodeModal);
