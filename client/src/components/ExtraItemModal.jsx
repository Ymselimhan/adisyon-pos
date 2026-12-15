import React, { useState, useEffect } from 'react';
import { authFetch } from '../utils/authFetch';

export default function ExtraItemModal({ isOpen, onClose, tableId, tableName, onAdded }) {
    const [name, setName] = useState('');
    const [quantity, setQuantity] = useState('1');
    const [price, setPrice] = useState('');
    const [costPrice, setCostPrice] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        if (isOpen) {
            setName('');
            setQuantity('1');
            setPrice('');
            setCostPrice('');
            setError('');
            setSaving(false);
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const qtyNum = Math.max(1, parseInt(quantity, 10) || 1);
    const priceNum = parseFloat(String(price).replace(',', '.')) || 0;
    const costNum = parseFloat(String(costPrice).replace(',', '.')) || 0;

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        const cleanName = name.trim();
        if (!cleanName) {
            setError('Lütfen ürün adını girin.');
            return;
        }
        if (!Number.isFinite(priceNum) || priceNum < 0 || price === '') {
            setError('Lütfen geçerli bir satış fiyatı girin.');
            return;
        }
        if (costPrice !== '' && (!Number.isFinite(costNum) || costNum < 0)) {
            setError('Alış maliyeti geçerli bir sayı olmalıdır.');
            return;
        }
        if (!tableId) {
            setError('Önce bir masa seçilmelidir.');
            return;
        }

        setSaving(true);
        try {
            const res = await authFetch('/api/orders/add-extra', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    tableId,
                    name: cleanName,
                    quantity: qtyNum,
                    price: priceNum,
                    costPrice: costPrice !== '' ? costNum : 0
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data.error || 'Ekstra ürün eklenemedi.');
            }
            if (onAdded) await onAdded(data);
            onClose();
        } catch (err) {
            setError(err.message || 'Bir hata oluştu.');
        } finally {
            setSaving(false);
        }
    };

    const inputStyle = {
        width: '100%',
        padding: '10px 12px',
        borderRadius: '10px',
        border: '1px solid var(--border-color, rgba(255,255,255,0.16))',
        background: 'var(--bg-secondary, rgba(0,0,0,0.22))',
        color: 'var(--text-primary, #f4f4f5)',
        fontSize: '14px',
        outline: 'none'
    };

    return (
        <div
            onClick={onClose}
            style={{
                position: 'fixed',
                inset: 0,
                zIndex: 9999,
                background: 'rgba(0, 0, 0, 0.68)',
                backdropFilter: 'blur(4px)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '16px'
            }}
        >
            <div
                onClick={(e) => e.stopPropagation()}
                style={{
                    width: '100%',
                    maxWidth: '420px',
                    borderRadius: '16px',
                    background: 'var(--bg-card, #1e2026)',
                    border: '1px solid var(--border-color, rgba(255,255,255,0.14))',
                    color: 'var(--text-primary, #f4f4f5)',
                    padding: '20px',
                    boxShadow: '0 24px 60px rgba(0,0,0,0.5)'
                }}
            >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                    <div>
                        <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#eab308' }}>+ Ekstra Özel Ürün</h3>
                        {tableName && (
                            <div style={{ fontSize: '12px', color: 'var(--text-secondary, #9ca3af)', marginTop: '2px' }}>
                                {tableName} • Mutfağa ve stoğa düşmez
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Kapat"
                        style={{
                            width: '32px',
                            height: '32px',
                            borderRadius: '8px',
                            border: '1px solid var(--border-color, rgba(255,255,255,0.14))',
                            background: 'transparent',
                            color: 'inherit',
                            fontSize: '18px',
                            cursor: 'pointer'
                        }}
                    >
                        ×
                    </button>
                </div>

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary, #9ca3af)' }}>
                            Ürün Adı *
                        </label>
                        <input
                            type="text"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Örn: Özel İçecek, Paket Tatlı, Kola 1L"
                            autoFocus
                            required
                            style={inputStyle}
                        />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary, #9ca3af)' }}>
                                Adet *
                            </label>
                            <input
                                type="number"
                                min="1"
                                max="999"
                                step="1"
                                value={quantity}
                                onChange={(e) => setQuantity(e.target.value)}
                                required
                                style={inputStyle}
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary, #9ca3af)' }}>
                                Birim Satış Fiyatı (TL) *
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={price}
                                onChange={(e) => setPrice(e.target.value)}
                                placeholder="0.00"
                                required
                                style={inputStyle}
                            />
                        </div>
                    </div>

                    <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-secondary, #9ca3af)' }}>
                            Birim Alış Maliyeti (TL — İsteğe Bağlı)
                        </label>
                        <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={costPrice}
                            onChange={(e) => setCostPrice(e.target.value)}
                            placeholder="Girilirse otomatik Gider (Expense) kaydı açılır"
                            style={inputStyle}
                        />
                    </div>

                    <div style={{
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'rgba(234, 179, 8, 0.1)',
                        border: '1px solid rgba(234, 179, 8, 0.3)',
                        fontSize: '13px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                    }}>
                        <span>Adisyona Eklenecek Tutar:</span>
                        <strong style={{ color: '#eab308', fontSize: '15px' }}>
                            {(qtyNum * priceNum).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL
                        </strong>
                    </div>

                    {costNum > 0 && (
                        <div style={{ fontSize: '12px', color: '#10b981' }}>
                            ✓ {(qtyNum * costNum).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL tutarında otomatik gider (Ekstra Alış) kaydedilecek.
                        </div>
                    )}

                    {error && (
                        <div style={{ fontSize: '12px', color: '#ef4444', fontWeight: 600 }}>
                            {error}
                        </div>
                    )}

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: '10px', marginTop: '4px' }}>
                        <button
                            type="button"
                            onClick={onClose}
                            className="saray-btn-secondary"
                            style={{ padding: '11px', borderRadius: '10px', fontWeight: 700 }}
                        >
                            Vazgeç
                        </button>
                        <button
                            type="submit"
                            disabled={saving}
                            className="saray-btn-primary"
                            style={{ padding: '11px', borderRadius: '10px', fontWeight: 800 }}
                        >
                            {saving ? 'Ekleniyor...' : '+ Adisyona Ekle'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
