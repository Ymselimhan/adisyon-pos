import React, { useState, useEffect, useCallback } from 'react';
import { authFetch } from '../utils/authFetch';

const EXPENSE_CATEGORIES = ['Genel', 'Malzeme', 'Ekmek', 'Fatura', 'Personel', 'Diğer'];

export default function CashierExpenseModal({ isOpen, onClose, onSaved }) {
    const [description, setDescription] = useState('');
    const [amount, setAmount] = useState('');
    const [category, setCategory] = useState('Genel');
    const [expenses, setExpenses] = useState([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');

    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

    const loadTodayExpenses = useCallback(async () => {
        setLoading(true);
        try {
            const res = await authFetch('/api/expenses');
            const data = await res.json().catch(() => []);
            const list = Array.isArray(data) ? data : (data.expenses || []);
            const todayList = list.filter((e) => String(e.date || e.createdAt || '').slice(0, 10) === todayStr);
            setExpenses(todayList);
        } catch (_) {
            setExpenses([]);
        } finally {
            setLoading(false);
        }
    }, [todayStr]);

    useEffect(() => {
        if (isOpen) {
            setDescription('');
            setAmount('');
            setCategory('Genel');
            setError('');
            loadTodayExpenses();
        }
    }, [isOpen, loadTodayExpenses]);

    if (!isOpen) return null;

    const totalToday = expenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        const cleanDesc = description.trim();
        const amtNum = parseFloat(String(amount).replace(',', '.'));
        if (!cleanDesc) {
            setError('Lütfen gider açıklaması girin (örn: Ekmek, Yumurta).');
            return;
        }
        if (!Number.isFinite(amtNum) || amtNum <= 0) {
            setError('Lütfen geçerli bir tutar girin.');
            return;
        }

        setSaving(true);
        try {
            const res = await authFetch('/api/expenses', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    description: cleanDesc,
                    amount: amtNum,
                    category,
                    date: todayStr
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Gider kaydedilemedi.');
            setDescription('');
            setAmount('');
            await loadTodayExpenses();
            if (onSaved) onSaved(data);
        } catch (err) {
            setError(err.message || 'Bir hata oluştu.');
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        try {
            const res = await authFetch(`/api/expenses/${id}`, { method: 'DELETE' });
            if (res.ok) {
                await loadTodayExpenses();
                if (onSaved) onSaved();
            }
        } catch (_) {}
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
                    maxWidth: '460px',
                    maxHeight: '90vh',
                    overflowY: 'auto',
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
                        <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#f2ca50' }}>💸 Kasa Gider Ekle</h3>
                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #9ca3af)', marginTop: '2px' }}>
                            Kasadan yapılan nakit harcamaları anında kaydedin
                        </div>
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

                <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '16px' }}>
                    <div>
                        <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-muted, #9ca3af)' }}>
                            Açıklama *
                        </label>
                        <input
                            type="text"
                            value={description}
                            onChange={(e) => setDescription(e.target.value)}
                            placeholder="Örn: Ekmek, Yumurta, Tüp, Malzeme"
                            autoFocus
                            required
                            style={inputStyle}
                        />
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                        <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-muted, #9ca3af)' }}>
                                Tutar (TL) *
                            </label>
                            <input
                                type="number"
                                min="0.01"
                                step="0.01"
                                value={amount}
                                onChange={(e) => setAmount(e.target.value)}
                                placeholder="0.00"
                                required
                                style={inputStyle}
                            />
                        </div>
                        <div>
                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, marginBottom: '4px', color: 'var(--text-muted, #9ca3af)' }}>
                                Kategori
                            </label>
                            <select value={category} onChange={(e) => setCategory(e.target.value)} style={inputStyle}>
                                {EXPENSE_CATEGORIES.map((c) => (
                                    <option key={c} value={c}>{c}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {error && (
                        <div style={{ fontSize: '12px', color: '#ef4444', fontWeight: 600 }}>{error}</div>
                    )}

                    <button
                        type="submit"
                        disabled={saving}
                        className="saray-btn-primary"
                        style={{ padding: '11px', borderRadius: '10px', fontWeight: 800, marginTop: '2px' }}
                    >
                        {saving ? 'Kaydediliyor...' : '+ Gideri Kaydet'}
                    </button>
                </form>

                <div style={{ borderTop: '1px solid var(--border-color, rgba(255,255,255,0.1))', paddingTop: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '13px' }}>
                        <strong>Bugünkü Giderler ({expenses.length})</strong>
                        <strong style={{ color: '#f43f5e' }}>-{totalToday.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL</strong>
                    </div>

                    {loading ? (
                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #9ca3af)', textAlign: 'center', padding: '10px' }}>Yükleniyor...</div>
                    ) : expenses.length === 0 ? (
                        <div style={{ fontSize: '12px', color: 'var(--text-muted, #9ca3af)', textAlign: 'center', padding: '10px' }}>Bugün henüz gider girilmedi.</div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '190px', overflowY: 'auto' }}>
                            {expenses.map((exp) => (
                                <div
                                    key={exp.id}
                                    style={{
                                        display: 'flex',
                                        justifyContent: 'space-between',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '8px 10px',
                                        borderRadius: '8px',
                                        background: 'var(--bg-secondary, rgba(255,255,255,0.04))',
                                        fontSize: '13px'
                                    }}
                                >
                                    <div>
                                        <div style={{ fontWeight: 600 }}>{exp.description || 'Gider'}</div>
                                        <div style={{ fontSize: '11px', color: 'var(--text-muted, #9ca3af)' }}>{exp.category || 'Genel'}</div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <strong style={{ color: '#f43f5e' }}>{Number(exp.amount || 0).toFixed(2)} TL</strong>
                                        <button
                                            type="button"
                                            onClick={() => handleDelete(exp.id)}
                                            title="Sil"
                                            style={{
                                                border: 'none',
                                                background: 'rgba(244,63,94,0.15)',
                                                color: '#f43f5e',
                                                borderRadius: '6px',
                                                padding: '4px 7px',
                                                cursor: 'pointer',
                                                fontSize: '12px'
                                            }}
                                        >
                                            🗑️
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
