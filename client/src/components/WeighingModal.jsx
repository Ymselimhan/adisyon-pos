import React, { useState, useEffect } from 'react';
import { useSocket } from '../contexts/SocketContext';

const WeighingModal = ({ isOpen, onClose, onConfirm, product }) => {
    const [weight, setWeight] = useState(0.000);
    const [manualInput, setManualInput] = useState('');
    const [stable, setStable] = useState(false);
    const [manualMode, setManualMode] = useState(false);
    const { socket } = useSocket();

    useEffect(() => {
        if (isOpen && socket) {
            const handleScaleReading = (data) => {
                // Pi 5'ten gelen canlı ağırlık verisi: { weight, unit, stable }
                if (!manualMode) {
                    setWeight(parseFloat(data.weight));
                    setStable(data.stable);
                }
            };

            const handleScaleStatus = (data) => {
                console.log('Terazi Durumu:', data.status);
            };

            socket.on('scale-reading', handleScaleReading);
            socket.on('scale-status', handleScaleStatus);

            return () => {
                socket.off('scale-reading', handleScaleReading);
                socket.off('scale-status', handleScaleStatus);
            };
        } else if (!isOpen) {
            // Kapandığında değerleri sıfırla
            setWeight(0.000);
            setManualInput('');
            setStable(false);
            setManualMode(false);
        }
    }, [isOpen, manualMode, socket]);

    const handleConfirm = () => {
        if (weight > 0) {
            onConfirm(weight);
            onClose();
        } else {
            alert('Lütfen geçerli bir ağırlık girin.');
        }
    };

    if (!isOpen) return null;

    return (
        <div 
            onClick={onClose}
            style={{
                position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
                background: 'var(--bg-overlay)',
                zIndex: 9999,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                backdropFilter: 'blur(5px)'
            }}
        >
            <div 
                onClick={(e) => e.stopPropagation()}
                style={{
                    background: 'var(--bg-card)',
                    width: '450px',
                    maxWidth: '90%',
                    borderRadius: '16px',
                    padding: '2rem',
                    boxShadow: '0 20px 50px rgba(0,0,0,0.5)',
                    textAlign: 'center',
                    border: '1px solid var(--border-color)',
                    position: 'relative'
                }}
            >
                <button
                    onClick={onClose}
                    style={{
                        position: 'absolute', top: '15px', right: '15px',
                        background: 'transparent', border: 'none',
                        color: 'var(--text-muted)', fontSize: '1.5rem', cursor: 'pointer'
                    }}
                >
                    &times;
                </button>

                <h2 style={{ color: 'var(--text-primary)', marginBottom: '0.5rem', fontSize: '1.5rem' }}>⚖️ Tartım İşlemi (Local)</h2>
                <p style={{ color: 'var(--primary-color)', fontSize: '1.2rem', fontWeight: 'bold', marginBottom: '1.5rem' }}>
                    {product?.name}
                </p>

                <div style={{
                    background: 'var(--bg-input)',
                    borderRadius: '12px',
                    padding: '2rem',
                    marginBottom: '1.5rem',
                    border: '2px solid var(--border-color)',
                    position: 'relative',
                    transition: 'all 0.3s ease'
                }}>
                    <div style={{
                        fontSize: manualMode ? '3.2rem' : '4.5rem',
                        fontWeight: '800',
                        color: stable ? 'var(--success-color)' : (manualMode ? 'var(--text-primary)' : 'var(--warning-color)'),
                        fontFamily: 'monospace',
                        lineHeight: 1,
                        textShadow: stable ? '0 0 20px rgba(76, 175, 80, 0.3)' : 'none'
                    }}>
                        {manualMode ? (manualInput || '0.000') : weight.toFixed(3)}
                    </div>
                    <div style={{ fontSize: '1.5rem', color: 'var(--text-muted)', marginTop: '5px', fontWeight: 'bold' }}>kg</div>

                    {!manualMode && (
                        <div style={{
                            marginTop: '1rem',
                            display: 'inline-block',
                            padding: '4px 12px',
                            borderRadius: '20px',
                            background: stable ? 'var(--success-bg)' : 'var(--warning-bg)',
                            color: stable ? 'var(--success-color)' : 'var(--warning-color)',
                            fontWeight: 'bold',
                            fontSize: '0.9rem'
                        }}>
                            {stable ? '✅ SABİT' : '⏳ TARTILIYOR...'}
                        </div>
                    )}
                </div>

                {manualMode ? (
                    <div style={{ marginBottom: '1.2rem', textAlign: 'left' }}>
                        {/* Hızlı Gramaj Butonları */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '8px', marginBottom: '10px' }}>
                            {[
                                { label: '250g', val: '0.25' },
                                { label: '500g', val: '0.5' },
                                { label: '750g', val: '0.75' },
                                { label: '1 KG', val: '1' }
                            ].map(item => (
                                <button
                                    key={item.label}
                                    type="button"
                                    onClick={() => {
                                        setManualInput(item.val);
                                        setWeight(parseFloat(item.val));
                                    }}
                                    style={{
                                        padding: '8px 4px', borderRadius: '8px', border: '1px solid var(--border-color)',
                                        background: 'var(--bg-secondary)', color: 'var(--accent-color)', fontWeight: 'bold', cursor: 'pointer'
                                    }}
                                >
                                    {item.label}
                                </button>
                            ))}
                        </div>

                        {/* Sanal Numpad */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '8px' }}>
                            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '⌫'].map(k => (
                                <button
                                    key={k}
                                    type="button"
                                    onClick={() => {
                                        setManualInput(prev => {
                                            let next = prev;
                                            if (k === '⌫') {
                                                next = prev.slice(0, -1);
                                            } else if (k === '.') {
                                                next = prev.includes('.') ? prev : (prev ? prev + '.' : '0.');
                                            } else {
                                                next = prev === '0' ? k : prev + k;
                                            }
                                            setWeight(parseFloat(next) || 0);
                                            return next;
                                        });
                                    }}
                                    style={{
                                        height: '46px', borderRadius: '8px', fontSize: '1.25rem', fontWeight: 'bold',
                                        border: '1px solid var(--border-color)', background: 'var(--bg-secondary)',
                                        color: 'var(--text-primary)', cursor: 'pointer'
                                    }}
                                >
                                    {k}
                                </button>
                            ))}
                        </div>

                        <button
                            onClick={() => { setManualMode(false); setManualInput(''); }}
                            style={{
                                marginTop: '4px',
                                background: 'transparent',
                                border: 'none',
                                color: 'var(--text-muted)',
                                cursor: 'pointer',
                                textDecoration: 'underline',
                                fontSize: '0.9rem'
                            }}
                        >
                            Otomatik Tartıma Dön
                        </button>
                    </div>
                ) : (
                    <button
                        onClick={() => { setManualMode(true); setManualInput(weight > 0 ? String(weight) : ''); }}
                        style={{
                            background: 'transparent',
                            border: '1px dashed var(--text-muted)',
                            color: 'var(--text-muted)',
                            padding: '8px 16px',
                            borderRadius: '6px',
                            marginBottom: '1.5rem',
                            cursor: 'pointer',
                            fontSize: '0.9rem'
                        }}
                    >
                        🔢 Elle Giriş Yap (Numpad)
                    </button>
                )}

                <div style={{ display: 'flex', gap: '1rem' }}>
                    <button
                        onClick={onClose}
                        style={{
                            flex: 1,
                            padding: '14px',
                            borderRadius: '8px',
                            border: '1px solid var(--danger-color)',
                            background: 'transparent',
                            color: 'var(--danger-color)',
                            fontWeight: 'bold',
                            fontSize: '1rem',
                            cursor: 'pointer',
                            transition: 'all 0.2s'
                        }}
                    >
                        İPTAL
                    </button>
                    <button
                        onClick={handleConfirm}
                        disabled={weight <= 0}
                        style={{
                            flex: 2,
                            padding: '14px',
                            borderRadius: '8px',
                            border: 'none',
                            background: weight > 0 ? 'var(--success-color)' : 'var(--bg-secondary)',
                            color: weight > 0 ? 'white' : 'var(--text-muted)',
                            fontWeight: 'bold',
                            fontSize: '1rem',
                            cursor: weight > 0 ? 'pointer' : 'not-allowed',
                            boxShadow: weight > 0 ? 'var(--shadow-md)' : 'none',
                            transition: 'all 0.2s'
                        }}
                    >
                        ONAYLA
                    </button>
                </div>
            </div>
        </div>
    );
};

export default React.memo(WeighingModal);
