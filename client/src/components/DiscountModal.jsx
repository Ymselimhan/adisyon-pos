import React, { useState, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';

const DiscountModal = ({ isOpen, onClose, onConfirm, initialValue, maxAmount, setConfirmModal }) => {
    const [amount, setAmount] = useState('0');
    const [mode, setMode] = useState('fixed'); // 'fixed' or 'percent'
    const { t } = useLanguage();

    useEffect(() => {
        if (isOpen) {
            setAmount(String(initialValue || 0));
            setMode('fixed'); // Always start with fixed for consistency
        }
    }, [isOpen, initialValue]);

    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (event) => {
            const { key } = event;
            if (/\d/.test(key)) {
                event.preventDefault();
                inputDigit(key);
            } else if (key === '.' || key === ',') {
                event.preventDefault();
                inputDot();
            } else if (key === 'Backspace') {
                event.preventDefault();
                backspace();
            } else if (key === 'Escape') {
                event.preventDefault();
                onClose();
            } else if (key === 'Enter') {
                event.preventDefault();
                handleConfirm();
            } else if (key === '%') {
                event.preventDefault();
                setMode('percent');
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, amount, mode]);

    if (!isOpen) return null;

    const inputDigit = (digit) => {
        setAmount(prev => {
            const newVal = prev === '0' ? String(digit) : prev + digit;
            // Limit percentage to 100
            if (mode === 'percent' && parseFloat(newVal) > 100) return prev;
            return newVal;
        });
    };

    const inputDot = () => {
        if (!amount.includes('.')) {
            setAmount(prev => prev + '.');
        }
    };

    const backspace = () => {
        setAmount(prev => {
            if (prev.length <= 1) return '0';
            return prev.slice(0, -1);
        });
    };

    const clear = () => setAmount('0');

    const handleConfirm = () => {
        let num = parseFloat(amount);
        if (isNaN(num) || num < 0) {
            if (setConfirmModal) {
                setConfirmModal({
                    isOpen: true,
                    title: t('error'),
                    message: t('invalidAmount'),
                    onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                    singleButton: true
                });
            } else {
                alert(t('invalidAmount'));
            }
            return;
        }

        let finalDiscount = num;
        if (mode === 'percent') {
            finalDiscount = (num * maxAmount) / 100;
        }

        if (finalDiscount > maxAmount) {
            if (setConfirmModal) {
                setConfirmModal({
                    isOpen: true,
                    title: t('error'),
                    message: t('discountTooLarge'),
                    onConfirm: () => setConfirmModal(prev => ({ ...prev, isOpen: false })),
                    singleButton: true
                });
            } else {
                alert(t('discountTooLarge'));
            }
            return;
        }
        
        onConfirm(finalDiscount);
    };

    return (
        <div 
            onClick={onClose}
            style={{
                position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 4000,
                backdropFilter: 'blur(5px)'
            }}
        >
            <div 
                onClick={e => e.stopPropagation()}
                style={{
                    background: 'var(--bg-card)', padding: '24px', borderRadius: '16px', width: '340px',
                    boxShadow: '0 10px 25px rgba(0,0,0,0.5)', border: '1px solid var(--border-color)'
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '15px', alignItems: 'center' }}>
                    <h3 style={{ margin: 0, fontSize: '1.2rem', color: 'var(--text-main)' }}>İskonto Uygula</h3>
                    <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-muted)' }}>&times;</button>
                </div>

                {/* MOD SECIMI */}
                <div style={{ display: 'flex', gap: '8px', marginBottom: '15px' }}>
                    <button
                        onClick={() => setMode('fixed')}
                        style={{
                            flex: 1, padding: '10px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                            background: mode === 'fixed' ? 'var(--accent-color)' : 'var(--bg-secondary)',
                            color: mode === 'fixed' ? 'black' : 'var(--text-main)', fontWeight: 'bold'
                        }}
                    >TL İndirim</button>
                    <button
                        onClick={() => setMode('percent')}
                        style={{
                            flex: 1, padding: '10px', borderRadius: '8px', border: 'none', cursor: 'pointer',
                            background: mode === 'percent' ? 'var(--accent-color)' : 'var(--bg-secondary)',
                            color: mode === 'percent' ? 'black' : 'var(--text-main)', fontWeight: 'bold'
                        }}
                    >% İndirim</button>
                </div>

                <div style={{
                    background: 'var(--bg-primary)', color: 'var(--accent-color)',
                    padding: '20px', borderRadius: '12px', textAlign: 'right', fontSize: '2.5rem',
                    marginBottom: '20px', border: '2px solid var(--accent-color)', fontWeight: 'bold',
                    boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.2)', position: 'relative'
                }}>
                    {amount} <span style={{ fontSize: '1.2rem', color: 'var(--text-muted)' }}>{mode === 'fixed' ? 'TL' : '%'}</span>
                    {mode === 'percent' && (
                        <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)', fontWeight: 'normal', marginTop: '5px' }}>
                            = {((parseFloat(amount) || 0) * maxAmount / 100).toFixed(2)} TL
                        </div>
                    )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px' }}>
                    {[7, 8, 9, 4, 5, 6, 1, 2, 3].map(num => (
                        <button key={num} onClick={() => inputDigit(num)} style={btnStyle()}>{num}</button>
                    ))}
                    <button onClick={clear} style={btnStyle('danger')}>C</button>
                    <button onClick={() => inputDigit(0)} style={btnStyle()}>0</button>
                    <button onClick={inputDot} style={btnStyle()}>.</button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '20px' }}>
                    <button onClick={onClose} style={{ ...btnStyle(), background: 'var(--bg-secondary)', color: 'var(--text-main)' }}>İptal</button>
                    <button onClick={handleConfirm} style={{ ...btnStyle(), background: 'var(--accent-color)', color: 'black' }}>Tamam</button>
                </div>
            </div>
        </div>
    );
}

const btnStyle = (type = 'default') => {
    let bg = 'var(--bg-secondary)';
    let color = 'var(--text-main)';

    if (type === 'danger') {
        bg = 'var(--danger-color)';
        color = 'white';
    }

    return {
        padding: '16px',
        fontSize: '1.2rem',
        border: 'none',
        borderRadius: '8px',
        cursor: 'pointer',
        background: bg,
        color: color,
        fontWeight: 'bold',
        transition: 'transform 0.1s',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    };
};

export default React.memo(DiscountModal);
