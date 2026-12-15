import React, { useState, useEffect, useRef } from 'react';

export default function ActionSuccessOverlay() {
    const [activeItem, setActiveItem] = useState(null);
    const timerRef = useRef(null);

    useEffect(() => {
        const handleEvent = (e) => {
            const detail = e.detail || {};
            if (timerRef.current) clearTimeout(timerRef.current);
            setActiveItem(detail);
            timerRef.current = setTimeout(() => {
                setActiveItem(null);
            }, detail.duration || 850);
        };

        window.addEventListener('pos-success-feedback', handleEvent);
        return () => {
            window.removeEventListener('pos-success-feedback', handleEvent);
            if (timerRef.current) clearTimeout(timerRef.current);
        };
    }, []);

    if (!activeItem) return null;

    return (
        <div
            onClick={() => {
                if (timerRef.current) clearTimeout(timerRef.current);
                setActiveItem(null);
            }}
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 99999,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'radial-gradient(circle at center, rgba(16, 185, 129, 0.22) 0%, rgba(0, 0, 0, 0.68) 100%)',
                backdropFilter: 'blur(4px)',
                WebkitBackdropFilter: 'blur(4px)',
                animation: 'posSuccessBackdrop 0.85s ease forwards',
                cursor: 'pointer',
                userSelect: 'none'
            }}
        >
            <div
                key={activeItem.id}
                style={{
                    background: 'linear-gradient(145deg, rgba(22, 30, 26, 0.96), rgba(14, 19, 17, 0.98))',
                    border: '2px solid rgba(78, 222, 163, 0.55)',
                    boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65), 0 0 45px rgba(16, 185, 129, 0.35)',
                    borderRadius: '28px',
                    padding: '32px 44px',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '14px',
                    minWidth: '290px',
                    maxWidth: '90vw',
                    textAlign: 'center',
                    animation: 'posSuccessPop 0.85s cubic-bezier(0.22, 1, 0.36, 1) forwards'
                }}
            >
                {/* Yeşil Onay Halkası & Çizilen Tik */}
                <div style={{
                    position: 'relative',
                    width: '88px',
                    height: '88px',
                    borderRadius: '50%',
                    background: 'linear-gradient(135deg, #10b981, #059669)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 0 0 10px rgba(16, 185, 129, 0.18), 0 10px 28px rgba(16, 185, 129, 0.45)',
                    animation: 'posSuccessRing 0.6s cubic-bezier(0.34, 1.56, 0.64, 1) both'
                }}>
                    <svg width="48" height="48" viewBox="0 0 52 52" fill="none">
                        <path
                            d="M14 27L22.5 35.5L38.5 17.5"
                            stroke="#ffffff"
                            strokeWidth="5.5"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{
                                strokeDasharray: 50,
                                strokeDashoffset: 0,
                                animation: 'posCheckDraw 0.38s cubic-bezier(0.65, 0, 0.45, 1) 0.08s both'
                            }}
                        />
                    </svg>
                </div>

                {/* Ana Başlık */}
                <div style={{
                    fontSize: '1.65rem',
                    fontWeight: 800,
                    color: '#ffffff',
                    letterSpacing: '0.01em',
                    marginTop: '4px',
                    textShadow: '0 2px 10px rgba(0,0,0,0.4)'
                }}>
                    {activeItem.title}
                </div>

                {/* Alt Başlık (Ödeme Tipi / Masa) */}
                {activeItem.subtitle && (
                    <div style={{
                        fontSize: '1rem',
                        fontWeight: 600,
                        color: '#4edea3',
                        letterSpacing: '0.02em'
                    }}>
                        {activeItem.subtitle}
                    </div>
                )}

                {/* Tutar Rozeti */}
                {activeItem.amount && (
                    <div style={{
                        marginTop: '2px',
                        padding: '8px 22px',
                        borderRadius: '999px',
                        background: 'rgba(242, 202, 80, 0.14)',
                        border: '1px solid rgba(242, 202, 80, 0.4)',
                        color: '#f2ca50',
                        fontSize: '1.35rem',
                        fontWeight: 800,
                        letterSpacing: '0.03em'
                    }}>
                        {activeItem.amount}
                    </div>
                )}
            </div>
        </div>
    );
}
