import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';

const ConfirmationModal = ({ isOpen, title, message, onConfirm, onCancel, children, noButtons, singleButton }) => {
    const { t } = useLanguage();

    if (!isOpen) return null;

    return (
        <div 
            className="modal-overlay"
            onClick={onCancel}
            style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.8)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 5000
        }}>
            <div 
                className="modal-content"
                onClick={(e) => e.stopPropagation()}
                style={{
                background: 'var(--bg-card)',
                padding: '2rem',
                borderRadius: '14px',
                width: children ? '560px' : '400px',
                maxWidth: '94%',
                maxHeight: '90vh',
                overflowY: 'auto',
                boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
                border: '1px solid var(--border-color)',
                borderTop: '3px solid var(--accent-color)',
                textAlign: children ? 'left' : 'center'
            }}>
                <h3 style={{ marginBottom: '1rem', color: 'var(--text-primary)', textAlign: 'center' }}>{title}</h3>
                {message && <p style={{ marginBottom: '2rem', color: 'var(--text-muted)', textAlign: 'center' }}>{message}</p>}

                {children}

                {!noButtons && (
                    <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem', marginTop: children ? '1.5rem' : 0 }}>
                        {!singleButton && (
                            <button
                                onClick={onCancel}
                                style={{
                                    padding: '10px 20px',
                                    background: 'transparent',
                                    border: '1px solid var(--danger-color)',
                                    color: 'var(--danger-color)',
                                    borderRadius: '4px',
                                    cursor: 'pointer',
                                    fontWeight: 'bold'
                                }}>
                                {t('cancel')}
                            </button>
                        )}
                        <button
                            onClick={onConfirm}
                            style={{
                                padding: '10px 20px',
                                background: 'var(--accent-color)',
                                border: 'none',
                                color: 'black',
                                borderRadius: '4px',
                                cursor: 'pointer',
                                fontWeight: 'bold'
                            }}>
                            {singleButton ? 'Tamam' : t('confirm')}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default React.memo(ConfirmationModal);
