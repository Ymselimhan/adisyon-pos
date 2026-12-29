import React from 'react';

function QuantityKeypadModal({
    item,
    isDark = true,
    keyBuffer = '',
    setKeyBuffer,
    onDecrease,
    onIncrease,
    onConfirmAmount,
    onClose,
    t
}) {
    if (!item || !item.Product) return null;

    const qtyText = Number.isInteger(item.quantity)
        ? `${item.quantity}x`
        : `${Number(item.quantity).toFixed(2)} kg`;

    const handleConfirm = (e) => {
        e.stopPropagation();
        if (keyBuffer.length > 0) {
            const times = Math.max(1, parseInt(keyBuffer, 10) || 1);
            onConfirmAmount(times);
            setKeyBuffer('');
        }
        onClose(Boolean(keyBuffer));
    };

    const numBtnStyle = {
        height: '46px',
        borderRadius: '12px',
        fontSize: '18px',
        fontWeight: 700,
        border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e5e7eb'}`,
        background: isDark ? 'rgba(255,255,255,0.05)' : '#f8fafc',
        color: 'var(--text-main)',
        cursor: 'pointer',
        WebkitTapHighlightColor: 'transparent'
    };

    return (
        <div
            onClick={() => onClose(false)}
            style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(0,0,0,0.72)',
                backdropFilter: 'blur(6px)',
                WebkitBackdropFilter: 'blur(6px)',
                zIndex: 1000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px'
            }}
        >
            <div
                onClick={e => e.stopPropagation()}
                style={{
                    backgroundColor: isDark ? '#17191f' : '#ffffff',
                    borderRadius: '20px',
                    padding: '18px',
                    border: `1px solid ${isDark ? 'rgba(242,202,80,0.28)' : '#e2e8f0'}`,
                    boxShadow: '0 24px 56px rgba(0,0,0,0.55)',
                    width: '100%',
                    maxWidth: '360px',
                    WebkitTapHighlightColor: 'transparent'
                }}
            >
                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
                    <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '16px', color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {item.Product.name}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '3px', fontSize: '12px' }}>
                            <span style={{ padding: '2px 8px', borderRadius: '999px', background: 'rgba(242,202,80,0.14)', color: isDark ? '#f2ca50' : '#b45309', fontWeight: 700 }}>
                                Mevcut: {qtyText}
                            </span>
                            <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>
                                {Number(item.Product.price || 0).toFixed(2)} TL
                            </span>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={() => onClose(false)}
                        aria-label="Kapat"
                        style={{
                            background: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9',
                            border: `1px solid ${isDark ? 'rgba(255,255,255,0.1)' : '#cbd5e1'}`,
                            color: 'var(--text-main)',
                            borderRadius: '10px',
                            width: '34px',
                            height: '34px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0
                        }}
                    >
                        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>close</span>
                    </button>
                </div>

                {/* Stepper + Display */}
                <div style={{ display: 'grid', gridTemplateColumns: '52px 1fr 52px', gap: '8px', marginBottom: '10px' }}>
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onDecrease(); }}
                        style={{
                            height: '48px',
                            borderRadius: '12px',
                            fontSize: '22px',
                            fontWeight: 700,
                            border: `1px solid ${isDark ? 'rgba(248,113,113,0.35)' : '#fca5a5'}`,
                            background: isDark ? 'rgba(239,68,68,0.14)' : '#fef2f2',
                            color: isDark ? '#fca5a5' : '#dc2626',
                            cursor: 'pointer'
                        }}
                    >
                        −
                    </button>
                    <div
                        style={{
                            height: '48px',
                            borderRadius: '12px',
                            padding: '0 10px',
                            background: isDark ? 'rgba(0,0,0,0.32)' : '#f8fafc',
                            border: `1px solid ${isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0'}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontWeight: 800,
                            fontSize: keyBuffer ? '19px' : '13px',
                            color: keyBuffer ? (isDark ? '#f2ca50' : '#b45309') : 'var(--text-muted)',
                            textAlign: 'center'
                        }}
                    >
                        {keyBuffer
                            ? (t ? t('addXMore')?.replace('{qty}', keyBuffer) || `${keyBuffer}x ekle` : `${keyBuffer}x ekle`)
                            : (t ? t('numpadInstruction') || 'Rakam gir veya +/-' : 'Rakam gir veya +/-')}
                    </div>
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); onIncrease(); }}
                        style={{
                            height: '48px',
                            borderRadius: '12px',
                            fontSize: '22px',
                            fontWeight: 700,
                            border: `1px solid ${isDark ? 'rgba(78,222,163,0.35)' : '#6ee7b7'}`,
                            background: isDark ? 'rgba(78,222,163,0.14)' : '#ecfdf5',
                            color: isDark ? '#4edea3' : '#059669',
                            cursor: 'pointer'
                        }}
                    >
                        +
                    </button>
                </div>

                {/* Quick Add Presets */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '10px' }}>
                    {[2, 3, 5, 10].map(q => (
                        <button
                            key={q}
                            type="button"
                            onClick={(e) => {
                                e.stopPropagation();
                                onConfirmAmount(q);
                                setKeyBuffer('');
                                onClose(true);
                            }}
                            style={{
                                height: '32px',
                                borderRadius: '8px',
                                fontSize: '12px',
                                fontWeight: 700,
                                border: `1px solid ${isDark ? 'rgba(242,202,80,0.22)' : '#fde68a'}`,
                                background: isDark ? 'rgba(242,202,80,0.08)' : '#fffbeb',
                                color: isDark ? '#f2ca50' : '#b45309',
                                cursor: 'pointer'
                            }}
                        >
                            +{q}
                        </button>
                    ))}
                </div>

                {/* Compact Numpad */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(num => (
                        <button
                            key={num}
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => (prev + num).slice(0, 4)); }}
                            style={numBtnStyle}
                        >
                            {num}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => prev.slice(0, -1)); }}
                        style={{
                            ...numBtnStyle,
                            border: `1px solid ${isDark ? 'rgba(247,160,15,0.3)' : '#fcd34d'}`,
                            background: isDark ? 'rgba(247,160,15,0.1)' : '#fffbeb',
                            color: isDark ? '#ffc37b' : '#d97706',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                    >
                        <span className="material-symbols-outlined" style={{ fontSize: '20px' }}>backspace</span>
                    </button>
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setKeyBuffer(prev => (prev + '0').slice(0, 4)); }}
                        style={numBtnStyle}
                    >
                        0
                    </button>
                    <button
                        type="button"
                        onClick={handleConfirm}
                        style={{
                            ...numBtnStyle,
                            border: `1px solid ${isDark ? 'rgba(78,222,163,0.4)' : '#34d399'}`,
                            background: isDark ? 'rgba(78,222,163,0.2)' : '#10b981',
                            color: isDark ? '#4edea3' : '#ffffff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                        }}
                    >
                        <span className="material-symbols-outlined" style={{ fontSize: '22px' }}>check</span>
                    </button>
                </div>
            </div>
        </div>
    );
}

export default QuantityKeypadModal;
