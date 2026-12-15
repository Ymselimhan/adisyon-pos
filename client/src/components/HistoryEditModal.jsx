import React, { useState, useEffect, useMemo } from 'react';
import { authFetch } from '../utils/authFetch';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';

export default function HistoryEditModal({ isOpen, onClose, order, onSuccess, showErrorModal }) {
    const { t } = useLanguage();
    const { isDark } = useTheme();

    const [items, setItems] = useState([]);
    const [products, setProducts] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    
    const [paymentMethod, setPaymentMethod] = useState('cash');
    const [payments, setPayments] = useState([]);
    const [splitCash, setSplitCash] = useState('');
    const [splitPos, setSplitPos] = useState('');

    useEffect(() => {
        if (isOpen && order) {
            // Initialize items from order
            const initialItems = order.OrderItems.map(oi => ({
                localId: String(oi.id),
                productId: oi.ProductId,
                name: oi.Product ? oi.Product.name : 'Bilinmeyen Ürün',
                price: oi.price,
                quantity: oi.quantity
            }));
            setItems(initialItems);
            
            setPaymentMethod(order.paymentMethod || 'cash');
            if (order.paymentMethod === 'split' && order.payments) {
                const c = order.payments.find(p => p.method === 'cash') || { amount: 0 };
                const p = order.payments.find(p => p.method === 'pos') || { amount: 0 };
                setSplitCash(c.amount.toString());
                setSplitPos(p.amount.toString());
            } else {
                setSplitCash('');
                setSplitPos('');
            }

            // Fetch products for search
            authFetch('/api/products')
                .then(res => res.json())
                .then(data => setProducts(Array.isArray(data) ? data : []))
                .catch(err => console.error(err));
            
            setSearchQuery('');
        }
    }, [isOpen, order]);

    const subtotalAmount = useMemo(() => {
        return items.reduce((acc, item) => acc + (item.price * item.quantity), 0);
    }, [items]);

    const discountAmount = Number(order?.discount) || 0;

    const totalAmount = useMemo(() => {
        return Math.max(0, subtotalAmount - discountAmount);
    }, [subtotalAmount, discountAmount]);

    const filteredProducts = useMemo(() => {
        if (!searchQuery.trim()) return [];
        const q = searchQuery.toLowerCase();
        return products.filter(p => p.name.toLowerCase().includes(q)).slice(0, 5); // top 5 results
    }, [searchQuery, products]);

    const handleAddProduct = (product) => {
        const existing = items.find(i => i.productId === product.id);
        if (existing) {
            setItems(items.map(i => i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i));
        } else {
            setItems([...items, {
                localId: `product-${product.id}`,
                productId: product.id,
                name: product.name,
                price: product.price,
                quantity: 1
            }]);
        }
        setSearchQuery('');
    };

    const updateQuantity = (localId, delta) => {
        setItems(items.map(i => {
            if (i.localId === localId) {
                const newQty = Math.max(1, i.quantity + delta);
                return { ...i, quantity: newQty };
            }
            return i;
        }));
    };

    const removeItem = (localId) => {
        setItems(items.filter(i => i.localId !== localId));
    };

    const handleSubmit = async () => {
        if (items.length === 0) {
            showErrorModal('Fişte en az 1 ürün olmalıdır.');
            return;
        }

        let finalPayments = [];
        if (paymentMethod === 'split') {
            const c = parseFloat(splitCash) || 0;
            const p = parseFloat(splitPos) || 0;
            if (Math.abs(c + p - totalAmount) > 0.01) {
                showErrorModal(`Parçalı ödeme toplamı (${(c+p).toFixed(2)} TL), sipariş tutarına (${totalAmount.toFixed(2)} TL) eşit olmalıdır.`);
                return;
            }
            finalPayments = [
                { method: 'cash', amount: c },
                { method: 'pos', amount: p }
            ];
        }

        const payload = {
            items: items.map(i => ({ productId: i.productId, quantity: i.quantity, price: i.price })),
            paymentMethod,
            payments: finalPayments
        };

        try {
            const response = await authFetch(`/api/orders/${order.id}/history-edit`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            
            if (response.ok) {
                onSuccess();
            } else {
                const data = await response.json();
                showErrorModal(data.error || 'Güncelleme başarısız');
            }
        } catch (error) {
            showErrorModal('Sunucu hatası: ' + error.message);
        }
    };

    if (!isOpen || !order) return null;

    return (
        <div 
            onClick={onClose}
            style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.8)', zIndex: 9999,
            display: 'flex', alignItems: 'center', justifyContent: 'center'
        }}>
            <div 
                onClick={(e) => e.stopPropagation()}
                style={{
                background: 'var(--bg-card)',
                width: '95%', maxWidth: '600px', maxHeight: '90vh',
                borderRadius: '12px', display: 'flex', flexDirection: 'column',
                boxShadow: '0 10px 25px rgba(0,0,0,0.5)'
            }}>
                {/* Header */}
                <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <h3 style={{ margin: 0, color: 'var(--text-main)', fontSize: '18px' }}>
                        Fiş Düzenle: #{order.id}
                    </h3>
                    <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '20px' }}>
                        ✕
                    </button>
                </div>

                {/* Body */}
                <div style={{ padding: '20px', flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
                    
                    {/* Ürün Arama */}
                    <div>
                        <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)', fontWeight: 600 }}>Ürün Ekle</label>
                        <input 
                            type="text" 
                            placeholder="Ürün adı ara..." 
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            style={{
                                width: '100%', padding: '12px',
                                background: 'var(--bg-input)', border: '1px solid var(--border-color)',
                                color: 'var(--text-main)', borderRadius: '6px'
                            }}
                        />
                        {filteredProducts.length > 0 && (
                            <div style={{
                                marginTop: '4px', background: 'var(--bg-card)', border: '1px solid var(--border-color)',
                                borderRadius: '6px', overflow: 'hidden'
                            }}>
                                {filteredProducts.map(p => (
                                    <div key={p.id} 
                                        onClick={() => handleAddProduct(p)}
                                        style={{
                                            padding: '10px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border-color)',
                                            display: 'flex', justifyContent: 'space-between', color: 'var(--text-main)'
                                        }}
                                    >
                                        <span>{p.name}</span>
                                        <span style={{ color: 'var(--accent-color)' }}>{p.price} TL</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* Fiş İçeriği */}
                    <div>
                        <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)', fontWeight: 600 }}>Mevcut Ürünler</label>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                            {items.map(item => (
                                <div key={item.localId} style={{ 
                                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                                    background: 'var(--bg-body)', padding: '10px', borderRadius: '6px', border: '1px solid var(--border-color)'
                                }}>
                                    <div style={{ flex: 1 }}>
                                        <div style={{ color: 'var(--text-main)', fontWeight: 500 }}>{item.name}</div>
                                        <div style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{item.price} TL</div>
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                                        <button onClick={() => updateQuantity(item.localId, -1)} style={{ width: '30px', height: '30px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px', cursor: 'pointer' }}>-</button>
                                        <span style={{ color: 'var(--text-main)', fontWeight: 'bold', width: '20px', textAlign: 'center' }}>{item.quantity}</span>
                                        <button onClick={() => updateQuantity(item.localId, 1)} style={{ width: '30px', height: '30px', background: 'var(--bg-card)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '4px', cursor: 'pointer' }}>+</button>
                                        <button onClick={() => removeItem(item.localId)} style={{ marginLeft: '10px', width: '30px', height: '30px', background: 'rgba(220,38,38,0.1)', border: '1px solid rgba(220,38,38,0.3)', color: '#ef4444', borderRadius: '4px', cursor: 'pointer' }}>✕</button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        {discountAmount > 0 && (
                            <div style={{ marginTop: '10px', textAlign: 'right', fontSize: '14px', color: 'var(--text-muted)' }}>
                                Ara Toplam: {subtotalAmount.toFixed(2)} TL | İndirim: -{discountAmount.toFixed(2)} TL
                            </div>
                        )}
                        <div style={{ marginTop: discountAmount > 0 ? '4px' : '12px', textAlign: 'right', fontSize: '18px', fontWeight: 'bold', color: 'var(--text-main)' }}>
                            Yeni Toplam: <span style={{ color: 'var(--accent-color)' }}>{totalAmount.toFixed(2)} TL</span>
                        </div>
                    </div>

                    {/* Ödeme Yöntemi */}
                    <div>
                        <label style={{ display: 'block', marginBottom: '8px', color: 'var(--text-muted)', fontWeight: 600 }}>Ödeme Yöntemi</label>
                        <div style={{ display: 'flex', gap: '10px', marginBottom: paymentMethod === 'split' ? '12px' : '0' }}>
                            {['cash', 'pos', 'credit', 'split'].map(method => (
                                <button key={method} 
                                    onClick={() => setPaymentMethod(method)}
                                    style={{
                                        flex: 1, padding: '10px', borderRadius: '6px', cursor: 'pointer', fontWeight: 600,
                                        background: paymentMethod === method ? 'var(--accent-color)' : 'var(--bg-body)',
                                        color: paymentMethod === method ? '#000' : 'var(--text-main)',
                                        border: `1px solid ${paymentMethod === method ? 'var(--accent-color)' : 'var(--border-color)'}`
                                    }}
                                >
                                    {method === 'cash' ? 'Nakit' : method === 'pos' ? 'POS' : method === 'credit' ? 'Veresiye' : 'Parçalı'}
                                </button>
                            ))}
                        </div>
                        
                        {paymentMethod === 'split' && (
                            <div style={{ display: 'flex', gap: '10px' }}>
                                <div style={{ flex: 1 }}>
                                    <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>Nakit (TL)</label>
                                    <input 
                                        type="number" 
                                        value={splitCash}
                                        onChange={e => {
                                            setSplitCash(e.target.value);
                                            const c = parseFloat(e.target.value) || 0;
                                            setSplitPos(Math.max(0, totalAmount - c).toFixed(2));
                                        }}
                                        style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '6px' }}
                                    />
                                </div>
                                <div style={{ flex: 1 }}>
                                    <label style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '4px' }}>POS (TL)</label>
                                    <input 
                                        type="number" 
                                        value={splitPos}
                                        onChange={e => {
                                            setSplitPos(e.target.value);
                                            const p = parseFloat(e.target.value) || 0;
                                            setSplitCash(Math.max(0, totalAmount - p).toFixed(2));
                                        }}
                                        style={{ width: '100%', padding: '10px', background: 'var(--bg-input)', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '6px' }}
                                    />
                                </div>
                            </div>
                        )}
                    </div>

                </div>

                {/* Footer */}
                <div style={{ padding: '16px 20px', borderTop: '1px solid var(--border-color)', display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
                    <button onClick={onClose} style={{ padding: '10px 20px', background: 'transparent', border: '1px solid var(--border-color)', color: 'var(--text-main)', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}>
                        İptal
                    </button>
                    <button onClick={handleSubmit} style={{ padding: '10px 20px', background: 'var(--success-color)', border: 'none', color: '#fff', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}>
                        💾 Değişiklikleri Kaydet
                    </button>
                </div>
            </div>
        </div>
    );
}
